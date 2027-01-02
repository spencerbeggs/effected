# @effected/schemastore

Effect Schemas published as SchemaStore-shaped Draft-07 JSON Schema documents: document assembly over core's generation + lowering, the gate holding a document's non-standard surface to the declared keyword families, both catalog modes over full-SemVer version labels, structural and hygiene lints, real-engine validation, deterministic JSON text, content-comparing file IO, and the emit pipeline over all of it. **No validation engine is a dependency** — the validation engines (and `ajv`) live in `@effected/engine/schema`, behind the `effected schema` command (see [validation](#validation-the-contracts-here-the-engines-in-the-engine)); the runtime dependencies are `@effected/semver`, `@effected/files` and `@effected/telemetry` (which itself depends only on `effect`). All IO lives in one module; everything else is pure.

For the command and the MCP tools that drive this package, see [cli.md](./cli.md), [mcp.md](./mcp.md) and [engine.md](./engine.md); for the end-to-end procedure, load the [SchemaStore schemas](../../effected-tool/references/schemastore.md) page.

## Import

```ts
import { SchemaPipeline, SchemaTarget, SchemaFile, SchemaValidator, StoreDocument } from "@effected/schemastore";
```

Every export is a namespace, and each module is also a subpath of the same name (`@effected/schemastore/HostedSchema`). A service, a class and a schema sit inside their module: the service key is `SchemaFile.SchemaFile`, its type of options `SchemaFile.WriteOptions`, the config builder `SchemastoreConfig.defineConfig`. An esbuild consumer imports the subpath to drop unused members, because esbuild keeps every member of a namespace it reaches through the root.

`@effected/plugin` exports the config authoring surface under **flat names**: `HostedSchema.github(...)` there is a call on the class, and the class is also the type `HostedSchema`. Here the same call reads the module, and the type is `HostedSchema.HostedSchema`.

**Platform**: `SchemaFile.layer` does real IO over core `FileSystem`/`Path` required in `R` — provide `@effect/platform-node` (or the Bun equivalent) at the edge. Nothing else in the package needs a platform.

**Symlinked targets**: `SchemaFile.write`'s `SchemaFile.WriteOptions.links` is `"follow"` (default, writes through a symlinked schema path and keeps the link) or `"replace"` (replaces the link with a regular file, leaving its destination alone). It is forwarded to `AtomicFile.write`.

## Start here: the pipeline

**`SchemaPipeline` is the entry point.** Reach for the individual modules only when you need something it does not do — most consumers should not be hand-writing the generate → lint → validate → gate → write loop, and three consumers who did each wrote it differently.

- **`SchemaPipeline.run(targets, options?)`** — for each `SchemaTarget`: build the document, gather both gates' findings, gate, write. Answers `ReadonlyArray<SchemaPipeline.Result>` (`$id`, `path`, `outcome`, `change`, `findings`). **All-or-nothing across targets**: it is two-phase — every target is generated, gated and decided under its own `changes` rules before any file is touched; only then are the held documents written. Fails `SchemaGateError` fail-fast on the first blocked target (a document the engine rejects would never be written under any drift rules), and fails `SchemaChangeRefusedError` total over the remaining targets when a target's `changes` rules refuse its write under the active `DriftEnforcement` — either way, nothing already-checked is written. The guarantee is an all-or-nothing **preflight**, not an atomic multi-file write: phase 2 writes sequentially with no rollback, so a filesystem failure on a later target leaves the earlier ones already written.
- **`SchemaPipeline.check(targets, options?)`** — the same walk with **no writes**, answering `ReadonlyArray<SchemaPipeline.CheckResult>` (`wouldWrite`, `blocked`, `refused`, `change`, `findings`). **Reports**: total over the targets, never stops at a blocked gate or a refused change, and never fails on policy — `SchemaGateError`/`SchemaChangeRefusedError` are *not* in its error union. This is the drift-check surface for CI — a repo with three broken documents learns all three in one run. Read `refused` side by side with `blocked`: a target its rules would refuse needs a version bump or a change to its `changes` rules, not a re-run of the generator.
- **`runOne` / `checkOne`** — a single target, one result, no indexing into a one-element array.
- **`SchemaPipeline.Options`** — `blocking?` (which findings block; **default `severity === "warning"`**), `drift?` (a `DriftEnforcement`; **default `"enforce"`**), `validator?` (through to `SchemaValidator.validate`), `write?` (through to `SchemaFile.write`/`check`).
- **`SchemaPipeline.Finding`** — both gates normalized into one shape (`source`, `severity`, `check?`, `path`, `message`) so a single predicate judges both; engine findings are always `"warning"` because a document the engine rejects is not advisory. `finding.label` is the rendered name (`check ?? source`) — use it instead of writing that fallback.
- **`SchemaPipeline.SchemaGateError`** — `$id` plus **every** blocking finding for that target, so a caller renders one report rather than discovering problems one run at a time.
- **`SchemaPipeline.DriftEnforcement`** = `"enforce" | "report"` — whether `run` enforces each target's `changes` rules, for an annotation edit and a contract change alike. `"enforce"` (the default) decides every target's change with `DriftPolicy.decide` under its own rules and refuses, before any write, every target whose action is not `"write"`. Under the default `"semantic"` rules that refuses a contract change: a pinned `version` is told the label to move to, and an unversioned or prerelease target has nothing to bump, so it is refused too — give it `changes: "open"` to rewrite it in place. `"report"` classifies and reports only, and is also the sanctioned repair path for a hosted file whose on-disk text no longer parses. **`SchemaPipeline.SchemaChangeRefusedError`** — `targets: RefusedSchemaChange[]`, raised total over every refused target in one `run` call, never one at a time; catch it with `Effect.catchTag("SchemaChangeRefusedError", …)`. **`SchemaPipeline.RefusedSchemaChange`** — `$id`, `path`, `change` (`"annotations"` or `"contract"`), `action` (`"bump"` or `"refuse"`), the optional `version`, and `nextVersion` (`SchemaVersioning.next(version, "contract")`), present exactly when `action` is `"bump"`; the error's own `message` already renders each target.
- **`DriftPolicy`** — the one decision the guard and the `effected schema` drift table both read, so the library and the tool hold a document to one policy. `DriftPolicy.ChangeRules` is `{ annotations: { added, changed, removed }, contract }`, each a `ChangeAction` (`"write"`, `"bump"` — refuse and suggest the next label — or `"refuse"`). `DriftPolicy.rules(tolerance?, base?)` resolves a `DriftPolicy.Tolerance` — a `DriftPolicy.Preset` (`"open"`, `"semantic"`, `"strict"`) or a partial `ChangeRulesInput` — over `base` (default `"semantic"`); `DriftPolicy.presets` holds the three; `DriftPolicy.presetOf(rules)` names the preset that equals a set of rules; `DriftPolicy.allow(rules, kinds)` sets every action of the named kinds to `"write"`. `DriftPolicy.decide({ change, version?, annotationEdits? }, rules)` answers `{ action, nextVersion? }`: the strictest action any part of the change calls for, with a `"bump"` on a target with no pinned version answered as `"refuse"`; `DriftPolicy.classify` answers `"write"` or `"drift"` from it. `DriftPolicy.defaults` is `{ policy: "semantic", onDrift: "error" }`.

**Gating is policy, not mechanism.** The default blocks `warning` and lets `advisory` through, which is right (`UnresolvedRef`, `UnknownKeyword` and `DepthExceeded` each describe a document broken for the editors it exists to serve, and `UnknownKeyword` is by construction the ajv-strict rejection set). Disagreeing costs a predicate, not a re-implementation.

**But know which gate actually blocks here.** A target carries a `Schema`, so pipeline documents come from `StoreDocument.fromSchema`, which never admits an undeclared keyword: the pipeline passes no `includeAnnotationKey`, and one that admitted anything outside the declared families fails the build with `UndeclaredAnnotationKeyError`. `UnknownKeyword` is therefore effectively unreachable through this entry point and the **engine** gate is what stops a bad document. The Draft-07 lowering does not drop undeclared keywords — do not restate that as the mechanism. The lint's warning checks earn their keep on documents the pipeline did not build (`StoreDocument.draft07`, or one read off disk) and on depth.

**Findings are values; the package never logs.** Log wording is repo policy. What the package owns is the gating decision, because that is the one that silently changes what ships.

## Validation: the contracts here, the engines in the engine

`SchemaValidator` is the **contract** — a service the pipeline requires in `R` and never owns — plus its doubles: `SchemaValidator.layerNoop` turns validation off, `SchemaValidator.makeTest`/`layerTest` are the test doubles (unstubbed members die naming themselves). The one real implementation is **`AjvValidator.layer` from `@effected/engine/schema`**: ajv strict mode over the Draft-07 meta-schema, which `effected schema` composes at its edge and which a program driving `SchemaPipeline` itself imports. `ajv` is therefore a cost only the tool pays; an application that imports this package at runtime — to read a `HostedSchema`, say — never pulls an engine or bundles one.

- Meta-schema failures keep ajv's structured `instancePath` and `keyword`; a strict-mode rejection (ajv throws those at compile time) becomes one root-pathed finding.
- Declared `KeywordFamilies` keywords are registered before compiling, **so ajv cannot reject what `DocumentLint` deliberately allows** — one predicate governs both verdicts. A hand-rolled adapter that skips this rejects any document carrying `x-taplo` or `markdownDescription`.
- `SchemaValidator.Shape`, `Options`, `SchemaValidatorError` and `Finding` are the surrounding types; the error channel is reserved for the engine failing as a *mechanism*, never for a document it rejects.

`InstanceValidator` is the **second contract**, for the payload half of the publication story: not "is this document valid JSON Schema" but "does this instance conform to the published document it names in `$schema`" — decoding against the source Effect Schema is not a substitute, since that proves the instance matches the CODE, not the committed document consumers fetch. Same doubles-only shape (`InstanceValidator.layerNoop`, `makeTest`/`layerTest`); the one real implementation is `AjvInstanceValidator.layer` from `@effected/engine/schema`, composed by `effected schema validate` through the same shared ajv setup, so a document the `check` gate admits always compiles in the instance engine too.

- `InstanceValidator.Finding` carries the same structure `SchemaValidator.Finding` does, but its pointer addresses the INSTANCE — kept a separate type so mixing them up is a compile error.
- The subject split flips the same throw: a document the engine cannot compile is a finding for `SchemaValidator` (the document IS the subject there) but `InstanceValidatorError` for `InstanceValidator` (the subject is the instance; a document yielding no verdict is a mechanism failure — the document's own gate is `check`'s job).
- `InstanceValidator.Shape`, `Options`, `InstanceValidatorError` and `Finding` are the surrounding types; `strict` defaults to `true`.

## File IO: compare content, not bytes

- **`SchemaFile.write(path, document, options?)`** → `SchemaFile.WriteResult` (`outcome`, `change`). Compares **parsed content** by default, so a repo whose formatter also owns the emitted file does not churn — a byte comparison rewrote forever and made `"unchanged"` unreachable (effected#262). `SchemaFile.WriteOptions.compare: "bytes"` opts back in when the emitted text is itself the artifact.
- **`SchemaFile.check(path, document, options?)`** → `SchemaFile.CheckResult` (`wouldWrite`, `change`). Same comparison, no filesystem write. Both routes compute from one internal helper, so they cannot disagree.
- **`outcome` / `wouldWrite` are the authoritative "was the file touched" answers** — never infer it from `change`, which is `"none"` on a `compare: "bytes"` write.
- **`SchemaFile.WriteOutcome`** = `"written" | "unchanged"`; **`SchemaFile.WriteChange`** = `DocumentDiff.SchemaChange | "created"`.
- `read(path)` answers exact text. Failures are typed and apart: `SchemaFileNotFoundError`, `SchemaFileReadError` (a comparison read that fails for any other reason fails rather than silently overwriting), `SchemaFileWriteError`, and `CanonicalJson.CanonicalJsonError` propagating as itself. `SchemaFile.Shape` is the service surface. `write`, `check` and `read` are members of the service: `yield* SchemaFile.SchemaFile` gives it.

## Change classification

**`DocumentDiff.classify(existing, next)`** → **`DocumentDiff.SchemaChange`** = `"none" | "annotations" | "contract"`. This is the versioning signal: `"annotations"` means only prose and editor affordances moved, so the document replaces its predecessor transparently and needs no new version; `"contract"` means an assertion moved and a document valid yesterday may be invalid today.

- Object key order is never a difference (a formatter may sort); array order is.
- Keyword-position aware like the lint — a property *named* `description` is data.
- **`default`, `examples`, `readOnly` and `writeOnly` classify as `"contract"`**, not documentation, though the spec's taxonomy calls them annotations: consumers act on them, and misreporting a contract change ships a silent break while the reverse only costs a bump.
- **`DocumentDiff.changes(existing, next, { limit? })`** → **`DocumentDiff.KeywordChanges`** `{ entries, total, annotationEdits }` — every keyword-level difference, named: each `KeywordChange` is `{ path, keyword, kind, change, family? }` (`kind` `"annotation"` or `"contract"`, `change` `"added"`, `"removed"` or `"changed"`, `family` for a declared non-standard keyword). It runs `classify`'s walk over the same keyword tables, so each entry's `kind` is how `classify` counts it. `entries` is capped (50 by default), `total` counts every difference, and `annotationEdits` lists every kind of annotation edit found, past the cap too — what a per-edit annotation rule reads. **`DocumentDiff.changesOfText(existing, next)`** runs it over two documents' JSON text and answers `Option.none()` when either side does not parse. **`KeywordFamilies.familyOf(key)`** answers a keyword's declared family as an `Option<KeywordFamilies.Family>`.
- **`DocumentDiff.isClean(change)`** — the clean case as a predicate rather than a `"none"` literal. `"created"` is deliberately not clean.

## Assembly, lint, catalog, versioning

- **`StoreDocument`** — `StoreDocument.fromSchema`/`fromSchemaResult` run core's 2020-12 generation, the Draft-07 lowering, the `#/definitions` → `#/$defs` `$ref` rewrite, and the declared-family gate. **Generated objects are CLOSED by default** — `fromSchema` spreads `onExcessProperty: "error"` beneath the caller's `jsonSchema`, so every object node carries `additionalProperties: false`, where core's own `Schema.toJsonSchemaDocument` defaults to `"ignore"` (open); a published document is a contract and the package does not follow it. `jsonSchema: { onExcessProperty: "ignore" }` on a `SchemaTarget` or a `defineConfig` entry reopens that ONE document, and `SchemaPipeline` forwards each target's `jsonSchema`, so pipeline output is closed or open per target, never per pipeline. `toJson()` is the flat publication shape; `serializeResult` routes through `CanonicalJson`. **`StoreDocument.draft07({ $id, root, defs? })`** fills `$schema` for hand-built values — `$schema` stays a real field because it declares the dialect. `StoreDocument.Options` (`$id`, `jsonSchema?`, and **`rootAnnotations?`** — annotations merged onto the emitted root after assembly, gated up front to the standard annotation keywords plus the declared families; placed on an inline root directly, on the `$defs` entry a bare `$ref` root names when nothing else references it, or as `{ ...annotations, allOf: [{ $ref }] }` when that entry is shared, e.g. a recursive class), `SchemaConversionError`, `UndeclaredAnnotationKeyError`, `StoreDocument.DRAFT_07_META_SCHEMA` (keeps the trailing `#`, unlike core's constant).
- **`StructWithAdditional.StructWithAdditional(struct, additional)`** — a struct whose undeclared keys have a schema of their own: "these keys, plus any other key that holds a table". A declared key is judged by its own schema only, any other key by `additional` only, so a misspelt declared key fails at its own path. The document gets `properties` plus `additionalProperties: <additional>`, with no `allOf` and no negative-lookahead pattern. `Schema.StructWithRest` with a `Record(String, …)` judges the declared keys by the record too. See [a struct plus any other key](#a-struct-plus-any-other-key). A stray value that does not fit `additional` is a type issue at its path, not an excess key. `effected schema` writes the document with the schemastore inside `@effected/plugin`, so upgrade the two together.
- **Annotation carrying is core's, not the package's.** **The Draft-07 lowering copies unknown and custom keywords through as opaque values**, in place, including across the tuple coordinate move (`prefixItems[i]` → `items[i]`, trailing `items` → `additionalItems`). There is no re-graft step and no `AnnotationCarriers` module — do not go looking for it. What the package still owes a declared-family value is that the `#/definitions` → `#/$defs` `$ref` rewrite does **not** descend into it: the payload is opaque advice to a language server, so a `$ref`-shaped string inside one survives verbatim. **Annotate at the definition site** — a usage-site annotation on a hoisted schema carries nothing. **A `Schema.Class` root is annotated on the `Struct` it wraps, not on the class.** Annotations passed as `Schema.Class`'s second argument (or `.annotate()` on the class) sit on the *class* node, while the `$defs` entry is generated from the encoded fields `Struct` — Effect-TS/effect#8084 was closed upstream as **by design**, so this is the rule, not an open bug (effected#606 resolves the same way). Write `class X extends Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": { … } })) {}` and `title`/`description`/the declared families all land in the `$defs/XEncoded` entry; a class annotated the other way emits a bare `{ type, properties, required, additionalProperties }` and carries nothing (probed). **An undeclared custom key annotated on a node is silently dropped** — the package answers core's annotation filter with the declared families only, so the build passes and the key is simply absent (probed); `UndeclaredAnnotationKeyError` fires only when `includeAnnotationKey` or `rootAnnotations` admits a key outside the families.
- **`EncodedKey.annotate(annotations)`** — describes a struct key or tuple element in the published document. The document describes the encoded side, so core's `annotateKey` is lost on a key whose schema has an encoding (a `Schema.Class`, `NumberFromString`): write `Config.pipe(EncodedKey.annotate({ description }))`. Keep `messageMissingKey` on `annotateKey`, which is what decoding reports. The key stays exactly optional and no `$defs` entry changes; `Schema.annotateEncoded` instead describes the shared value.
- **`KeywordFamilies.isDeclared`** — the ONE registry of the declared non-standard families, in two groups: upstream language-server families mirrored from SchemaStore's CONTRIBUTING (the vscode five by name; the `x-taplo`, `x-tombi-`, `x-intellij-` prefixes), and the house machine-annotation family `x-ai-` (WITH the trailing dash — bare `x-ai` and a look-alike like `x-aida-foo` are NOT declared), owned by this package rather than mirrored. `x-ai-` is a namespace, not an enumerated vocabulary; the one recommended, non-binding key is `x-ai-hint` (a string). Two constraints a consumer hits: after the prefix a key may use only `[A-Za-z0-9_$:-]` (ajv holds a keyword name to `/^[a-z_$][a-z0-9_$:-]*$/i`), so a dot, space, slash, `@`, `+` or non-ASCII character makes the engine gate reject the document as a finding; and the value must not contain an `$id` — or a repeated `$anchor` — at ANY depth, since ajv's reference collection walks unknown keywords for them (an empty-string `$id` resolves to the root id and collides too). Consumed by the lint, the `fromSchema` gate and the CLI's engines (`AjvValidator`, `AjvInstanceValidator` — through one shared ajv setup) so none can drift.
- **`DocumentLint.lint(document)`** → `DocumentLint.Finding[]`, never an error. Checks: `UnresolvedRef`, `UnknownKeyword`, `DescriptionWithoutUrl` (advisory), `DepthExceeded`.
- **`CatalogEntry`** — the `catalog.json` entry: `CatalogEntry.make({ name, description, fileMatch, baseUrl, fileBaseName?, versions? })` derives `url` and the `versions` map from the labels. `CatalogEntry.CatalogEntry` is the schema and class of an entry, and its own `make` takes the entry's fields, `url` included. `CatalogEntry.lintFileMatch` is the `fileMatch` hygiene lint (`CatalogEntry.LintFinding`: `GenericFileMatch`, `ComplexFileMatch`).
- **`SchemaVersioning`** — `SchemaVersioning.SchemaVersion`: **one-to-three-component** labels (`1`, `1.2`, `1.2.0`, optional prerelease, no build metadata) matched by a grammar regex and then validated by `@effected/semver` over the label padded to three components, ordered by SemVer precedence with missing components read as `0`; `parseResult`/`parse`, `InvalidSchemaVersionError`, an `Order` that is **numeric not lexical** (`1.10.0` > `1.9.0`) with the label round-tripping verbatim, plus `fileName`/`schemaUrl`/`catalogUrls` (`SchemaVersioning.CatalogUrls`) deriving both catalog modes. **File names follow SchemaStore's `<name>-<version>.json`**; only the label grammar diverges from the store's partial-label corpus (`agripparc-1.2.json`), so that a label can be split back out of a name or URL unambiguously. **`isPinned(version)`** — whether a label is non-prerelease, so a `"bump"` rule has something to move; the one predicate `DriftPolicy.decide` (behind `SchemaPipeline`'s `drift: "enforce"` guard) and `next` both read, so the two can never disagree. **`next(current, change)`** — the version label a `WriteChange` classification calls for: identity for anything but a `"contract"` change on a pinned label, otherwise a MINOR bump that keeps the label's component count (`1.2` → `1.3`, `1.2.3` → `1.3.0`), or a MAJOR bump for a one-component label (`1` → `2`); never mints a prerelease from a stable input.
- **`SchemaTarget.make`** — `{ schema, $id, path, name?, version?, changes? }`; `changes` is a `DriftPolicy.Tolerance` resolved into the target's `ChangeRules` (default `"semantic"`). **`name` is optional** (only catalog naming reads it) and **required when `version` is present**, enforced by an overload pair, so a versioned target without a name is a compile error.
- **`CanonicalJson`** — the deterministic serializer: insertion-order keys (assembly owns ordering, nothing is sorted), tab indent by default (`CanonicalJson.Options.indent`), LF, single trailing newline. Fails typed where `JSON.stringify` silently drops or rewrites: `NonJsonValueError` (with a JSON pointer) and `JsonDepthExceededError` (also catches cycles). `CanonicalJsonError` is the union. **`CanonicalJson.equals(left, right)`** — content equality under the same semantics: object key order ignored, arrays positional, non-plain objects by reference, total (a cyclic value equals itself; two distinct cyclic values report `false`).
- **`HostedSchema`** — a schema's derived public identity (`HostedSchema.github`, `schemastore`, `custom`, each answering a `HostedSchema.HostedSchema`). The getters `$id`, `url`, `fileName` answer for the current document and `idFor(v)` / `urlFor(v)` / `fileNameFor(v)` for any advertised label. **`resolvedCurrent` is an `Option<SchemaVersioning.SchemaVersion>`** — `Option.none()` for an unversioned schema — while the `idFor` family keeps an optional `version` argument, so `Option.getOrUndefined(hosted.resolvedCurrent)` feeds it directly. The parsed version list is **`resolvedVersions`** (empty when unversioned); `versions` is the option as given, unparsed labels or absent.

## A struct plus any other key

```ts
import { StructWithAdditional } from "@effected/schemastore/StructWithAdditional";
import { Schema } from "effect";

const Level = Schema.Literals(["off", "warn"]);

const Lint = StructWithAdditional(
  Schema.Struct({ broken_links: Schema.optionalKey(Level) }),
  Schema.Record(Schema.String, Level),
).annotate({ title: "Lint severities" });

// { broken_links: "off", recipes: { missing_photo: "warn" } } decodes.
// { brokn_links: "off" } fails at ["brokn_links"]: Expected object
```

- **A misspelt declared key is an undeclared one.** It is reported because its value does not fit `additional`. When a declared value and an additional one have the same shape, nothing can tell the two apart.
- **It has no excess keys of its own,** because `additional` judges whatever the struct does not declare. Nested structs keep theirs: decode with `{ onExcessProperty: "error", errors: "all" }` to report an unknown key inside them.
- **The index signature covers the declared keys in the type.** `value.broken_links` reads as its own type. An undeclared key reads as the union of every declared type and the additional one, so narrow it.
- **Annotate the result.** The struct's checks are kept and its annotations are not, as with `Schema.StructWithRest`.
- **`Schema.toJsonSchemaDocument` writes the same rule as one long `patternProperties` key.** Only `StoreDocument` and the commands built on it write `additionalProperties`.
- **For undeclared keys that share a prefix, use core:** `Schema.StructWithRest(struct, [Schema.Record(Schema.TemplateLiteral(["x-", Schema.String]), V)])` rejects every other key under `onExcessProperty: "error"`.

## Usage

```ts
import { SchemaFile, SchemaPipeline, SchemaTarget } from "@effected/schemastore";
import { AjvValidator } from "@effected/engine/schema";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer, Schema } from "effect";

const targets = [
  SchemaTarget.make({
    schema: Schema.Struct({ name: Schema.String }),
    $id: "https://example.com/config.schema.json",
    path: "schemas/config.schema.json",
  }),
];

const AppLayer = Layer.mergeAll(SchemaFile.layer, AjvValidator.layer).pipe(
  Layer.provide(NodeServices.layer),
);

// Generate: enforces, writes.
const generate = Effect.gen(function* () {
  for (const result of yield* SchemaPipeline.run(targets)) {
    yield* Effect.log(
      result.outcome === "written" ? `Written (${result.change}): ${result.path}` : `Unchanged: ${result.path}`,
    );
  }
}).pipe(Effect.provide(AppLayer));

// CI drift: reports, writes nothing.
const drift = SchemaPipeline.check(targets).pipe(Effect.provide(AppLayer));
```

## Testing

`SchemaValidator.layerTest({ validate })` for a scripted engine and `SchemaValidator.layerNoop` to switch validation off. `SchemaFile` needs no package-specific double: its `FileSystem` double is `@effected/memfs`, never `FileSystem.layerNoop`. `MemoryFileSystem.layerWith({ ...seed })` (plus `Path.layer`) seeds the file the pipeline's contract-change guard reads back, and an unseeded path is already a typed `NotFound` — a missing file needs no stub. For a "nothing written" proof, resolve `MemoryFileSystem.Volume` inside the same provide and assert on it. To prove `"unchanged"` means *untouched*, fault the two members `SchemaFile` writes through as defects, so any write dies loudly instead of landing:

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { SchemaFile, SchemaValidator } from "@effected/schemastore";
import { Layer, Path } from "effect";

const untouched = MemoryFileSystem.die(new Error("an unchanged run must not write"));

const ReadOnlyVolume = Layer.mergeAll(
  MemoryFileSystem.layerWith(
    { "/schemas/config.schema.json": "{}" },
    { faults: { makeDirectory: untouched, writeFileString: untouched } },
  ),
  Path.layer,
);

const layers = Layer.mergeAll(SchemaFile.layer.pipe(Layer.provide(ReadOnlyVolume)), ReadOnlyVolume, SchemaValidator.layerNoop);
```

`MemoryFileSystem.die` is a defect, not a typed failure, so a caller's `Effect.catch` cannot absorb the write and turn the proof green.

### Validate an instance against a document in a test

To assert what an editor will accept, run the real engine in the test: `InstanceValidator` with `AjvInstanceValidator.layer`, both flat names of `@effected/plugin/testing/schema`. It takes any JSON Schema document as a plain object, Draft-07 or the 2020-12 that `Schema.toJsonSchemaDocument` describes, so a committed document read from disk works the same way.

```ts
import { assert, layer } from "@effect/vitest";
import { AjvInstanceValidator, InstanceValidator } from "@effected/plugin/testing/schema";
import { StoreDocument } from "@effected/schemastore";
import { Effect, Schema } from "effect";

const Config = Schema.Struct({ port: Schema.Number });

layer(AjvInstanceValidator.layer)("the published config document", (it) => {
  it.effect("flags a misspelt key", () =>
    Effect.gen(function* () {
      const document = yield* StoreDocument.fromSchema(Config, { $id: "https://example.com/config.json" });
      const validator = yield* InstanceValidator;
      assert.deepStrictEqual(yield* validator.validate(document.toJson(), { port: 1 }), []);
      const findings = yield* validator.validate(document.toJson(), { port: 1, prot: 2 });
      assert.deepStrictEqual(findings.map(({ message }) => message), ['must NOT have additional properties: "prot"']);
    }),
  );
});
```

- **An instance the document rejects is a list of findings, not a failure.** Assert on the list. `InstanceValidatorError` means the document itself did not compile.
- **`additionalProperties` points at the object that holds the key,** not at the key. The message names the key.
- **The engine comes with `@effected/plugin`,** which a schema author already installs. The entry runs on the project's own `effect`, as `@effected/plugin/testing` does, and is apart from it because it carries `ajv`. Outside a test, run `effected schema validate`.

## Scope fence

**Must not grow into a general JSON Schema package**: no schema construction, no `$ref` resolution beyond the document's own `$defs` pool, no dialect conversion — core's `JsonSchema` owns the generation pipeline. The engine's ajv dependency does not widen this: ajv is the validation gate, not a construction surface. `@effected/json-schema` is off the roadmap entirely because core made it redundant.
