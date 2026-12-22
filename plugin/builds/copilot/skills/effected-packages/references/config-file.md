# @effected/config-file

Composable config-file loading: a pluggable codec × resolver × strategy pipeline, plus encryption/migration decorators and a `ConfigProvider` bridge. Boundary tier: all IO through core `FileSystem`/`Path`, zero external runtime deps (one kit dependency, `@effected/files`, for atomic writes) — format engines arrive only through the `@effected/jsonc`/`yaml`/`toml` peers, which are OPTIONAL: install only the one whose codec you import.

## Import

```ts
import { ConfigFile, ConfigMerge, ConfigResolver, JsonCodec, MergeStrategy } from "@effected/config-file";
// The other three codecs each have a subpath; import ONLY the one you use, and install its engine:
import { JsoncCodec } from "@effected/config-file/jsonc"; // needs @effected/jsonc
import { YamlCodec } from "@effected/config-file/yaml"; // needs @effected/yaml
import { TomlCodec } from "@effected/config-file/toml"; // needs @effected/toml
```

**Platform**: `ConfigFile.layer` does real IO — provide `FileSystem` and `Path` once at the edge, `@effect/platform-node` or `@effect/platform-bun` (wired in the example below). The codecs, resolvers and strategies are plain values.

Root entrypoint plus one subpath per engine-backed codec; the root never reaches a subpath, so a JSON-only program installs and loads no engine. Importing `JsoncCodec`/`YamlCodec`/`TomlCodec` from the root is a compile error — use the subpath. **Never collect the codecs into a namespace object** (`const Codecs = { JsonCodec, YamlCodec }`-style): referencing such an object reaches every codec and drags every parsing engine into the bundle — tree-shaking dies silently. Import the specific named codec.

## Core API

