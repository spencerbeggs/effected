# @effected/package-json

package.json parsing, editing, validation and file IO as Effect schemas. Boundary tier: no runtime dependency outside the kit; `@effected/npm`, `@effected/semver`, `@effected/spdx`, `@effected/jsonc`, `@effected/files` (atomic writes, bounded reads), `@effected/source` and `@effected/telemetry` come with it.

## Import

```ts
import { Package, PackageJsonFile, PackageValidator } from "@effected/package-json";
```

Single entrypoint; no subpaths.

**Platform**: the `Package` model is pure; `PackageJsonFile` needs `FileSystem` and `Path` at the edge — `@effect/platform-node` or `@effect/platform-bun` (wired in the example below).

## Feature surface

| Reach for | When |
| --- | --- |
| `Package.decode(raw)` | turn a parsed JSON value into a validated `Package` (fails `PackageDecodeError`) |
| `Package` getters (`isPrivate`, `isScoped`, `isESM`, `hasDependency`) | read computed facts off a manifest |
| `Package.getDependencies()` / `getDevDependencies()` / `getPeerDependencies()` / `getOptionalDependencies()` | the four dependency maps as `HashMap<string, Dependency>` |
| `Dependency`'s protocol getters (`.isWorkspace`, `.isCatalog`, `.isLocal`, `.isGit`, `.isRange`, `.isTag`, `.isUnresolved`) | classify one dependency entry without hand-rolling specifier parsing |
| `Package.setVersion` / `setName` / `setLicense` | validated single-field mutation (typed failure on bad input) |
| `Package.addDependency` / `removeDependency` (+ dev/peer/optional variants) / `setScript` / `removeScript` | immutable, dual-signature (data-first, curried, or piped) map edits |
| `Package.resolve(pkg)` | turn `catalog:`/`workspace:` specifiers into concrete ranges across all four maps |
| `Package.toJsonString(options?)` | serialize with canonical key order, dependency-map sorting, empty-map stripping |
| `PackageJsonFormat.parseObjectResult(text)` / `parseObject` | turn package.json text into a plain object without decoding, keeping "not JSON" (`invalid-json`) apart from "not an object" (`not-an-object`) on `PackageJsonSyntaxError.reason` — use it instead of a bare `JSON.parse`, which lets `null` through |
| `PackageJsonFormat.formatToString` / `sortValue` | canonical sort and format without decoding (a lint-hook handler) |
| `PackageJsonFormat.modifyResult` / `modifyToStringResult` (Effect forms `modify` / `modifyToString`) | one byte-preserving field edit, with `options?: PackageModifyOptions` (`insertAfter` places a new key after a sibling, `createParents` builds missing object ancestors); an unnavigable path or an unserializable value (`bigint`, circular, function) fails `PackageJsonModifyError` with the jsonc error on `cause` |
| `PackageJsonFile.read` / `.write` / `.modify` | the one IO service, over core `FileSystem`/`Path`; each `modify` edit carries its own `insertAfter` / `createParents`; `write`, `writeManifest` and `modify` accept `{ links: "follow" \| "replace" }` (default follow) for a symlinked target |
| `PackageJsonFile.readField(path, ["okfit", "profile"], schema, { maxBytes?, confineTo?, links? })` | read one field of a package.json you do not trust (an installed dependency's): size-bounded, confined to a root, and only that field decoded — instead of a hand-rolled `AtomicFile` read plus `Schema.fromJsonString` |
| `PackageValidator.validate` | aggregate rule-based checks into one `PackageValidationError` |
| `PackageName`, `SpdxLicense`, `PackageManager`, `Person` | leaf schemas for the corresponding raw-string fields |

## Core API

- **`Package`** — the `Schema.Class` domain model: typed known fields (`version` as `SemVer`, `license` as `SpdxLicense`, `author`/`contributors` as `Person`, `packageManager` as `PackageManager`, `devEngines` as a typed struct, dependency maps as `HashMap<string, Dependency>`) plus a `rest` catch-all that preserves unknown top-level keys through read/edit/write. `Package.decode(raw)` → `Effect<Package, PackageDecodeError>` normalizes any schema failure at the boundary. `Package.schema` is the wire codec (open JSON object ⇄ `Package`, partitioning unknown keys into `rest`); `Package.wireFor(ExtendedClass)` builds the equivalent codec for a `.extend()`ed subclass so its own fields decode as typed members instead of falling into `rest`.
- **Computed getters** — `isPrivate`, `isScoped`, `isESM`, `hasDependency(name)`, `getDependencies()`/`getDevDependencies()`/`getPeerDependencies()`/`getOptionalDependencies()` (the last carries `isOptional` from `peerDependenciesMeta`). `copyWith(patch)` returns a new `Package` with the given fields replaced, `patch` typed as `Partial<{...}>` derived straight from the schema so it can't drift.
- **Dual-signature mutation statics** — `Package.setVersion`/`setName`/`setLicense` (each fails typed: `InvalidVersionError`/`InvalidPackageNameError`/`InvalidSpdxLicenseError`); `addDependency`/`removeDependency`, `addDevDependency`/`removeDevDependency`, `addPeerDependency`/`removePeerDependency`, `addOptionalDependency`/`removeOptionalDependency`, `setScript`/`removeScript` — all pure, usable data-first (`Package.addDependency(pkg, name, specifier)`), curried (`Package.addDependency(name, specifier)(pkg)`), or piped.
- **`Dependency`** — one entry from a dependency map: `name`, `specifier`, `kind` (`"prod" | "dev" | "peer" | "optional"`), optional `isOptional`. Rich classification getters delegate to `@effected/npm`'s `DependencySpecifier`: `.protocol` (`Option<DependencyProtocol>`), `.range` (`Option<Range>` from `@effected/semver`), `.isLocal`, `.isLink`, `.isPortal`, `.isCatalog`, `.isWorkspace`, `.isUnresolved`, `.isGit`, `.isRange`, `.isTag`. `isUnresolvedDependency(dep)` is a type guard narrowing to `UnresolvedDependency` (a `Dependency & { isUnresolved: true }`).
- **`Package.resolve(pkg)`** — turns `catalog:`/`workspace:` specifiers into concrete ranges across all four dependency maps; requires `CatalogResolver | WorkspaceResolver` (contracts from `@effected/npm`) in `R` — real layers come from `@effected/workspaces`. Unresolvable specifiers are left unchanged (resolution still succeeds); a `CatalogResolver` whose catalog assembly failed surfaces `@effected/npm`'s `CatalogAssemblyError` alongside `DependencyResolutionError`. This is the explicit step — `PackageJsonFile.write` never resolves on its own.
- **`PackageFormatOptions` / `PackageIndent`** — options for both `Package.toJsonString` and `PackageJsonFile.write`. `PackageIndent = number | "tab" | "preserve"` (default `2`); `"preserve"` reuses the indentation detected from `sourceText`'s first indented line — `PackageJsonFile.write` supplies the on-disk file's own text automatically when `sourceText` is omitted, while the pure `toJsonString` falls back to the 2-space default with no source to preserve from. `sort` (default `true`) orders top-level keys to match `sort-package-json`'s canonical `sortOrder` verbatim (unknown keys append: public keys alphabetically, then `_`-prefixed) and alphabetizes each dependency map. `stripEmpty` (default `true`) drops empty dependency-map keys; `newline` (default `true`) appends a trailing newline.
- **Byte order mark** — a leading UTF-8 mark is accepted: `formatToString` and `modifyToString` keep it in their result, `PackageJsonFile.modify` keeps it in the file, and `write` / `writeManifest` keep a file's mark only with `indent: "preserve"` and no `sourceText`.
- **`PackageJsonFile`** — the one IO service: `read(path)` → `Effect<Package, PackageJsonReadError | PackageJsonNotFoundError | PackageJsonParseError | PackageDecodeError>`; `write(path, pkg, options?)` → `Effect<void, PackageJsonWriteError>` over core `FileSystem`/`Path`.
- **`PackageJsonFile.readField(path, field, schema, options?)`** — a static (needs `FileSystem | Path`, not `PackageJsonFile.layer`) → `Effect<Option<A>, PackageJsonReadError | PackageJsonNotFoundError | PackageJsonParseError | PackageDecodeError>`. `field` is a non-empty path of keys, never a dotted string; a number indexes an array. Absent → `Option.none()`; a present `null` goes to the schema. `maxBytes` defaults to 1 MiB and cannot be turned off; over it, a non-regular file and a `confineTo` refusal are all `PackageJsonReadError` (told apart on `cause`). **`confineTo` alone refuses every link below the root, a pnpm `node_modules/<name>` included**: pass `links: "resolve"` to follow links that stay inside. Not-JSON and not-an-object are `PackageJsonParseError` (`cause.reason`); a refused value, or an ancestor of the wrong kind, is `PackageDecodeError`. Last duplicate key wins, only own keys count (`__proto__` is data), and no failure quotes the file's text.
- **"File too large" is `PackageJsonReadError` with `maxBytes` set.** Read that field, not the `cause`; no other read failure sets it.
- **`resolveEntryPoint(manifest, options?)`** — which file is a package's `"."` entry, as a **pure, IO-free** function over any object carrying `exports`/`main`. Returns `Result<string, UnresolvedEntryPointError>`. Honours all three legal `exports` spellings (string shorthand, subpath map, root conditions with no `"."` key) and recurses through nested conditions; `options.conditions` defaults to `["import", "default"]` and its ORDER is the policy. **`exports` encapsulates the package**: present-but-unmatched answers a typed failure and does **not** fall through to `main` — that is Node's rule, and the lenient reading resolves a file the package deliberately does not export, which then loads and behaves plausibly instead of failing. Do not "fix" it back to lenient. The failure `reason` is discriminated (`noRootExport | noConditionMatched | unsupportedExportsForm`) so a caller can log which shape a package actually had. Pair it with `@effected/npm`'s `PackageTarball` to read an entry out of a published tarball.
- **`PackageExports`** — Node's resolver for ANY subpath, pure over a structural `{ exports?, imports?, main?, types?, typings?, typesVersions? }`: `resolveResult(manifest, subpath, { conditions })` → `Result<PackageFileTarget, PackageExportsError>` (PACKAGE_EXPORTS_RESOLVE: patterns, `null` exclusions, array fallbacks, the legacy reading when `exports` is absent); `resolveImportResult` for `#` specifiers (a file or another package's `PackageSpecifierTarget`); `resolveTypesResult(manifest, subpath, { conditions, typeScriptVersion })` → `TypesTarget` with TypeScript's ordered `candidates` and a `declaration` getter (`types`/`types@<range>` conditions, extension substitution, `typesVersions` only without `exports`); `entriesResult` / `typesEntriesResult` to enumerate, a pattern as one template; `splitSpecifier("@scope/pkg/sub")` for the name/subpath boundary. Each has an `Effect` twin. **`conditions` is a SET, unlike `resolveEntryPoint`'s ordered list**: the manifest's key order decides, so a `types` key written after `import` is never reached — TypeScript's rule. **Every answer stays inside the package**: `..`/`.`/empty/`node_modules` segments (under every percent-decoding, `\` included), encoded separators and URL targets are refused, a `*` match cannot inject one alone or once substituted (and is substituted literally, so a `$&` in a file name stays `$&`), a `..` in `main`/`types`/`typesVersions` that stays inside the package resolves as Node resolves it (`./lib/../index.js` is `./index.js`) while one that climbs out is refused, a request ending in `/` is refused (deliberately stricter than Node's deprecated DEP0155 answer), and an `imports` bare target must be a real package name plus a confined subpath; `PackageExportsError.reason` names Node's error class and `.code` its `ERR_*`. **A resolved `path` is DECODED**, the file Node's `import.meta.resolve` names: a target `./dist/a%20b.js` answers `./dist/a b.js` (`%25` is `%`, `+` stays `+`); an invalid UTF-8 escape, a raw `?`/`#` or a decoded NUL fails closed. Pass `path` straight to a filesystem call — never decode it again. The TypeScript statics keep the written form, because `tsc` reads targets undecoded. `PackageJsonFile.exportedFiles(dir, manifest)` expands patterns against the files on disk (`FileSystem`/`Path` in `R`), re-resolving each so exclusions hold, and `lstat`s every path component so no symlink is followed. Reach for these instead of hand-rolling an `exports` walker.
- **`Repository.slug`** — `Option<RepositorySlug>` (`host`, `owner`, `name`, and `path` = `owner/name`) for every form `browseUrl` recognizes: the `github:`/`gitlab:`/`bitbucket:` shorthands, `git+https`/`git+ssh`/`git://`, scp `git@host:owner/name.git`, and the object form's `url`. **The bare `owner/name` shorthand counts as GitHub** (npm's rule); test `url` yourself if it must not. A gist, a host-only URL or a deeper path has no slug. Reach for it instead of a hand-rolled GitHub URL regex.
- **`PackageValidator`** — `validate(pkg)` → `Effect<void, PackageValidationError>` (aggregates every rule failure — `failures: { rule, message, path }[]` — into one error). `PackageValidator.layer` runs `defaultRules` (license, description, repository, not-private); `layerRules({ rules })` swaps in a custom `ReadonlyArray<ValidationRule>`. Two individually-importable rules: `noUnresolvedDepsRule` (fails on any unresolved `workspace:`/`catalog:` specifier) and `noLocalDepsRule` (fails on `file:`/`link:`/`portal:` specifiers) — compose them into your own rule set alongside or instead of `defaultRules`.
- **Leaf schemas** — `PackageName` (scoped/unscoped, statics `isValid`/`scope`/`unscoped`/`isScoped`), `SpdxLicense` (+ `isValidSpdx`), `PackageManager` (parses `"name@version[+integrity]"`; `.hasIntegrity` getter), `Person` (parses `"Name <email> (url)"` via `Person.FromString`), `Dependency`, re-exported `DependencySpecifier` from `@effected/npm`.

