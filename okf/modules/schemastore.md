---
type: Module
title: "@effected/schemastore"
description: Builds, versions, validates and lints SchemaStore-shaped Draft-07 JSON Schema documents from Effect Schema sources, over core's generation pipeline.
status: stable
x-okfit-kind: package
resource: ../../packages/schemastore
x-okfit-layer: L3
tags:
  - architecture
  - bundle
sources:
  - id: package-json
    resource: ../../packages/schemastore/package.json
  - id: entrypoint
    resource: ../../packages/schemastore/src/index.ts
  - id: keyword-families
    resource: ../../packages/schemastore/src/KeywordFamilies.ts
  - id: annotation-tests
    resource: ../../packages/schemastore/__test__/annotation-carrying.test.ts
  - id: pipeline-tests
    resource: ../../packages/schemastore/__test__/schema-pipeline.test.ts
  - id: limits
    resource: ../../packages/schemastore/src/internal/limits.ts
  - id: hosted-schema
    resource: ../../packages/schemastore/src/HostedSchema.ts
  - id: store-document
    resource: ../../packages/schemastore/src/StoreDocument.ts
  - id: struct-with-additional
    resource: ../../packages/schemastore/__test__/struct-with-additional.test.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T00:12:40Z
x-okfit-integrity:
  generated:
    body: b76227e5fcfd5538
---

# @effected/schemastore

`@effected/schemastore` builds, validates, versions and publishes JSON
Schema documents generated from Effect Schema sources, in the shape
SchemaStore and its consuming toolchain — vscode-json-languageservice,
redhat's yaml-language-server, taplo, tombi, IntelliJ — expect, plus the
catalog-entry and editor-association artifacts around them.

The division of labour with `effect` core is the package's organizing
idea: core owns the generation pipeline, this package owns the
SchemaStore shape around it. Core's `Schema.toJsonSchemaDocument`
produces Draft 2020-12 and `JsonSchema.toDocumentDraft07` lowers it;
everything this package does is assembly, annotation admission,
versioning, lint, validation and IO on top of that.

## Scope fence