- **Pipeline seams** — `ConfigCodec<E = ConfigCodecError>` (type-only interface, `{ name, parse(raw), stringify(value) }`, bytes ⇄ document, generic in its error so decorators widen rather than flatten; `ConfigCodec.ErrorOf<typeof codec>`, a type-only namespace merged onto the interface, reads a codec value's error union back as a type — `never` for a non-codec); `ConfigResolver<R>` with statics `explicitPath(target)` (the one bare-string signature), `staticDir({ dir, filename })`, `upwardWalk({ filename | filenames, cwd?, stopAt? | ceiling? | stopAtMarker, subpaths?, name? })` (`filenames` probes every name at one ancestor before ascending, so a child's second candidate beats a parent's first; `stopAt` is a LEXICAL ceiling and never matches a symlink-resolved spelling of the start, `ceiling: string` is a PHYSICAL one via `Walker.ascendWithin` — the one to pass `Git.repoRoot`'s answer to; a relative `ceiling` is a defect; `stopAtMarker: [".git"]` stops at the nearest directory holding one of the named entries, without running git; the three are mutually exclusive at the type level; **any of them that matches nothing leaves the walk running to the filesystem root**, where a config file planted in a shared parent such as `/tmp` is found: with `stopAtMarker`, `requireMarker: true` finds nothing instead, the start directory included, and `acceptMarker: (dir, marker) => Effect<boolean, never, FileSystem | Path>` refuses a marker that may be planted too — see `ascendToMarker` in the walker reference for an ownership predicate), `workspaceRoot({ filename, cwd?, subpaths? })`, `gitRoot({ filename, cwd?, subpaths? })`, `systemEtc({ app, filename, dir? })`, `localOverlay(resolver, { infix? } | { localPath })` (below) — each `resolve` has error channel `never`, absorbing fs failures into `Option.none()`; `MergeStrategy.firstMatch()` / `MergeStrategy.layeredMerge()` / `MergeStrategy.overlay({ newKeys? })`, each `<A>()` generic over the decoded type. A `MergeStrategy` value may set `decode: "each" | "merged"` (absent means `"each"`): `"each"` decodes every source alone before `resolve` sees it, so every file must satisfy the schema on its own; `"merged"` deep-merges the raw documents and decodes once, handing `resolve` the one merged value at every index.
- **`MergeStrategy.overlay({ newKeys? })` (`OverlayOptions`) + `ConfigResolver.localOverlay(resolver, options?)` (`LocalOverlayOptions`)** — the committed-config-plus-git-ignored-local-override shape (`app.toml` + `app.local.toml`). `overlay` deep-merges every source's RAW document, higher priority winning (tables key by key; arrays and every other value atomic; a higher file's key wins even when its value is `null`), and decodes once, so the local file may hold one key of a table the committed file declares — which `layeredMerge` rejects, since it decodes each file alone. `localOverlay` resolves the `*.local.*` sibling of whatever `resolver` found (`/repo/app.toml` → `/repo/app.local.toml`, `.apprc` → `.apprc.local`; `infix` defaults to `"local"`; or pass `{ localPath }` instead, your own function from the found path to the local path, for a naming the infix cannot spell — `` (found) => `${found}.local.toml` `` overlays `/repo/x.cfg` with `/repo/x.cfg.local.toml`; the two options are exclusive by type, a relative result is taken against the found file's directory, a result naming the found file itself finds nothing, and a throw from the function is a defect), never searching for it on its own, so a stray local file in a parent directory never overlays the wrong project; it runs `resolver` once more and reports its name as `local(<name>)`. Put it AHEAD of the resolver it wraps. A decode failure names the file a bad value came from: `ConfigValidationError.path` is the first issue's file and `ConfigValidationError.origins` lists one `ConfigIssueOrigin { path, file, missing }` per issue (`missing: true` for a key no file supplied, attributed to the highest-priority file); `origins` is absent wherever one file was decoded alone and on a failure from your own `validate`. `saveTarget` defaults to `"source"` under `overlay`, and `save`/`update` then split the value back by file: each key goes to the file it came from, a brand-new key to a file holding its parent table — the highest-priority one under `newKeys: "highest"` (the default), the lowest-priority one under `newKeys: "lowest"`, so a `*.local.*` overlay only ever receives keys it already overrides; **pass `newKeys: "lowest"` for the committed-file-plus-local-overlay recipe** — a removed key is removed from every file, `__proto__`/`constructor`/`prototype` are split like any key (the merge keeps them), and a file whose keys did not change is not rewritten. To learn where each key lives that `save` reads every file the chain finds, so **`ConfigSaveError` includes `ConfigFileReadError`** (a codec parse failure there arrives as the codec's own error) — an exhaustive match over the save errors must handle it. **Provenance:** under `overlay` every `ConfigSource` also carries **`document`** (`unknown`), the file's own parsed document before any merge or decode, beside the merged `value` (absent wherever each file decodes alone, since `value` is then the file's own); treat it as read-only.

```ts
import { ConfigFile, ConfigResolver, MergeStrategy } from "@effected/config-file";
import { TomlCodec } from "@effected/config-file/toml";
import { Schema } from "effect";

const AppShape = Schema.Struct({ port: Schema.Number, checkouts: Schema.Record(Schema.String, Schema.Struct({ url: Schema.String, access: Schema.String })) });
class AppConfig extends ConfigFile.Service<AppConfig, typeof AppShape.Type>()("app/AppConfig") {}

const project = ConfigResolver.upwardWalk({ filename: "app.toml" });
const AppConfigLive = ConfigFile.layer(AppConfig, {
 schema: AppShape,
 codec: TomlCodec,
 resolvers: [ConfigResolver.localOverlay(project), project],
 strategy: MergeStrategy.overlay<typeof AppShape.Type>({ newKeys: "lowest" }),
});
```

- **`ConfigMerge.originOf(documents, path)`** → `Option<number>` — which file's value took effect at `path` (`ReadonlyArray<string | number>`) in the overlay merge, as an index into `documents`. Pass every source's `document` **highest priority first**, the order `discover`, `ConfigFile.readAll` and a resolver chain report sources in — the reverse of `deep`'s `(base, override)` order. It is the function that fills `ConfigValidationError.origins`, so it replays the merge rather than looking a key up in each file: a key a higher file's scalar or array shadows (at any level, the root included) is `none`; a path below an atomic value names the file whose value won (`["tags", 0]` names the file whose `tags` array won); an own `__proto__`/`constructor`/`prototype` key is traced like any other, since the merge keeps it. Keys are read as own properties only, so untrusted input never resolves to an inherited member; a symbol in `path` is `none`. For every key at once, use `contributionOf`.
- **`ConfigFile.readAll(paths, { schema, codec, strategy, parseOptions? })`** (`ConfigReadAllOptions`) → `Effect<ConfigReadAllResult<A>, ConfigLoadError<CE>, FileSystem | Path>` — the one-shot read of an ordered list of KNOWN paths, highest priority first, combined under a strategy with no service, layer or tag (a committed `app.toml` and its git-ignored `app.local.toml`). It runs the service's own pipeline over `explicitPath` resolvers, so under `overlay` the documents merge before one decode, a decode failure names its file (`origins`), and each source carries its `document`. Answers `{ value, sources }` (`sources` non-empty, every `resolver` `"explicit"`). A missing path is skipped; an existing one that cannot be read fails `ConfigFileReadError`; none existing (or empty `paths`) fails `ConfigFileNotFoundError` with the paths as `candidates`. The codec is explicit, never inferred from an extension; no events, no `validate` hook. Needs `Path` beside `FileSystem`.

```ts
import { ConfigFile, ConfigMerge, MergeStrategy } from "@effected/config-file";
import { TomlCodec } from "@effected/config-file/toml";
import { Effect, Option, Schema } from "effect";

const App = Schema.Struct({ checkouts: Schema.Record(Schema.String, Schema.Struct({ repo: Schema.String, access: Schema.optionalKey(Schema.String) })) });

const program = Effect.gen(function* () {
 const { value, sources } = yield* ConfigFile.readAll(["./app.local.toml", "./app.toml"], {
  schema: App,
  codec: TomlCodec,
  strategy: MergeStrategy.overlay<typeof App.Type>(),
 });
 const documents = sources.map((source) => source.document);
 // The file each checkout's `repo` came from.
 return Object.keys(value.checkouts).map((name) =>
  Option.map(ConfigMerge.originOf(documents, ["checkouts", name, "repo"]), (i) => sources[i]?.path),
 );
});
```

- **`ConfigMerge.contributionOf(documents, index, decoded, { sourcePath? }?)`** → `Record<string, unknown>` — the part of the merged, decoded value that the file at `index` supplied, for a caller that layers the files itself after one merged decode. It takes the same `documents` as `originOf` and returns decoded values as fresh plain objects, not a value of the schema's type. Tables are read key by key, an array, date or nested class instance is kept whole when the file's won, and a key no file wrote (a decode default) is left out. When the decode **moves or computes** keys, pass `sourcePath`: it gets a path in the decoded value and returns the raw path it came from, or `undefined` for none. Without it, a report such as "these keys were ignored" is in no document, so it is dropped:

```ts
import { ConfigMerge } from "@effected/config-file";

declare const documents: ReadonlyArray<unknown>; // sources.map((source) => source.document)
declare const decoded: { readonly lint: object; readonly ignored: Readonly<Record<string, true>> };

// `ignored.<key>` in the decoded value speaks about `lint.<key>` in a file.
export const local = ConfigMerge.contributionOf(documents, 0, decoded, {
  sourcePath: (path) => (path[0] !== "ignored" ? path : path.length === 1 ? undefined : ["lint", ...path.slice(1)]),
});
```

- **`ConfigMerge.deep(base, override)`** — the pure, synchronous merge `layeredMerge` folds with, for merging two plain values outside the pipeline (a profile's config under a user's). `override` wins every conflict; arrays, `Date`/`Map`/`Set`/`RegExp` and nested class instances are atomic; an own `undefined` on `override` wins (omit the key to inherit); plain objects merge whether their prototype is `Object.prototype` or `null`, and at the top level two instances of one class merge too, the result taking `override`'s prototype; own `__proto__`/`constructor`/`prototype` keys are KEPT as inert own data properties (every key is written with `defineProperty`, so neither input reaches `Object.prototype` or replaces the result's prototype) — test for one with `Object.hasOwn`, never `in` or truthiness, and never copy the result with `Object.assign` or `target[key] = value`, which re-arms the `__proto__` setter on your own target; nothing is cloned; each object pair merges once, so shared subobjects stay shared and a cycle comes back as the same cycle; merging stops at depth 1024, so deep input cannot overflow the stack. Never re-implement it downstream — a copy drifts from the loader's semantics.
- **`ConfigFile.Service<Self, A, CE = ConfigCodecError>()(id)`** — a per-schema `Context.Service` class factory you extend for identity; the optional `CE` is the codec's error channel, named only for a decorated codec (below) and spelled `ConfigCodec.ErrorOf<typeof codec>` so it cannot drift from the codec; `ConfigFile.layer(TagClass, { schema, codec, resolvers, strategy, validate?, defaultPath?, events?, parseOptions? })` wires it (`schema` is a `Schema.Codec<A, I>`, not a plain `Schema.Schema<A>` — the encoded form `I` matters on the write path). The tag passed to `ConfigFile.layer` / `ConfigFile.testLayer` is checked against `ConfigFileShape<A, CE>`, and the codec error is part of the checked shape — a key declared without `CE` rejects a decorated codec. An incompatible shape, or one that adds members (reported as "not assignable to parameter of type 'never'", because the layer could not supply them), is a compile error — a `ConfigFile.Service` class always qualifies. The check cannot see through method-syntax parameter bivariance: a member redeclared as a method with a wider parameter still compiles. **`parseOptions`** threads `SchemaAST.ParseOptions` into every decode — the field that matters is `onExcessProperty`, which core defaults to `"ignore"`, so unknown keys are dropped silently and a loader can report neither a typo'd section nor a field the schema deliberately removed (a user keeps a stale credential and is told nothing). `validate` cannot substitute: it runs on the DECODED value, after the excess keys are gone. Keys covered by a `Schema.StructWithRest` rest are not excess, so a deliberate pass-through section survives `"error"`. Pair with `errors: "all"`. Available on `ConfigReadOptions` too. Service surface: `load`, `loadFrom(path)`, `loadOrDefault(default)`, `discover` (every source found, in priority order — a corrupt source ABORTS with a typed error rather than being silently skipped), `save` (resolves `defaultPath`, `mkdir -p`s its parent; under `saveTarget: "source"` it writes the first file the resolver chain finds instead, falling back to `defaultPath`), `write(value, path, options?)` (no directory creation — the path is already vouched for), `encode(value, options?)` (the serialized text WITHOUT writing — byte-for-byte what `write` would put on disk, no event; the `--dry-run` primitive; errors `ConfigEncodeError<CE> = CE | ConfigValidationError`, path-less), both taking `ConfigEncodeOptions { header?: string }` — text prepended VERBATIM ahead of the document with exactly one newline (an existing trailing `"\n"` is not doubled); the caller owns its validity in the target format (`#` for TOML/YAML, `//` for JSONC, nothing for JSON), the motivating case being a `#:schema` directive atop a TOML file, `update(fn, default?)` (semaphore-serialized read-modify-write; under `saveTarget: "source"` it writes back to the highest-priority file its load read), `validate`. **`saveTarget: "default" | "source"`** on `ConfigFile.layer` (and `testLayer`) picks where `save`/`update` write. Unset it follows the strategy: `firstMatch` and `overlay` (and any strategy with `decode: "merged"`) default to `"source"` (write the file that is in effect; under `overlay`, each key to its own file), `layeredMerge` and other custom strategies to `"default"` (write `defaultPath`). Pin `"default"` for program-owned state, since `"source"` can write a walked-up project file.
- **`links: "follow" | "replace"`** on `ConfigFileOptions` (default `"follow"`) is forwarded to `AtomicFile.write` by `write`, `save` and `update`: `"replace"` swaps a symlinked config for a regular file and never touches the file it pointed to.
- **The four codecs** — `JsonCodec` (zero-dep, the only one touching no parsing engine), `JsoncCodec` (comments do NOT survive a decode/encode round-trip — its `stringify` calls `JSON.stringify` directly), `YamlCodec` (inherits `@effected/yaml`'s alias-bomb and depth-cap hardening as typed failures), `TomlCodec` (can genuinely fail to stringify — TOML has no null, no out-of-int64 `bigint`, no circular reference, and no lone UTF-16 surrogate: a string or key holding one fails with a `cause` whose diagnostic code is `LoneSurrogate`). Free-standing consts, one module each; `JsonCodec` from the root, the other three from `./jsonc`, `./yaml`, `./toml` — `ConfigCodecError` carries `{ codec, operation: "parse" | "stringify", cause }`. **A parse failure's position is `error.diagnostic`**: an `Option<SourceDiagnostic>` (`@effected/source`) read by shape from the TOML and YAML errors' `diagnostics[0]` or the JSONC error's `errors[0]` (whose `message` is its `code`); `none` for `JsonCodec` and for any stringify. Its `offset`/`length` are a `SourceRange` over the text the codec parsed (the decrypted plaintext under `EncryptedCodec`, never the envelope), so an LSP range is `LineIndex.make(text).spanOf(diagnostic)` — never hand-roll a `rangeOf` from `cause.diagnostics`. The `message` names it: `toml parse failed: ExpectedValue at 2:5` (1-based), or the bare `json parse failed` when there is no position. It never quotes the diagnostic's own text, which can carry the input; read that from `diagnostic.message`.
- **Decorators** — `EncryptedCodec(inner, keySource)` (AES-GCM; `keySource` is `EncryptedCodecKey.fromCryptoKey(effect)` or `.fromPassphrase(passphrase, salt)`, PBKDF2-derived and cached per codec instance) and `ConfigMigration.make({ codec, migrations, versionAccess? })` (`migrations: ConfigFileMigration[]`, each `{ version, name, up(raw) }`; `versionAccess` defaults to a top-level `version` field) — both wrap any `ConfigCodec` and return one, widening the error channel (`ConfigEncryptionError` / `ConfigMigrationError`) rather than flattening it. `ConfigMigration.make` keeps the inner codec's own error type, so migrating an encrypted codec yields `ConfigCodec<ConfigCodecError | ConfigEncryptionError | ConfigMigrationError>`. A decorated codec goes straight into `ConfigFile.layer`, `testLayer` and `read`: every options type is generic over the codec error `CE` (inferred from `codec`), and every per-method union widens with it (`ConfigLoadError<CE>`, `ConfigReadError<CE>`, …). The envelope's base64 is core's `effect/encoding/Base64`: whitespace around it (a BOM included) is tolerated, whitespace inside it or missing padding fails with phase `encoding`, and that failure's `cause` never carries the envelope text, so a plaintext file handed to an encrypted codec does not leak into the error or its event. Past decryption, the inner codec's `ConfigCodecError` or `ConfigMigrationError` arrives with its `cause` replaced by `{ _tag: "RedactedCause", kind, diagnostics }` (each diagnostic only `code`, `offset`, `length`, `line`, `character`), because the inner codec saw decrypted plaintext and its failures quote it; `diagnostic`, the message and every other field are unchanged. A custom codec's own error type passes through as it is.
- **`ConfigEvents`** — the opt-in, zero-cost-when-absent observability hook: a `Context.Service` wrapping an unbounded `PubSub.PubSub<ConfigEvent>`. Pass the class itself as `ConfigFileOptions.events`; when omitted, `emit` is `Effect.void` and never even looks the service up. `ConfigEvent` is `{ timestamp, event: ConfigEventPayload }`; `ConfigEventPayload` is a twelve-case tagged union covering the full lifecycle (`Discovered`, `NotFound`, `Parsed`, `ParseFailed`, `Validated`, `ValidationFailed`, `Resolved`, `Loaded`, `StringifyFailed`, `Written`, `Saved`, `Updated`) — failure variants carry the structured typed error in `error`, never a stringified `reason`.
- **`ConfigProvider` bridge** — `asConfigProvider(service)` / `layerConfigProvider(tag, { asPrimary? })` (both generic over `CE`, error channel `ConfigLoadError<CE>`) expose a loaded document to core `Config.*` reads. `asPrimary` defaults to `false` (env overrides the file); a missing file is a real `ConfigLoadError`, never a silently-empty provider.

## Usage

```ts
import { ConfigFile, ConfigResolver, JsonCodec, MergeStrategy } from "@effected/config-file";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { Effect, Layer, Schema } from "effect";

class AppShape extends Schema.Class<AppShape>("AppShape")({ port: Schema.Number }) {}
class AppConfig extends ConfigFile.Service<AppConfig, AppShape>()("app/Config") {}

const AppConfigLive = ConfigFile.layer(AppConfig, {
 schema: AppShape,
 codec: JsonCodec,
 resolvers: [ConfigResolver.upwardWalk({ filename: ".apprc" }), ConfigResolver.systemEtc({ app: "app", filename: ".apprc" })],
 strategy: MergeStrategy.firstMatch(),
});

const program = Effect.gen(function* () {
 const cfg = yield* AppConfig;
 return (yield* cfg.load).port;
}).pipe(Effect.provide(AppConfigLive), Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)));
```

Wrapping a base codec with encryption or migrations — both are decorators over `ConfigCodec`, so they compose into the same `ConfigFile.layer` call as any other codec, with the service key naming the widened error:

```ts
import type { ConfigCodec } from "@effected/config-file";
import { ConfigFile, ConfigMigration, ConfigResolver, EncryptedCodec, EncryptedCodecKey, JsonCodec, MergeStrategy } from "@effected/config-file";
import { Effect } from "effect";

// Encrypt at rest; the passphrase-derived key is cached per codec instance.
// The salt MUST be cryptographically random, generated once and persisted
// alongside the ciphertext — a constant salt weakens the derived key and
// invites reuse across installations.
const salt = crypto.getRandomValues(new Uint8Array(16));
const SecretsCodec = EncryptedCodec(JsonCodec, EncryptedCodecKey.fromPassphrase(process.env.SECRETS_KEY ?? "", salt));

// Migrate a versioned document up before it reaches the schema decode.
const MigratedCodec = ConfigMigration.make({
 codec: JsonCodec,
 migrations: [
  { version: 1, name: "add-registry", up: (raw) => Effect.succeed({ ...(raw as object), registry: "https://registry.npmjs.org" }) },
  { version: 2, name: "rename-token", up: (raw) => Effect.succeed({ ...(raw as object), token: (raw as { authToken?: string }).authToken }) },
 ],
});

// The key names the codec's widened error, read back from the codec so it cannot drift;
// without it, the layer call is a compile error.
class Secrets extends ConfigFile.Service<Secrets, AppShape, ConfigCodec.ErrorOf<typeof SecretsCodec>>()("app/Secrets") {}
const SecretsLive = ConfigFile.layer(Secrets, {
 schema: AppShape,
 codec: SecretsCodec,
 resolvers: [ConfigResolver.explicitPath("./secrets.enc")],
 strategy: MergeStrategy.firstMatch(),
});
```

Subscribing to the load lifecycle with `ConfigEvents` — pass the class as `events`, provide its layer alongside the config layer, then subscribe to the `PubSub`:

```ts
import { ConfigEvents, ConfigFile, JsonCodec } from "@effected/config-file";
import { Effect, Layer, PubSub } from "effect";

const AppConfigLive = ConfigFile.layer(AppConfig, {
 schema: AppShape,
 codec: JsonCodec,
 resolvers: [ConfigResolver.upwardWalk({ filename: ".apprc" })],
 strategy: MergeStrategy.firstMatch(),
 events: ConfigEvents,
});
const AppLayer = Layer.mergeAll(ConfigEvents.layer, AppConfigLive);

const watch = Effect.gen(function* () {
 const events = yield* ConfigEvents;
 const subscription = yield* PubSub.subscribe(events.events);
 const cfg = yield* AppConfig;
 yield* Effect.forkChild(cfg.load);
 const event = yield* PubSub.take(subscription);
 return event.event._tag; // e.g. "Discovered", then "Parsed", then "Loaded"
}).pipe(Effect.scoped);
```

## Testing machinery

**`ConfigFile.testLayer(TagClass, { schema, codec, files })`** is exported and consumer-facing: it seeds the given files into a temp filesystem and runs the REAL implementation (not a mock). It has no `defaultPath`, so `save`/`update` honestly fail `ConfigDefaultPathMissingError` under it — unless the write target is `"source"` (the default under `firstMatch`), under which they write the seeded file they read.

## Gotchas

- **Report validation issues with core's formatter, never by parsing `message`.** `ConfigValidationError.issue` is typed `unknown` (your own `validate` may put anything there), but every decode or encode failure stores a `SchemaIssue.Issue`. Narrow it with `SchemaIssue.isIssue` and run core's Standard Schema formatter, `SchemaIssue.makeFormatterStandardSchemaV1()(issue).issues`, which answers `ReadonlyArray<{ message, path? }>` with `path` the document path (`--branch: not a valid branch name`). Under `MergeStrategy.overlay`, `origins` lines up with those entries for plain field failures; a struct-level check wrapping a composite issue can break that alignment, so join on `path` when it matters.

```ts
import type { ConfigValidationError } from "@effected/config-file";
import { SchemaIssue } from "effect";

const report = (error: ConfigValidationError) =>
  SchemaIssue.isIssue(error.issue)
    ? SchemaIssue.makeFormatterStandardSchemaV1()(error.issue).issues.map(
        (issue) => `${(issue.path ?? []).map(String).join(".")}: ${issue.message}`,
      )
    : [String(error.issue)];
```

- `ConfigFile.layer(...)` returns the layer from a function call — bind the result to a `const` before providing; two calls mint two independent service instances with separate state.
- `save` without a `defaultPath` is a typed runtime error (`ConfigDefaultPathMissingError`), not a compile error.
- Under `layeredMerge` (default `saveTarget: "default"`), `update` writes the merged value to `defaultPath`, flattening every layer's keys into that one file; under `firstMatch` the default is `"source"`, which writes back to the file the load read. Never hand-roll a discover-then-write helper.
- `JsoncCodec.stringify` is byte-identical to `JsonCodec.stringify` — there is no comment-preserving write path.
- `ConfigEvents.layer` is a memoized-by-reference layer too — bind it to a `const` and provide that same reference wherever `events: ConfigEvents` is wired, or the subscriber ends up watching a different `PubSub` than the one `emit` publishes to.
- A `ConfigFile.Service` key declared without its third type argument rejects a decorated codec at compile time — its methods would fail with an error their type never names. Declare the key with the decorator's widened error as `ConfigCodec.ErrorOf<typeof codec>` — spelling the union by hand (`ConfigCodecError | ConfigEncryptionError`) compiles today and drifts the moment the codec gains a decorator.
- `ConfigEvent`'s `ParseFailed`/`StringifyFailed` carry whatever the codec failed with (`error: unknown`) — under a decorator that is `ConfigEncryptionError` or `ConfigMigrationError`, not always `ConfigCodecError`. Narrow by `_tag`.
- `EncryptedCodecKey.fromPassphrase`/`.fromCryptoKey` cache only the derivation's **success** per codec instance; a failed or interrupted derivation is retried on the next encrypt/decrypt call, not cached. Callers already waiting on an in-flight derivation share its outcome, failure included; only the next call after it derives again.