## Usage

```ts
import { Package, PackageJsonFile } from "@effected/package-json";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { Effect, Layer } from "effect";

const program = Effect.gen(function* () {
  const file = yield* PackageJsonFile;
  const pkg = yield* file.read("./package.json");
  const bumped = yield* Package.setVersion(pkg, pkg.version.bump.patch().toString());
  yield* file.write("./package.json", bumped);
});

Effect.runPromise(
  program.pipe(
    Effect.provide(PackageJsonFile.layer),
    Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
  ),
);
```

Filtering unresolved dependencies before a publish (no IO — a plain `Package` in hand):

```ts
import { isUnresolvedDependency, Package } from "@effected/package-json";
import { HashMap } from "effect";

const unresolved = HashMap.values(pkg.getDependencies())
  .filter((dep) => dep.isUnresolved)
  .map((dep) => dep.name);
```

Validating with the default rules plus a custom one, catching the aggregated failure:

```ts
import type { ValidationRule } from "@effected/package-json";
import { defaultRules, PackageValidator } from "@effected/package-json";
import { Effect, Option } from "effect";

const requireName: ValidationRule = {
  name: "has-name",
  validate: (pkg) => (pkg.name.length > 0 ? Effect.void : Effect.fail({ message: "name is required", path: Option.none() })),
};

const program = Effect.gen(function* () {
  const validator = yield* PackageValidator;
  yield* validator.validate(pkg).pipe(
    Effect.catchTag("PackageValidationError", (e) => Effect.logWarning(e.message)),
  );
}).pipe(Effect.provide(PackageValidator.layerRules({ rules: [...defaultRules, requireName] })));
```

