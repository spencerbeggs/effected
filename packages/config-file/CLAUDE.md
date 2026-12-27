# @effected/config-file

Composable config file loading for Effect: pluggable codecs, resolution
strategies and merge behaviors. The repo's **first boundary-tier port**.

**Boundary tier:** it reads and writes files through `effect`-core platform
abstractions — `FileSystem`/`Path` arrive from the consumer's platform layer —
and depends on `effect` and `@effected/*` alone: **zero external runtime
dependencies**. `@effected/*` peers do not change that (tier does not propagate,
R3), but an *external* format parser or crypto library would make it
**integrated** — hence the codecs wrap `@effected/{jsonc,yaml,toml}` and
`internal/crypto.ts` is hand-rolled over **WebCrypto**: `globalThis.crypto.subtle`
for PBKDF2 derivation and AES-GCM, `globalThis.crypto.getRandomValues` for the
AES-GCM nonces (IVs) only — the PBKDF2 salt is always the caller's. Base64 is
NOT hand-rolled: it is core's `effect/encoding/Base64`. **There is no
`node:crypto` import, and adding one is a regression** — the platform global
keeps the module runtime-agnostic as well as dependency-free.

**Design doc:** `@./okf/modules/config-file.md` — load
when changing the pipeline seams, the error set, or the codec boundaries.

## Public surface

Four entrypoints re-export; no other module does. `src/jsonc.ts`, `src/yaml.ts`
and `src/toml.ts` are the `./jsonc`, `./yaml` and `./toml` subpaths, each
re-exporting one codec (`JsoncCodec`, `YamlCodec`, `TomlCodec`).
`src/index.ts` is the root. Its full export list:

- `src/ConfigCodec.ts` — `ConfigCodec` (**the interface, type-only**, with the
  merged `ConfigCodec.ErrorOf<C>` namespace helper that reads a codec value's
  error union back for a `ConfigFile.Service` key), `ConfigCodecError`
- `src/JsonCodec.ts` — `JsonCodec` (the other three codecs are on their
  subpaths only, never the root)
- `src/ConfigResolver.ts` — `ConfigResolver` (+ `explicitPath`, `staticDir`,
  `upwardWalk`, `workspaceRoot`, `gitRoot`, `systemEtc`, `localOverlay`), `ConfigMatch`,
  `UpwardWalkOptions`, `LocalOverlayOptions` (`infix` or `localPath`, exclusive)
- `src/MergeStrategy.ts` — `MergeStrategy` (`firstMatch`, `layeredMerge`, `overlay`),
  `ConfigSource`, `NonEmptySources`
- `src/ConfigMerge.ts` — `ConfigMerge` (`deep`, `originOf`, `contributionOf`) and
  `ConfigContributionOptions`, the pure, synchronous merge `layeredMerge` folds with and the overlay
  provenance over it; its own module, reaching no codec
- `src/ConfigFile.ts` — `ConfigFile` (`Service`, `layer`, `testLayer`, `read`, `readAll`),
  `ConfigFileShape` (whose members include `encode` and `write`),
  `ConfigFileOptions`, `ConfigFileTestOptions`, `ConfigReadOptions`,
  `ConfigReadAllOptions`, `ConfigReadAllResult`,
  `ConfigEncodeOptions`, the `ConfigEncodeError` union, and five
  errors: `ConfigFileNotFoundError`, `ConfigFileReadError`,
  `ConfigFileWriteError`, `ConfigDefaultPathMissingError`,
  `ConfigValidationError` (with `ConfigIssueOrigin` for its `origins`)
- `src/ConfigEvent.ts` — `ConfigEvent`, `ConfigEventPayload`, `ConfigEvents`,
  `ConfigEventsShape`, `ConfigSourceRef`
- `src/ConfigMigration.ts` — `ConfigMigration`, `ConfigMigrationError`,
  `VersionAccess`, `ConfigFileMigration`, `ConfigMigrationOptions`
- `src/EncryptedCodec.ts` — `EncryptedCodec`, `EncryptedCodecKey`,
  `ConfigEncryptionError`
- `src/ConfigProvider.ts` — `asConfigProvider`, `layerConfigProvider`,
  `LayerConfigProviderOptions`