`@effected/json-schema` never existed as a separate package and is off
the roadmap entirely — core's `JsonSchema` module made it redundant.
This package stays the narrow publication, catalog, versioning and lint
layer, and must not grow into a general JSON Schema package: schema
construction, `$ref` resolution beyond the document's own `$defs` pool,
and dialect conversion all belong to core's `JsonSchema`, never here.
[`StructWithAdditional`](#structs-with-a-schema-for-undeclared-keys) is an
Effect Schema constructor, not a JSON Schema one, and it is here for its
emitted form alone: core has no schema whose document is `properties` plus
`additionalProperties: <schema>`. A constructor that emits correctly through
core has no place here.
This is an explicit non-goal, not a deferral, and the tool's `ajv`
dependency does not widen it — ajv is the validation gate the command
runs, not a construction or conversion surface. Also out of scope: generating positive and negative
test fixtures, submitting PRs to SchemaStore (the package produces
artifacts; humans submit), and presentation formatting beyond canonical
JSON.

## Dependencies and IO (`ajv` was a direct dependency 2026-08-04 to 2026-09-15)

The runtime dependencies are `@effected/files`,
[`@effected/telemetry`](telemetry.md) (which itself depends only on
`effect`) and `@effected/semver` — the last regular, not peer —
backing version ordering and label validation, with no `SemVer.SemVer`
surfacing in the public API; `effect` is the peer.[^package-json] No
third-party runtime dependency remains: `ajv` and `ajv-formats` moved
to [`@effected/engine`](engine.md) with the engine,
so an application that imports this package at runtime — for
`HostedSchema`, say — never pulls a validator into its install or its
bundle. All IO lives in `SchemaFile` over core `FileSystem`/`Path`
required in `R`; every other module is pure. There is deliberately no
`@effected/glob` edge: the `fileMatch` hygiene lint is pattern-*shape*
analysis and never matches a pattern against a path, so structural
checks suffice.

The package was integrated between 2026-08-04, when it took `ajv`
directly ([the retier decision](../decisions/schemastore-retier-to-integrated.md),
now superseded), and 2026-09-15, when the command became the only
real-engine consumer and the adapter moved out
([the engine lives in the effected tool](../decisions/schemastore-engine-lives-in-the-cli.md)).
Taking an engine back is a fresh decision held to the same two facts, not a
free ride on either.

## What SchemaStore's contract requires

Several decisions below look arbitrary in isolation without these
constraints in view:

- **Draft-07 is the dialect** — later drafts are not yet recommended by
  the store, which is what makes the 2020-12 → Draft-07 lowering the
  correct pipeline rather than a legacy accident.
- **ajv strict mode is the gate.** Non-strict is a per-schema opt-out in
  the store's own validation config, so owning the SchemaStore shape
  means having a story for real-engine validation.
- **Versioned schemas are separate files** suffixed with the version,
  plus a version map in the catalog entry whose top-level URL points at
  the latest; unversioned schemas are a single plain-named file.
- **`fileMatch` patterns must avoid generic names** and use simple glob
  constructs, with alternations expanded into multiple simple patterns.
- **Language servers consume non-standard keyword families** — the
  vscode set by exact name, plus the taplo, tombi and IntelliJ prefixes —
  that must ride from Effect Schema annotations into emitted documents
  and interact with the ajv gate, since an unknown keyword fails strict
  mode.

## Module surface

One file per module, each a set of plain named exports. The index holds only
`export * as X` lines, and each module is also a subpath of its own name
([the module shape](../conventions/module-shape.md)).[^entrypoint] There is no
`./node` entry, because the package needs nothing of Node, and no `./testing`
entry, because each validator module holds its own doubles. Where the module
and its main export share a name, the export is written twice:
`SchemaFile.SchemaFile` is the service and `HostedSchema.HostedSchema` the
class. `SchemaTarget`, `SchemaFile`, the two validators, `HostedSchema`,
`CatalogEntry` and `StoreDocument` have such an export; the other modules are
functions, constants and types. The load-bearing division:

- **`StoreDocument`** — the assembly. Owns the `#/definitions` →
  `#/$defs` `$ref` rewrite the Draft-07 lowering makes necessary, the
  annotation-key admission gate (`UndeclaredAnnotationKeyError`), the
  `rootAnnotations` override merged onto the root after assembly, the
  closed-objects default (`onExcessProperty: "error"`; see
  [closed by default](#generated-objects-are-closed-by-default)), and
  the publication shape itself. The package owns assembly, not a JSON
  Schema engine.
- **`StructWithAdditional`** — `StructWithAdditional.StructWithAdditional`, a struct whose undeclared keys have a schema
  of their own; see
  [structs with a schema for undeclared keys](#structs-with-a-schema-for-undeclared-keys).
- **`EncodedKey`** — `EncodedKey.annotate`, key annotations on the encoded side of a struct
  key or tuple element; see
  [a key annotation reaches the document from the encoded side](#a-key-annotation-reaches-the-document-from-the-encoded-side).
- **`SchemaTarget`** — the target manifest vocabulary: schema, identity,
  destination path, optional name and version, and two optional
  generation options the pipeline forwards to `StoreDocument.fromSchema`
  so each target states its own generation contract: `jsonSchema`
  (`Schema.ToJsonSchemaOptions` — `{ onExcessProperty: "ignore" }` is
  how one target reopens a document the default closes) and
  `rootAnnotations`.
- **`SchemaVersioning`** — both catalog modes and the version grammar,
  plus `isPinned` and `next`; see [Versioning](#versioning-schemastores-file-convention-semvers-label-grammar).
- **`CatalogEntry`** — the catalog entry shape plus the `fileMatch`
  hygiene lint.
- **`DocumentLint`** — owned structural checks: `$ref` resolution
  against the `$defs` pool, unknown keywords outside the declared
  families, best-practice advisories, and a depth cap that degrades to a
  finding rather than throwing.
- **`CanonicalJson`** — the owned deterministic serializer. A library
  must own canonical JSON rather than shelling out to a formatter
  binary; it fails typed on values `JSON.stringify` would silently drop
  or rewrite. It also exports `equals(left, right)`, parsed-content
  equality under the serializer's own semantics — object key order
  ignored, array order significant, `NaN` never equal, total past a
  stack guard — so `DocumentDiff`, `SchemaFile` and a consumer writing
  its own JSON artifact (the command's catalog entries) decide "unchanged"
  by one rule.
- **`KeywordFamilies`** — the one owner of the declared non-standard
  keyword registry, in two groups: the upstream language-server families
  and the house `x-ai-` machine-annotation namespace. The assembly, the
  lint and the validator all consume its single predicate, so they
  cannot drift on what counts as declared. The upstream group is the
  vscode five by exact name plus the `x-taplo`, `x-tombi-` and
  `x-intellij-` prefixes, mirrored from SchemaStore's CONTRIBUTING;
  `x-ai-` (with the dash — bare `x-ai` and a look-alike like `x-aida-foo`
  stay undeclared) is owned here, a namespace rather than a vocabulary
  whose one recommended, non-binding key is `x-ai-hint`. No upstream
  sanctions it: it is for self-hosted publication, not schemastore.org
  submission without that repo's own config entry.[^keyword-families]
  What a namespace cannot promise is bounded by the engine — see
  [declared-family keys are bounded by ajv](../limitations/schemastore-declared-family-keys-are-bounded-by-ajv.md).
- **`SchemaValidator`** — the validation contract and its doubles; the
  engine is the tool's `AjvValidator`. See
  [the validation gate](#the-validation-gate-ajv-ships-closed).
- **`InstanceValidator`** — the payload-against-document validation
  contract and its doubles; the engine is the tool's
  `AjvInstanceValidator`. See
  [the validation gate](#the-validation-gate-ajv-ships-closed).
- **`DocumentDiff`** — pure change classification; see
  [change classification](#change-classification-annotations-versus-contract).
- **`SchemaFile`** — the one IO module; see
  [write-if-changed](#write-if-changed-compares-content-not-bytes).
- **`SchemaPipeline`** — the emit verb, carrying the drift guard
  (`DriftEnforcement`, `SchemaChangeRefusedError`, `RefusedSchemaChange`); see
  [the pipeline](#the-pipeline-orchestration-as-a-shipped-surface).
- **`DriftPolicy`** — the one decision over a target's `WriteChange` and its
  `ChangeRules` (`write`, `bump` or `refuse` per kind of change), read by the
  pipeline's guard and by the tool alike; see [the config contract](#the-config-contract-defineconfig-and-drift-rules).
- **`HostedSchema`** — a `Schema.Class` over `{ name, baseUrl, versions?,
  current?, layout? }`: where a document is hosted and which version is
  current, the one value an application derives its `$schema` URL from
  and hands to `defineConfig`; see
  [hosted identity](#hosted-identity-one-value-for-schema-and-id). Also
  the home of `HostedSchema.ID_BASE` and `HostedSchema.CATALOG_BASE`.
- **`SchemastoreConfig`** — `defineConfig`, the keyed `schemastore.config.ts`
  contract; see [the config contract](#the-config-contract-defineconfig-and-drift-rules).
  A `ResolvedSchema` keeps the `HostedSchema` it was given as `hosted`, exactly as given.
- **`SchemastoreVersion`** — which copy of this package produced a value:
  `current` is this copy's version and `get(value)` reads the stamp on a
  value, `Option.none()` when it carries none ([the version check](#version-stamp-and-brand-recognition)).

There is no annotation-carrier module. `AnnotationCarriers` existed to
re-graft declared keys after the Draft-07 lowering dropped them; core
stopped dropping them and the module was deleted, along with its
`CarrierDepthExceededError`. Admission is now `StoreDocument`'s own
gate.

## Annotation carrying: core carries the keywords, the package owns admission

Effect rc.112 (Effect-TS/effect#7420, "Make JSON Schema dialect
conversions preserve custom keywords") made `JsonSchema.toDocumentDraft07`
copy unknown and custom keywords through as opaque values, in place,
including across the coordinate moves the lowering performs — 2020-12
`prefixItems[i]` → Draft-07 `items[i]`, and a trailing `items` schema →
`additionalItems`. This falsified the predecessor design's premise, which
held that the lowering dropped every keyword outside its fixed
copy-list; that premise was true of the prereleases it was probed
against. `AnnotationCarriers`, a parallel walk mirroring the lowering's
descent rules, existed solely to put the dropped keys back afterwards.
Re-probed at rc.112, the re-graft proved redundant in every required
case (field node, root node, a `$defs` pool entry reached through
`suspend`, the tuple-item move, the rest-element move, and an annotation
landing in an `allOf` position beside a check). The module was deleted;
the probes are permanent tests in `__test__/annotation-carrying.test.ts`,
asserting directly on raw `JsonSchema.toDocumentDraft07` output so a
regression in core is attributed to core rather than rediscovered as a
package bug.

What the deletion moved rather than removed is **admission**. The
package previously relied on the lowering's drop as its enforcement — a
caller-supplied `includeAnnotationKey` could admit any key it liked, and
anything outside the declared families quietly vanished during
lowering. Core's fix exposed that reliance by shipping those keys
straight into the emitted document. The gate is now the package's own:
`StoreDocument.fromSchema` / `fromSchemaResult` fail with the `@public`
typed `UndeclaredAnnotationKeyError` (carrying the document's `$id` and
the sorted offending `keys`) when the caller's predicate admits a key
outside the declared families. Failing loudly beats both alternatives:
emitting the key ships a document SchemaStore's own ajv-strict gate
rejects, and silently omitting it hides the mistake in the caller's
predicate.

Three consumer-facing facts:

- **Annotate at the definition site.** Annotating a hoisted or
  identifier'd schema at its *usage* site reaches neither the `$ref`
  node nor the `$defs` pool entry, even at 2020-12 — the annotation
  silently carries nothing.
- **The declared families are default-on and cannot be turned off.**
  They are admitted regardless of what a supplied `includeAnnotationKey`
  answers; the predicate's only remaining role is admitting a key that
  fails the build.
- **Carried values are shared by reference, not cloned.** A declared
  key's value in the emitted document is the same object the caller
  handed to `.annotate()`; mutating a carried `x-ai-hint` payload in
  place corrupts every later emission from that schema, not merely this
  document.

The `#/definitions` → `#/$defs` rewrite deliberately does not descend
into a declared-family value: those payloads are opaque advice to a
language server, and a `$ref`-shaped string inside one means whatever
that tool says it means.

A `Schema.Class` root must be annotated on the `Struct` it wraps, never
on the class — class-argument or class-level `.annotate()` keys sit on
the class node, but core generates the `$defs` entry from the *encoded*
fields `Struct`, so title, description and the declared families vanish
unless annotated on that inner struct. This is by design, not a core
bug (Effect-TS/effect#8084, closed as such), and the inner-Struct rule
stands; the `rootAnnotations` override below is its complement, not a
replacement.

`StoreDocument.Options`' `rootAnnotations` (and `SchemaTarget.rootAnnotations`,
which `SchemaPipeline` forwards) is the escape hatch for a generator-side
annotation loss the source schema cannot express — a filtered field, or
a root whose annotations core does not carry. The map is merged onto the
emitted root after assembly, override keys winning over generated ones
and `undefined` values skipped rather than written. Admission is gated
up front, before anything is generated: a key must be one of the
standard annotation keywords (`title`, `description`, `$comment`,
`default`, `examples`, `readOnly`, `writeOnly`, `contentMediaType`,
`contentEncoding` — the last two are Draft-07 §8 content vocabulary,
annotations ajv does not assert) or fall in a declared
keyword family, and anything else fails `UndeclaredAnnotationKeyError`
naming the override keys — so when both this gate and the
`includeAnnotationKey` gate would fire, the override's keys are the ones
reported, and the override can never smuggle in an assertion keyword.
Placement follows Draft-07's rule that validators ignore `$ref`
siblings: when the assembled root is exactly a bare local `$ref`
(`{ "$ref": "#/$defs/X" }`, the shape a `Schema.Class` root produces),
AND the root is that entry's only referent, the merge lands on the
`$defs` entry the pointer names — decoded through core's
`JsonPointer.parseUriFragment`, so a pointer-escaped or percent-encoded
name resolves — rather than on a root that would carry the keys nowhere.
When the entry has other referents (a recursive class, or one another
definition reaches — counted over `root` and every `defs` entry, never
inside a declared-family payload) the root becomes
`{ ...overrides, allOf: [{ $ref }] }`, the Draft-07 shape that annotates
a root without titling every occurrence of the type. `DocumentLint`'s
`DescriptionWithoutUrl` reads the description from wherever assembly
put it (the entry, at `/$defs/<name>/description`, for a bare `$ref`
root), so the advisory and the override agree on placement. Override
values are shared by reference exactly like `.annotate()` payloads, and
the `$ref` rewrite never walks them.

### A key annotation reaches the document from the encoded side

Core's `annotateKey` writes into the context of the top AST node, the decoded
side's key, while `Schema.toJsonSchemaDocument` reads a property's key
annotations from the end of the encoding chain. So on a key whose schema has
an encoding (a `Schema.Class`, `NumberFromString`) an `annotateKey`
description is absent from the document. That is core as built, not a kit
defect (#1673).[^annotation-tests] `EncodedKey.annotate` is the key-level twin
of core's `Schema.annotateEncoded`, `flip(flip(self).annotateKey(...))`: it
keeps the schema's type, the key's optionality and the `$defs` pool, and the
document gets the `allOf` form. A `messageMissingKey` stays on `annotateKey`,
since decoding reports the decoded side's. The package does not mirror
`annotateKey` onto the encoded side during generation: that would be a second
walk of the source AST beside the generated document.

## Generated objects are closed by default

`StoreDocument.fromSchema` generates with `onExcessProperty: "error"`
unless the caller's `jsonSchema` says otherwise,[^store-document] so every object in an
emitted document carries `additionalProperties: false`. Core's own
`Schema.toJsonSchemaDocument` default flipped to `"ignore"` (open) at
rc.113, and the package deliberately does not follow it: a published
document is a contract, and an open object lets an editor accept a
typo'd key with no complaint, which is exactly the class of mistake a
config schema exists to catch. `jsonSchema: { onExcessProperty: "ignore" }`
on a target (or a `defineConfig` entry) reopens that one document; the
option lives on the target rather than on the pipeline so the document
stays self-describing (#688). The change was breaking for any consumer
that relied on the open default — see
[closed objects by default](../decisions/schemastore-closed-objects-by-default.md).

## Structs with a schema for undeclared keys

`StructWithAdditional.StructWithAdditional(struct, additional)` is "these keys, plus any other key
that holds an `additional`", the meaning Draft-07 gives
`additionalProperties`. Core's `Schema.StructWithRest` with a
`Record(String, …)` means something else: the record judges every key, the
declared ones included, at decode and in the `allOf` member the document
gets.[^struct-with-additional]

- **Decode and encode are core's.** The value is a `StructWithRest` whose
  record key is checked against the declared names, so core never hands a
  declared key to the record.
- **Emission has two steps.** Core's generator can state "every key but
  these" only as a pattern, so the key check declares a negative-lookahead
  one. `StoreDocument` recomputes that pattern from each node's own
  `properties` and, when it is the node's only pattern, writes
  `additionalProperties` instead. Both sides call one internal function. A
  document core generates alone keeps the pattern, which is long but says the
  same.
- **The pattern, not a marker, is what is recognized.** The check needs no
  annotation that could leak into a document, and a miss leaves a correct
  document behind.
- **The type is wider than the value.** A TypeScript index signature covers
  the declared keys, so an undeclared key reads as the union of the additional
  type and every declared one.

## Versioning: SchemaStore's file convention, SemVer's label grammar

The file-name convention stays the store's: `<name>-<version>.json`,
hyphen-separated, matching its guide and its corpus.

The label grammar accepts one to three components — `major`,
`major.minor` or `major.minor.patch`, with an optional prerelease —
matched by a grammar regex first and then checked through
`@effected/semver`'s own parse over the label padded to three components:
the regex admits the shape, the parse settles validity and rejects build
metadata. The store's own labels
are commonly two-part, and a config author writing `okfit-1.2.json`
should not have to spell `1.2.0`; a missing component reads as `0` for
ordering, so `1`, `1.0` and `1.0.0` compare equal while each label
round-trips verbatim into its file name. `defineConfig` refuses two
spellings of one version under one name for exactly that reason. Build
metadata is rejected (SemVer precedence ignores it, so two labels
differing only in build would both claim to be latest), and surrounding
whitespace is rejected since the underlying parse trims and an
untrimmed label would round-trip verbatim into a file name.

`isPinned` is the one predicate the contract guard and the version bump
both read, because they must never disagree: a label with no
prerelease is "pinned" — a published, URL-pinned document — and both
`DriftPolicy.decide` (whose `"bump"` falls back to `"refuse"` without a
pinned label) and `SchemaVersioning.next` consume the exact same test. `next(current, change)` is pure and total
with three arms: any non-`"contract"` classification is identity; a
non-pinned (prerelease) `current` is identity; otherwise a MINOR bump
that preserves the label's component count (`1` → `2`, major being
the only axis a one-component label has; `1.2` → `1.3`; `1.2.3` →
`1.3.0`). It is a suggestion the command surfaces, not a
verdict — a schema's change rules decide whether its document may
change at all — so the bump's job is to be strictly greater and
conspicuous, not to encode SemVer compatibility: `DocumentDiff` cannot
distinguish an added optional property from a removed required one, so
every contract change reads as breaking regardless of whether it
actually is.

## The config contract: defineConfig and drift rules

The [`effected schema` command](../interfaces/schema-commands.md) and the pipeline's own guard read one
policy that stays in this library. `SchemaTarget.changes` (always present)
is a `ChangeRules`: an action for each annotation edit (`added`, `changed`,
`removed`) and one for a contract change, each `"write"`, `"bump"` or
`"refuse"`. `DriftPolicy.decide({ change, version?, annotationEdits? },
rules)` answers the strictest action the change calls for, with
`nextVersion` on a `"bump"`; a `"bump"` without a pinned label is
`"refuse"`, since there is nothing to bump. `classify` is `"drift"` exactly
when that action is not `"write"`. A config states the rules per schema or
config-wide as `drift`: a preset name (`"open"` writes everything,
`"semantic"` — the default — writes annotations and bumps a contract change,
`"strict"` bumps both) or the rules spelled out, a field left out keeping
the config's own (`{ annotations: { removed: "refuse" } }` refuses a lost
`title` or `description` and writes a reworded one). `DriftPolicy.rules`
resolves either spelling; `DriftPolicy.defaults` is `{ policy: "semantic",
onDrift: "error" }`. The rules replaced a `published` flag: the question a
schema answers is which changes it lets a build write, not whether anyone
depends on it, so `defineConfig` refuses a `published` key (and the old
`drift: "allow"`, now `"open"`) and names the replacement.

`defineConfig` is the `schemastore.config.ts` contract, pure and IO-free,
keyed by schema name:

```ts
import { defineConfig } from "@effected/schemastore/SchemastoreConfig";
import { OkfitConfig } from "./src/config-schema.js";

export default defineConfig({
  name: "okfit",
  outputDir: "schemas",
  baseUrl: "schemastore",
  schemas: {
    okfit: {
      schema: OkfitConfig,
      versions: ["1.0"],
      drift: { annotations: { removed: "refuse" } },
      catalog: { description: "okfit configuration", fileMatch: ["okfit.toml", ".okfit.toml"] },
    },
  },
});
```

A first-run config declares a single label; a second label is appended to
`versions` only once the first is released and its file already exists on
disk — see [the schema commands' drift table](../interfaces/schema-commands.md#drift) and the
`effected-tool` skill's `schemastore/drift-and-versioning.md` page
for the lifecycle.

Self-hosted, the same entry takes
`baseUrl: "https://raw.githubusercontent.com/o/r/main/schemas"` and derives
`schemas/1.1/okfit-1.1.json` (the `"versioned"` layout) instead of the flat
SchemaStore file.

The record key IS the schema's `name` — every derived `path`, `$id` and
catalog URL is built from it, so it must satisfy the existing simple-name
rule (non-empty, no separators, no whitespace). **Identity is derived, never
cross-checked: `$id`, the file path and every catalog URL come from one
`HostedSchema` (`idFor`, `urlFor`, `fileNameFor` over one resolved
hosting); there is no `$id` override by
design (#715)** — `layout` covers the one known divergence, and an override
would reopen exactly the disagreement #715 is about. `versions` lists every
label the catalog advertises; exactly one of them, `current` (default: the
highest under `SchemaVersioning.Order`), is generated from `schema`, and the
rest become **frozen** `FrozenVersion` entries (`version`, `path`, `$id`,
`url` — `$id` and `url` differ only under `"schemastore"`) — files that
already exist on disk, advertised by the catalog and verified on disk by
the command (existence and the declared `$id`), never regenerated. `outputDir` is top-level only, one destination per config;
`baseUrl` and `drift` are top-level defaults an entry may override; `onDrift`
is run-wide and not overridable. A `catalog` block is
`{ name?, description, fileMatch }`: `name` is the entry's display name
in the catalog, defaulting to the key, and is the ONE thing it changes —
`CatalogEntry.make` gets the key as `fileBaseName`, so the file,
`$id` and every catalog URL still derive from the key (a versioned
`<version>/<name>.json` layout keeps short file names under a descriptive
catalog name, the reposets ask in #924). `catalog` is opt-in on any host but
**required** under `baseUrl: "schemastore"` — hosting there means being in
its catalog — and `layout` is only meaningful for a custom URL, an error
under `"schemastore"`, which serves one flat shape.

`baseUrl: "schemastore"` means two hosts, a verified fact and not a guess:
hosted documents carry `$id: https://json.schemastore.org/<file>` while
`catalog.json` points `url` at `https://www.schemastore.org/<file>`
(checked against `clangd.json` and `agripparc-1.4.json` on 2026-09-14). A
custom `baseUrl` is one base for both `$id` and the catalog URL instead.

### Hosted identity: one value for `$schema` and `$id`

An application that writes `$schema` into its own output has to spell the
URL the command will emit as `$id`, and two hand-derivations of one URL drift.
`HostedSchema` is the one value both read.[^hosted-schema] It is a `Schema.Class` over the
raw fields `defineConfig` accepts by hand — `{ name, baseUrl, versions?,
current?, layout? }` — with three named constructors, each validating
through a decode and throwing a plain `Error` naming the reason (the
class's `make` buries the same message in `cause`, so the named
constructors are the documented path):

- `HostedSchema.github({ repo, branch = "main", path?, name, versions?,
  current?, layout? })` derives
  `https://raw.githubusercontent.com/<repo>/<branch>[/<path>]`;
- `HostedSchema.schemastore({ name, versions?, current? })` sets
  `baseUrl: "schemastore"` and forces the flat layout;
- `HostedSchema.custom({ baseUrl: string | URL, name, versions?, current?,
  layout? })` takes any `https://` directory, trailing slash trimmed.

The getters are the resolved identity — `$id`, `url`, `fileName` for the
current document, `idBase`, `catalogBase`, `resolvedLayout`,
`resolvedVersions`, `resolvedCurrent` — and `idFor(v)`, `urlFor(v)`,
`fileNameFor(v)` answer the same for any advertised label. `$id` and `url`
differ only under `"schemastore"`. `resolvedCurrent` is an
`Option<SchemaVersion>`, `Option.none()` for an unversioned schema, because
the kit's [lookups return `Option`](../conventions/lookups-return-option.md); the `idFor` family keeps its optional
`version` argument, where an omitted version names the unversioned document. One private `resolve` walk backs both
the class check and every getter, so what the check admits is exactly what
the getters read.

A `defineConfig` entry hands the value in as the optional `hosted` field.
Such an entry must be keyed by `hosted.name` and must not spell `baseUrl`,
`versions`, `current` or `layout` beside it — the hosted identity owns
them — and the config-level `baseUrl` default is ignored for it. An entry
without `hosted` is lowered onto a `HostedSchema` internally from its own
fields and the config default, so `defineConfig` delegates every hosting
and version rule to the class: the two spellings cannot diverge.

### Validation: one decode per level, then the cross-field rules

`defineConfig` decodes its input with one `Schema.Struct` per level (the
config, then each entry) under `errors: "all"` — every issue on an entry
is reported at once — and `onExcessProperty: "error"`, so a typo'd key is
named and rejected rather than silently dropped. A decode failure throws a
plain `Error` shaped `defineConfig: schema "<name>" Expected string at
["baseUrl"]` (the decode issues, newlines collapsed onto one line); the
literal unions for `drift`, `onDrift` and `layout` are derived from the
exported types through an exhaustive-`Record` helper, so the accepted
lists cannot drift from the types. The rules a decode cannot express stay
hand-written after it: an empty `schemas` record; a config `name` or a
key that fails the simple-name rule; a `catalogDir` that is `outputDir`
or that a derived document sits directly in; a `hosted` entry keyed differently from `hosted.name`,
or spelling a hosting field beside it; an entry with no `baseUrl` and no
config default; a missing `catalog` under `"schemastore"`; two cataloged
schemas whose entries resolve to one catalog `name` (a `catalog.name`, else
the key — so a display name equal to another cataloged schema's key
collides; the command's merge refuses the same across configs); and an output
path (a target, a frozen file, the config's catalog slice
`<catalogDir>/<name>.json` or the merged `catalog.json` in `catalogDir`'s
parent) declared twice,
compared after lexical normalisation. The version and hosting rules — an
empty `versions` array, an unparseable or duplicate label, `current`
without `versions` or not among them, `layout` under `"schemastore"`, a
`baseUrl` that is neither `"schemastore"` nor `https://` — are
`HostedSchema`'s, surfaced under the same prefix. Every failure is a plain
`Error`, never a raw `TypeError`; the command wraps the throw into its typed
load error (exit `2`). The result is branded with a private symbol so
`isSchemastoreConfig` recognises a loaded module's default export without
the loader inspecting its shape.

`SchemaTarget.make` survives unchanged as the library-level primitive for a
caller driving `SchemaPipeline` directly; `defineConfig` lowers each entry
onto it. The old array-of-targets config input and its
per-target catalog/entry-pair types no longer exist. Together with the
widened version grammar above, this is the whole surface the command needs
from the library.

### Version stamp and brand recognition

A tool that loads a consumer's config can run a different copy of this package than the one that built the config's values. Two
mechanisms let it tell, and let it decide rather than crash.[^hosted-schema] **A stamp:** `HostedSchema`'s prototype and the
`defineConfig` result carry the package's version, non-enumerable and under `Symbol.for("@effected/schemastore/version")`, so it
stays out of structural equality, `Schema` encoding and object spread; the value is `process.env.__PACKAGE_VERSION__`, which the
bundler replaces at build, read in one internal module, with `"0.0.0"` for an unbuilt source run. `SchemastoreVersion.get(value)`
reads any copy's stamp. **A brand:** `defineConfig` recognizes a `HostedSchema` by a `Symbol.for("@effected/schemastore/HostedSchema")`
brand on the prototype instead of `instanceof`, which fails across two copies inside the config's own evaluation, where no flag of the
tool's could reach. A value from another copy is kept as given on `ResolvedSchema.hosted`, and the identity is rebuilt from its raw
fields (`baseUrl`, `versions`, `current`, `layout`, `appendVersion`) with this copy's rules, whatever that copy's getters do. The tool's
comparison and its policy are [a Decision](../decisions/schema-version-mismatch-check.md); two copies at one version are not told apart.

## The validation gate: ajv ships closed

This package ships the contracts — the `SchemaValidator` module, with the
service, its `Shape` and `Options`, `SchemaValidatorError`,
`ValidationFinding`, `layerNoop`, `makeTest` and `layerTest`, and the
`InstanceValidator` module with the same set, its own
`InstanceValidatorError` and `InstanceFinding` — and no engine.
`SchemaValidator` answers "is this document valid JSON Schema";
`InstanceValidator` answers the question it does not: "does this payload
conform to the published document it names in `$schema`". The one shipped
`SchemaValidator` implementation is `AjvValidator.layer`, and the one
shipped `InstanceValidator` implementation is `AjvInstanceValidator.layer`
— the same ajv strict-mode setup through one shared `makeAjv`, pointed at
a payload instance instead of the meta-schema — both exported from
[`@effected/engine`](engine.md)'s `./schema` subpath, which the commands
compose at their edges and a program driving `SchemaPipeline` or
validating payloads itself can import ([the engine lives in the effected tool](../decisions/schemastore-engine-lives-in-the-cli.md)).
The channel convention is the library's: findings are values, and the
error channel is reserved for the engine failing as a mechanism. The
subjects differ, so the same compile failure splits: for
`SchemaValidator` the document IS the subject and a document the engine
refuses is a finding; for `InstanceValidator` the subject is the
instance, and a document that yields no verdict is
`InstanceValidatorError`.

See [ajv ships closed](../decisions/schemastore-ajv-ships-closed.md) for
the full reasoning and the alternatives it overturned. The shipped layer
registers every declared keyword family found in the document before
compiling, so ajv strict mode cannot reject the language-server families
the lint deliberately allows — one predicate governs both verdicts. For
the same reason it registers the standard `ajv-formats` vocabulary, and
only the vocabulary (`addFormats(ajv, { keywords: false })`): without
it, strict mode rejects every document using `format` at all, so a
consumer could not express "this string is an ISO-8601 instant" in a
published document. An unknown format string is still a strict-mode
rejection, and the plugin's `keywords` option stays off, because
enabling it would also register `formatMaximum`/`formatMinimum` and
their exclusive variants, which `DocumentLint` answers as unknown
keywords — exactly the two-verdicts drift the declared-families rule
exists to prevent.

## Write-if-changed compares content, not bytes

See [write-if-changed compares content](../decisions/schemastore-write-if-changed-compares-content.md).
`outcome`/`wouldWrite` are the authoritative "was/would the file be
touched" answers — never infer it from `change`, which reads `"none"`
on a `compare: "bytes"` write. `write` and `check` share one internal
comparison helper so the two routes cannot disagree, and `check` never
writes, since a CI drift job must not regenerate. An existing file that
does not parse is classified as a contract change and repaired, not
failed typed — failing would leave a hand-corrupted generated file
permanently un-regenerable. A `check` result also carries the canonical text a write would put on disk (`generated`) and the file's text as it is (`existing`, absent when the file is missing), and `SchemaPipeline.check` forwards both on each target's result, so a caller can show a line diff for a document it did not write without reading the file again.

`SchemaFile.WriteOptions`' `links` (`"follow"` by default, or `"replace"`) is forwarded to `AtomicFile.write` when a write happens, so a schema path that is a symlink is either written through or replaced by a regular file. It decides how the write lands, not whether one is needed: the comparison still reads the file the link points to. `confineTo` is forwarded the same way, with `AtomicFile.write`'s semantics (a refusal is the `SchemaFileWriteError`'s `cause`, the `AtomicFileWriteError` itself with `operation: "confine"`, the parent is created with `AtomicFile.makeParents`). It governs the write alone: an `"unchanged"` target is not checked, and `check` ignores it.

## Change classification: annotations versus contract

If the writer parses both sides anyway, it can say what kind of change
it found: none, annotations-only, or contract. The governing principle:
a keyword is a CONTRACT change when it alters what a validator asserts
or what data a generic tool writes into an instance; a keyword that
alters only the advice given to a reader — human or machine — is an
ANNOTATION. That test puts `default`/`examples`/`readOnly`/`writeOnly`
on the contract side despite Draft-07's own taxonomy calling them
annotations (a generic tool acts on them), and puts `x-ai-*` on the
annotation side despite it being a family this package itself declared
(it advises a machine reader and asserts nothing). Adopting `x-ai-*` on
an already-published, versioned document rewrites that file in place
rather than cutting a new version, because the change classifies as
`"annotations"` — that is correct, not a gap, since the annotation is
transparently replaceable by definition. The asymmetry is deliberate:
misreporting a contract change as annotations ships a silent breaking
change, while the reverse costs only an unnecessary version bump.

The leaf value comparison is `CanonicalJson.equals`, whose stack guard
(`MAX_NESTING_DEPTH * 8`, owned by `CanonicalJson`, not `DocumentDiff`)
is deliberately looser than the structural depth cap
(`MAX_NESTING_DEPTH = 256`);[^limits] sharing one budget was a real
bug, since the structural walk stopped classifying at the cap and
handed the remainder to a comparison that then ran out of frames before
reaching the leaves, comparing a deeply-nested but identical document as
different. The structural cap guards four recursive surfaces, each in
its own channel: the `$ref` rewrite fails typed `SchemaConversionError`,
the canonical emitter fails typed `JsonDepthExceededError` (which also
intercepts cycles), the lint degrades to a `DepthExceeded` finding so it
stays total, and the diff stops classifying and reads any difference
below the cap as `"contract"` — the safe direction.

## The pipeline: orchestration as a shipped surface

The generate → lint → validate → gate → write loop is shipped because
every consumer was writing it independently and would diverge on error
shape, log wording and — most consequentially — gating policy. It adds
no JSON Schema capability at all, only orchestration over modules
already owned.

`SchemaPipeline` is plain functions, not a `Context.Service` — its
requirements compose through `R` for free, and a service would add a
layer to wire for no capability the consumer lacks. Gating is policy and
must be overridable: the default treats warnings as blocking, which is
right, but a hardcoded policy would send anyone who disagrees back to
hand-rolling the whole loop. Findings are values, never logs: both
gates' findings normalize into one `PipelineFinding` shape (engine
findings always `"warning"`) so a single `blocking` predicate judges
lint and engine alike, and `runOne`/`checkOne` take one target so a
one-target caller need not prove element zero exists.

Know which gate actually blocks: a pipeline document is always built
through the generation path, and `StoreDocument.fromSchema` refuses an
undeclared annotation key outright, failing `UndeclaredAnnotationKeyError`
before a document exists to lint — so the unknown-keyword check cannot
fire through the pipeline at all, and the **engine** gate is what stops
a bad document on a schema-derived target. The lint's warning checks
earn their keep on documents the pipeline did not build (a hand-assembled
document, or one read back off disk) and on depth, which a schema can
genuinely exceed.

`run` is two-phase and writes nothing unless every target passes. Phase
1 touches no filesystem: it generates each target's document, runs the
gate (fail-fast on `SchemaGateError`), and, only for a target the
drift guard covers, classifies it against its on-disk predecessor.
Phase 2 writes the held documents, in target order, only once every
target has cleared phase 1. `check` stays total over the targets and
never fails on findings, carrying `blocked` and `refused` per
target instead, along with the `generated` and `existing` text of each
document.

`drift` (a `DriftEnforcement`) is the second policy, and it reads each target's
`changes` rules through `DriftPolicy.decide`, the function the tool's drift
table answers from, so the library and the tool enforce one policy. The
default, `"enforce"`, refuses any target whose rules do not let its
change write: `SchemaChangeRefusedError` carries one `RefusedSchemaChange`
per refused target, with its `change`, its `action` (`bump` or `refuse`)
and, on a bump, the `nextVersion`, collected across every target before
the error is raised. The option, the error and its entries are named for drift and refusal, not
for contract changes (they were `contractChanges`, `ContractChangePolicy`,
`contractBlocked`, `SchemaContractChangeError` and `ContractChangeTarget`):
under rules that refuse an annotation edit, an annotation change is refused
through the same guard and error.
Under the default semantic rules a contract change on an unversioned or
prerelease target is refused, since it has no label to bump; such a target
gets `changes: "open"` to be rewritten in place. Rules that write
everything skip the predecessor read. `"report"` is the escape hatch —
classify and report only — and it is also the sanctioned repair path for a
corrupted file. The policy is only coherent when the version
participates in `path` (`schemas/<version>/<name>-<version>.json`); a
versioned target whose path does not embed the label compares the same
file forever regardless of what `version` says.

## Testing and build

Tests live in `__test__/` (`@effect/vitest`, `assert.*` — never
`expect`); `SchemaFile`'s real-IO tests are under `integration/`, using
`@effect/platform-node` as a devDependency for the differential
integration test.[^package-json] The version-label grammar is pinned by
property tests (`it.prop` over generated one-to-three-component labels):
every label parses and round-trips verbatim, and `Order` is invariant
under zero-padding to three components.

Every suite that needs a filesystem runs over `@effected/memfs`'s
`MemoryFileSystem.layerWith` under `Path.layer`, never a
`FileSystem.layerNoop` stub: `SchemaFile`'s unit tests seed the file at its
real path and read the written text back from `MemoryFileSystem.Volume`,
inject typed read/write failures as `faults` handlers, and prove "never
written" by faulting the write members with `MemoryFileSystem.die`. The
contract-gate suite depends on the same thing: classifying a real
predecessor needs **pre-existing content** on disk, which a
deny-by-default stub would have to fabricate.[^pipeline-tests] That layer
re-seeds a fresh volume on every build ([memfs's isolation
rule](memfs.md)), so the suite resolves `MemoryFileSystem.Volume`
*inside* the program the layer is provided to, never through a second
`Effect.provide` of the same layer value: the second provide observes a
fresh volume holding only the seed, and a "nothing was written"
read-back passes vacuously. The corrupted-file repair case is the one
assertion a fresh volume cannot satisfy, which is how the hazard was
caught.

Two facts about core that the suite leans on rather than re-probes:
core's generator is total over `Schema.declare` (a bare declaration
emits `{ "type": "null" }` rather than throwing), so
`SchemaConversionError`'s only fireable path in tests is the package's
own rewrite depth cap; and `Schema.Annotations.Annotations` carries an
index signature (`readonly [x: string]: unknown`), so
`Schema.String.annotate({ "x-taplo": {…} })` type-checks with no module
augmentation. The lowering's per-attachment-site behaviour is not a
recorded probe but a permanent test.[^annotation-tests]

The bundler's default config carries the narrow
`{ messageId: "ae-forgotten-export", pattern: "_base" }` suppression for
the heritage symbols. `SchemaTarget` is an interface with an overloaded
`make` beside it, so a target is a plain object.

`__test__/surface.test.ts` pins every module's members and compares each
namespace with its subpath. `__test__/integration/built-package.int.test.ts`
reads the package's own build and compiles the consumer fixture in
`__test__/fixtures/consumer/` against it, once through the root and once
through the subpaths.

[`@effected/plugin`](plugin.md) re-exports part of this surface under flat
names of its own, which a `schemastore.config.ts` imports. Those names are
fixed: a rename here changes that package's alias, never its export.

[^package-json]: `packages/schemastore/package.json` —
    `@effected/files`, `@effected/semver` and `@effected/telemetry` as the
    regular dependencies, `effect` as the peer; `@effect/platform-node` as a devDependency.
[^entrypoint]: `packages/schemastore/src/index.ts` — the entrypoint's
    `export * as X` line per module; nothing below it re-exports.
[^keyword-families]: `packages/schemastore/src/KeywordFamilies.ts` — the
    two groups, `isDeclared`, and the `x-ai-` namespace doc block.
[^annotation-tests]: `packages/schemastore/__test__/annotation-carrying.test.ts`
    — asserts on raw `JsonSchema.toDocumentDraft07` output per attachment
    site, with no package code in the assertion path.
[^pipeline-tests]: `packages/schemastore/__test__/schema-pipeline.test.ts`
    — the contract-gate suite over `MemoryFileSystem.layerWith`,
    and the header comment on resolving `Volume` inside the provided program.
[^limits]: `packages/schemastore/src/internal/limits.ts:11` —
    `MAX_NESTING_DEPTH = 256`.
[^hosted-schema]: `packages/schemastore/src/HostedSchema.ts` — the class,
    its three named constructors, the private `resolve` walk and the
    getters.
[^store-document]: `packages/schemastore/src/StoreDocument.ts` — the
    `onExcessProperty: "error"` spread ahead of `options.jsonSchema` in
    `fromSchemaResult`.
[^struct-with-additional]: `packages/schemastore/__test__/struct-with-additional.test.ts`
    pins both readings, and the document each generator writes.