Preserving an existing file's indentation style on write, rather than re-flowing to the 2-space default:

```ts
import { PackageJsonFile } from "@effected/package-json";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const files = yield* PackageJsonFile;
  const pkg = yield* files.read("./package.json");
  // No sourceText needed here — write() reads the on-disk file's own text
  // to detect its indentation when indent: "preserve" and sourceText are both omitted.
  yield* files.write("./package.json", pkg, { indent: "preserve" });
});
```

## Testing machinery

None exported. Compose `PackageJsonFile.layer` over an in-memory or test `FileSystem` layer for hermetic tests; `PackageValidator.layerRules({ rules: [] })` gives a validator that always succeeds.

## Gotchas

- `PackageJsonFile.write` never resolves `catalog:`/`workspace:` specifiers — call `Package.resolve` first if the on-disk manifest needs concrete ranges.
- A missing file is typed `PackageJsonNotFoundError` (no TOCTOU `exists` pre-check), not a generic `PlatformError`.
- `publishConfig` is an open record (round-trips faithfully, but no typed `publishConfig.access` — read it off the raw record).
- `Schema.Class` instances are not `Pipeable` in v4; `Package` hand-rolls its own `pipe` overload.
- `toJsonString`/`write` reorder and re-sort by default (`sort: true`) — a round-trip through either, with no options, can move keys even when nothing else changed. Pass `{ sort: false }` to preserve on-disk key order verbatim.
- `indent: "preserve"` with an explicit `sourceText` ignores the on-disk file entirely — pass whichever source text's indentation you actually want reused; it need not be the file at `path`.