`ConfigFile`, `ConfigMigration` and `ConfigResolver` are static classes with a
private constructor, not `as const` namespace objects — an `as const` object's
member types are inferred in the built `.d.ts` and lose their TSDoc entirely,
while a class's `static readonly` declarations keep it (the `@effected/commands`
precedent, `11a121e0`). `MergeStrategy` and `EncryptedCodecKey` stay `as const`
objects: both share a name with a same-file generic interface/type declared
without a default type parameter (`MergeStrategy<A>`, `type EncryptedCodecKey`),
and merging a class into either is a TS2300/TS2428 compile error — confirmed
against the installed TypeScript, not assumed. `VersionAccess` also stays `as
const`: its one member is a data value, not a function, so there is no member
TSDoc for the class form to preserve.

## Architecture: codec × resolver × strategy

Three orthogonal seams, composed by `ConfigFile.layer`:

- **Codec** — bytes ⇄ document. Error-generic (`ConfigCodec<E>`) so decorators
  *widen* rather than flatten: `EncryptedCodec` and `ConfigMigration.make` each
  wrap a codec and return one, so encryption + migrations + format compose.
  The loader carries the widening: `ConfigFileOptions`, `ConfigFileTestOptions`,
  `ConfigReadOptions` and `ConfigMigrationOptions` are generic over the codec
  error `CE` (inferred, default `ConfigCodecError`), and so are
  `ConfigFileShape` and every per-method union. **Never type an options
  `codec` field as the bare `ConfigCodec` again** — that was the defect that
  kept both decorators out of the loader (TS2322).
  `__test__/DecoratedCodecComposition.test.ts` pins it, including that a
  key declared without `CE` rejects a decorated codec.
- **Resolver** — where the file is. `resolve`'s error channel is `never` **by
  contract**: `absorb` catches every filesystem failure into `Option.none()`, so
  one unreadable tier never aborts the chain. `resolveMatch` is the same lookup
  reporting a `ConfigMatch` — the anchor `dir` and the `subpath`/`filename`
  candidate that matched — and `resolveProbe` extends that with the candidate
  paths actually checked (`ConfigProbe.probed`), which `ConfigFileNotFoundError`
  surfaces as `candidates` so the failure path is as informative as the success
  path. Every built-in **derives `resolve` and `resolveMatch` from it** through
  `fromProbe`, so the three cannot drift. Both are optional on the interface
  forever: a consumer's hand-rolled resolver omits them and `discover` degrades —
  to a bare `{ path }` on `ConfigSource.match`, and to no `candidates`
  contribution on the failure path. `resolveMatch` exists because a resolver
  `name` cannot say which candidate won once one resolver probes several —
  `upwardWalk`'s `filenames` list is exactly that — which is what forced okfit to
  string-match the discovered path's tail to find its project root; `resolveProbe`
  exists because the same `name` under-reports what LOSING looked like (#651).
- **`upwardWalk` probes directory-major**: every `subpaths × filenames` candidate
  at one ancestor before ascending. Separate `upwardWalk` entries cannot express
  it — `discover` exhausts one resolver to the filesystem root before starting
  the next, so a parent's first candidate would beat a child's second.
- **`upwardWalk` takes one of `stopAt` (lexical), `ceiling` (physical) or
  `stopAtMarker` (a named entry, no git spawned)** — the options type makes them
  exclusive. An unmatched bound walks to the root; `requireMarker: true` finds
  nothing instead, and `acceptMarker` (error `never`) refuses a planted marker. `ceiling?: string` goes through
  `Walker.ascendWithin(cwd, Option.some(ceiling))`; use it for a bound git
  answered (`Git.repoRoot` is symlink-resolved, which a lexical `stopAt` never
  matches). It is deliberately `string | undefined`, not an `Option`: omitting it
  walks to the root, as omitting `stopAt` already does. Why →
  `okf/decisions/physical-ceiling-is-a-separate-static.md`.
- **Strategy** — many sources → one value. Cannot fail; the empty case raises
  `ConfigFileNotFoundError` before a strategy is consulted. A strategy's
  optional `decode: "merged"` (only `MergeStrategy.overlay` sets it) moves the
  decode after the merge: the pipeline parses every file, merges the raw
  documents (`internal/overlay.ts`, over the same `deepMerge`), decodes once,
  attributes each issue to its file (`ConfigValidationError.origins`), and
  splits `save`/`update` back by file. Where a NEW key goes is the consumer's
  policy, not the library's: `overlay({ newKeys })` (`"highest"` default, or
  `"lowest"`) picks the first or last file of the run that has the parent
  table, carried to the split as the strategy's optional `newKeys` member.
  Each source carries its own parsed `document` beside the merged `value`.
  Keep provenance and split in that one
  pure module, and keep them following `deepMerge`'s rules exactly: they are
  claims about what the merge did. `ConfigMerge.originOf` is the public face
  of the same `originOf` (`Option` where the diagnostic says `missing`), so
  never give it a second engine; it replays the root run (`canMerge` chain),
  the whole-taken single-holder level and the depth cap, keeps
  prototype-named keys exactly as the merge does, and `splitDocument` reads
  keys with `Object.hasOwn`, never `in`. Design → `okf/modules/config-file.md`
  "Overlay".

**Structured issues are core's formatter, never a package API.**
`ConfigValidationError.issue` stays `Schema.Defect()` (typed `unknown`,
because a caller's `validate` may put anything there); a decode or encode
failure always stores a `SchemaIssue.Issue`. Its TSDoc points callers at
`SchemaIssue.isIssue` plus
`SchemaIssue.makeFormatterStandardSchemaV1()(issue).issues` (`{ message,
path? }[]`), pinned in `__test__/ConfigValidationIssues.test.ts`. The package adds
no formatter or `{ path, message }` field of its own. `origins` pairs index for
index with those entries (and with `makeFormatterDefault`'s lines) for every
issue shape: `internal/overlay.ts`'s `issuePaths` walks the tree exactly as
core's `toDefaultIssues` does, descending into `Filter` so a struct-level
check reporting several paths yields one origin per path. Keep the two walks in
step; the zip test in `ConfigValidationIssues.test.ts` pins it.

**`parseOptions` threads `SchemaAST.ParseOptions` into every decode**, on
`ConfigFileOptions` and `ConfigReadOptions` alike. It exists for
`onExcessProperty`: core defaults to `"ignore"`, so a config loader silently
drops a user's unknown keys and can report neither a typo'd section nor a field
the schema deliberately removed — the migrating user keeps a dead credential and
is told nothing. `validate` cannot cover it (it runs post-decode, after the
excess keys are gone). A `StructWithRest` rest switches excess checking **off for that struct**, not
merely for the keys it covers — measured, since the shape suggests the reverse.
A deliberate pass-through section therefore survives `"error"`, and structs
without a rest stay strict independently. Default absent = core's
behavior, so it is additive.

**`ConfigCodecError.path` is attached by the pipeline, never by a codec** — a
codec is handed a string and never sees a path. Every site in `ConfigFile` that
feeds a codec a path it resolved (`loadFrom`'s parse, `encodeAndWrite`'s
stringify, the one-shot `read`) re-raises through `withCodecPath`, so a
discovery pass over several candidates still names the file that failed. An
error that already carries a path is left alone.

`ConfigFile.read(path, { schema, codec })` is the **one-shot** escape from all
three seams: read + decode + validate one explicit path, no service, no layer,
no tag, only `FileSystem` in `R`, schema per CALL rather than per layer. Keep it
read-only and discovery-free — wanting a resolver chain or a write path means
reaching for `ConfigFile.layer`, not growing this.
`ConfigFile.readAll(paths, { schema, codec, strategy })` is its many-file sibling: the same pipeline
`makeImpl` runs, over one `explicitPath` per path (absent paths skipped, none
found → `ConfigFileNotFoundError`), returning `{ value, sources }`; it needs
`Path` too because it reuses `makeImpl`, and it holds to the same read-only,
explicit-codec rules. **Never add extension-based
codec inference to it**: the codec is an explicit argument precisely so a
JSON-only consumer never references the JSONC/YAML/TOML modules, and a
"convenience" that picked one by file extension would reach all four and
silently undo the tree-shaking rule below.

`ConfigFile.Service<Self, A>()(id)` is a per-schema `Context.Service` factory.
`ConfigFile.layer` is a layer-*returning function*: bind its result to a const
and provide that const, or you mint two independent service instances.
`ConfigFile.testLayer` seeds files into a temp dir and runs the **real**
`makeImpl` over them — not a mock; it has no `defaultPath`, so `save`/`update`
honestly fail with `ConfigDefaultPathMissingError` under it unless
`saveTarget: "source"` points them at the seeded file they read.

`saveTarget` (`"default"` | `"source"`) decides where `save`/`update` write.
Unset, it follows the strategy (user ruling, 1.0): `firstMatch` defaults to
`"source"`, because the file read is the file in effect and writing elsewhere
loses the change; `overlay` defaults to `"source"` too, which for it means each
key back to its own file; `layeredMerge` and any custom strategy default to
`"default"`, because a merged value flattens least harmfully into
`defaultPath`. `firstMatch` is matched by `name` (`"first-match"`), `overlay`
by `decode: "merged"`. `update` under `"source"` writes to the first source of
the load it ran under its own lock (`loadWithSource`); `save` finds its target
with the resolvers' `resolve` alone (`locate`) and reads no file, except under
`overlay`, where it reads every file to split by key — the one reason
`ConfigSaveError` carries `ConfigFileReadError`.

Both take the key as `Context.Key<Self, S> & ([ConfigFileShape<A>] extends [S]
? unknown : never)` with a defaulted `S extends ConfigFileShape<A>` — a pin
against wider shapes, not `Context.Key<Self, ConfigFileShape<A>>`. A class key is
checked structurally and method bivariance makes that covariant, so the plain
form accepted a key over `ConfigFileShape<A> & { extra }` and handed it a value
missing `extra`. `S` is defaulted so explicit four-type-argument calls still
compile; `__test__/ConfigFileKeyTyping.test.ts` pins both directions. The pin
proves mutual assignability, not identity: it cannot see through method-syntax
parameter bivariance, so a member redeclared as a method with a wider
parameter still compiles.

`encode(value, options?)` is the **`--dry-run` primitive**: it returns the exact
string `write` puts on disk — schema-encode, stringify, header — with no write,
no event and path-less errors (`ConfigEncodeError = ConfigCodecError |
ConfigValidationError`). `write(value, path, options?)` and `encode` share one
`encodeTo`, so they cannot drift. `ConfigEncodeOptions.header` is prepended
**verbatim** with exactly one newline; the caller owns its validity in the
target format — JSON has no comment syntax, so a `#` header on `JsonCodec`
yields an unparseable file by construction, and the package does not check.

`ConfigFile.update` is serialized by a `Semaphore` (`Semaphore.makeUnsafe(1)`,
then `withPermits(1)`) because load → transform → save is a read-modify-write.
`Effect.makeSemaphore` does not exist in v4 — `Semaphore` is a top-level module.
The lock guards one service instance in one process; it is not a file lock.

`ConfigEvents` is opt-in and zero-cost when absent: omit the `events` option and
`emit` is `Effect.void`, never even looking the service up. `ConfigProvider.ts`
bridges a loaded document into v4's `ConfigProvider`; a missing file stays a
failure rather than degrading to an empty provider.

## The error ladder

The headline port work: one stringly mega-error became **eight
`Schema.TaggedError` types** with per-method unions narrowed to what can
actually happen (`ConfigLoadError`, `ConfigReadError`, `ConfigWriteError`,
`ConfigSaveError`, `ConfigUpdateError`). Causes and schema issues are carried
**structurally** via `Schema.Defect()` — never stringified.

`ConfigDefaultPathMissingError` was added at port time. The design wanted
`save`-without-`defaultPath` to be a *compile* error; that is **unsound**.
`Context.Key<out Identifier, out Shape>` is covariant in `Shape`, so a full-shape
tag satisfies a narrower "no `save`" parameter type and the compile error never
fires. A typed runtime error with an empty field record — no fabricated `path` —
is the honest answer.

## Security-sensitive internals

Read the comments before touching these; each shape is load-bearing.

- **`internal/deepMerge.ts`** builds the result on the target's prototype via
  `Object.create` and copies keys with `Object.defineProperty`, **never**
  assignment and **never** `Object.assign`. A bare `result[k] = v` uses `[[Set]]`
  semantics and fires `Object.prototype`'s inherited `__proto__` accessor — that
  is prototype pollution, and it was a real regression caught in review.
  `__proto__` / `constructor` / `prototype` are **kept** as own data
  properties like any key (a consumer's `[checkouts.constructor]` table used
  to vanish silently once a second file merged); `defineProperty` is what
  keeps them inert, and the tests assert `Object.prototype` and the result's
  prototype are untouched. Never reintroduce a drop list: a silent drop is
  the one outcome a consumer cannot see.
  At the top level two values merge if both are plain (either prototype,
  `Object.prototype` or `null`) or both are record-like **and share a
  prototype**, so a decoded `Schema.Class` survives a merge as a real
  instance; nested levels merge plain pairs only. The result takes the
  override's prototype. Each `(base, override)` object pair merges once
  (a `WeakMap` memo, registered before recursing), so a cycle comes back as
  the same cycle and the work is one merge per distinct pair; the depth cap
  alone never bounded that — `b.x = b; b.y = b` was ~2^1024 calls. Recursion
  also stops at `MAX_MERGE_DEPTH` (1024), so a deep chain cannot overflow
  the stack. `ConfigMerge.deep` is the public face of the
  same function: `layeredMerge` and `deep` must never get separate engines
  (`__test__/ConfigMerge.test.ts` pins that the fold equals `deep`).
- **`isWorkspaceRoot` decodes with a module-level, never-throwing decoder**
  (`ConfigResolver.ts`: `decodeUnknownOption(fromJsonString(Struct({ workspaces:
  Unknown })))`). A parse throw is a defect, not a failure; `Walker.firstMatch`
  (which `findRoot` calls into) absorbs failures with `Effect.catch`, which does
  **not** catch defects, so a throwing parse would leak a defect through a
  predicate typed `PlatformError.PlatformError`. Do not reintroduce
  `JSON.parse` there. Keep `workspaces` a **required** `Unknown`: an
  `optionalKey` makes every JSON object a root (mutation-checked).
- **`internal/crypto.ts`** uses PBKDF2 at **600,000** iterations (OWASP) and
  imports **nothing** from the package — it defines its own `CryptoFailure` union
  so Biome's error-level `noImportCycles` stays satisfied. `EncryptedCodec` lifts
  it into `ConfigEncryptionError`.
- **The envelope is trimmed before `Base64.decode`.** Core strips only CR and
  LF, so whitespace around a hand-edited envelope would otherwise fail; inside
  the envelope, whitespace and missing padding fail with phase `encoding` by
  design. `__test__/EncryptedCodec.test.ts` pins a frozen envelope fixture
  (btoa and core's encoder emit identical text, so it pins the format, not
  the encoder).
- **Never pass core's `EncodingError` through as the `cause`.** It stores the
  whole input as `input`, so a plaintext config handed to an encrypted codec
  would put every secret in it into `ConfigEncryptionError.cause`, the
  `ParseFailed` event and any inspected or serialized log. `fromBase64`
  rebuilds it as a plain `Error` carrying only the message; a test asserts
  the secret appears in neither `inspect` nor `JSON.stringify` of the error.
- **Never let an inner codec's failure carry decrypted plaintext out.**
  Past decryption, `EncryptedCodec` rebuilds a `ConfigCodecError` or
  `ConfigMigrationError` from the inner codec with `cause` replaced by
  `{ _tag: "RedactedCause", kind, diagnostics }`, each diagnostic reduced to
  its code and position. TOML diagnostics quote the offending value, a YAML
  parse error keeps the whole input, JSONC and migration steps can carry the
  document. `__test__/EncryptedCodec.redaction.test.ts` pins every codec and a
  migration step, with a control wherever the unredacted error
  quotes the secret (JSON's does not today).
- **The IV stays on `globalThis.crypto.getRandomValues`, never core
  `Crypto.randomBytes` in `R`** — a recorded, security-motivated exception to
  require-in-R: a swappable random source can repeat a GCM nonce
  (`Crypto.make`'s doc example zero-fills). `randomIv` is an `Effect.try`
  mapped to phase `encrypt`, so a runtime without WebCrypto fails typed.

## The codecs: free-standing exports, never a namespace object

All four codecs live here; the `config-file-jsonc` / `-yaml` / `-toml` siblings
are **gone**, dissolved into this package. The **format** packages
`@effected/jsonc`, `@effected/yaml` and `@effected/toml` stay independent and
untouched — the codecs are thin adapters over them. Direction is strictly
acyclic: **config-file → format packages, never the reverse.**

**Never collect the codecs into a namespace object.** The old
`ConfigCodec = { json }` is deleted and must not return in any form — not
`ConfigCodec.json`, not a `Codecs` record, not a `codecs` map. A namespace object
is a barrel with different syntax: referencing it reaches *every* codec, each
codec reaches its parsing engine, and a JSON-only consumer drags the JSONC, YAML
and TOML engines into their bundle. **Tree-shaking dies silently** — no error, no
warning, just a fat bundle. Free-standing named exports, one module each, are the
whole reason the consolidation was safe to do.

`@effected/{jsonc,toml,yaml,walker,glob}` are each a `workspace:^` peer (so a
published patch floats) mirrored by a plain `workspace:*` `devDependency` — the
two specifiers now deliberately differ (the `@effected/walker` precedent).
Runtime `dependencies` holds kit packages only, among them `@effected/telemetry` (pure, on `effect` alone) and `@effected/files` (`workspace:^`), which `encodeAndWrite` uses so a crash mid-write cannot truncate the user's file; no external library.

**The three format engines are optional peers, and the root must never reach
them.** `JsoncCodec`, `YamlCodec` and `TomlCodec` ship only from their
subpaths; the root reaches `@effected/walker` (required, with `glob` for its
closure) and `@effected/files` and nothing else of the kit. Never re-export a subpath codec from
`src/index.ts`, statically or through a lazy `import()`: an optional peer
reached from the root breaks every unbundled consumer that skipped it (#250).
`__test__/subpaths.test.ts` walks the built module graph and fails on it.
The codec modules `import type { ConfigCodec } from "@effected/config-file"`
(the package's own name) so each subpath's declarations refer to the root's
type; `effected.toml` keeps that import external (`dtsExternals`) and scopes
an `ae-forgotten-export` suppression to the three subpath entries for API
Extractor's false positive on the self-reference, the cli `./ui` precedent.
The same test pins that each subpath `.d.ts` declares nothing but its codec,
which is what that suppression could otherwise hide. Never widen it.

**`internal/walkUp.ts` is gone.** `@effected/walker` landed and the resolvers
— `upwardWalk`, `rootAnchored` (and through it `gitRoot`/`workspaceRoot`) — are
now expressed over `Walker.ascend`, `Walker.findUpward` and `Walker.findRoot`.

## Testing and building

Tests live in `__test__/`, use `@effect/vitest`, and
assert with `assert.*` — **never** `expect`.

```bash
pnpm vitest run --project @effected/config-file   # from the repo root
pnpm build --filter @effected/config-file   # from the repo root
```

- `it.effect` **always** installs a virtual `TestClock`, so `Effect.sleep`,
  `delay` and `timeout` hang silently until the vitest timeout.
- **Adding another subpath: the self-name false positive and its recipe.** A
  subpath entry whose modules name a root type (here `ConfigCodec`) must
  import it through the package's own name, `import type { X } from
  "@effected/config-file"`, never a relative path. A relative import makes
  the declaration rollup copy the root's declarations into the subpath's
  `.d.ts`, which gives you a second, unrelated copy of each type. With the
  self-name import, list the package name in `effected.toml`'s
  `dtsExternals` so the import stays external. The emitted `.d.ts` is then
  correct, but API Extractor's second pass still reports every root type it
  reaches as `ae-forgotten-export` `needs to be exported by the entry point
  <entry>.d.ts`, which fails CI. That report is the false positive. Add the
  entry to the scoped suppression's `entry point (?:…)\.d\.ts$` pattern,
  never a bare messageId suppression, and extend `__test__/subpaths.test.ts`'s
  `SUBPATHS` list. The test's declarations check (only the exported codec is
  declared, `@public`, importing the root) is what proves the suppression
  hid nothing. `@effected/cli-kit`'s `./ui` (`effected.toml`,
  `__test__/declarations.test.ts`) is the same recipe at larger scale.
- `effected.toml` carries two **narrow** suppressions:
  `{ messageId: "ae-forgotten-export", pattern: "_base" }`, and one scoped to
  the `jsonc`/`yaml`/`toml` entry points (see the codecs section). Never
  widen either.
