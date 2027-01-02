# @effected/bundler

## 0.17.0

### Features

#### Per-module declarations

- The new `declarations` key under `[package.build]` chooses how the published `.d.ts` files are laid out:

- `"rollup"` (default): one `.d.ts` per entry

- `"modules"`: one `.d.ts` per source module, so a type that two entries reach is declared once

```toml
[package.build]
declarations = "modules"
```

- Under `"modules"`:

- `bundle`, `bundledPackages` and `bundleNodeModules` are refused with `BuildConfigError`, as are two export keys over one source file and published types from a package that is not in `dependencies` or `peerDependencies`

- An entry that imports the package root by the package's own name no longer needs that name in `dtsExternals`

- `{@link}` references are checked against the finished API model, and a dead one is still reported as `ae-unresolved-link`. In a build that is already failing, `link-check-failed` warns that the links could not be checked

#### Pure call marks

- The new `pureCalls` key marks the calls a published module binds while it loads with `/* @__PURE__ */`, so a consumer's bundler can drop unused bindings. It takes `false` (default), `true`, or a table naming source modules to leave unmarked:

```toml
[package.build]
pureCalls = { exclude = ["src/Registry.ts"] }
```

- A bound call made for a side effect, such as `export const registered = register(x)`, is dropped by a consumer that never reads the binding. List its module in `exclude`. An excluded path that matches no built module warns `pure-calls-exclude-unmatched`.

#### Wildcard exports

- A source wildcard in `exports` now builds one entry per matching file instead of being refused:

```json
{
  "exports": {
    ".": "./src/index.ts",
    "./*": "./src/*.ts",
    "./internal/*": null
  }
}
```

- A wildcard takes only the files directly in its directory, `*` matches one or more characters, and a `null` target keeps a module private. Each matched file name must start with an uppercase letter. Hand-written export keys whose files differ only in case warn `exports-case-collision`.

- With both new keys left at their defaults and no wildcard export, build output is unchanged.

#### Library API

- The error channel of `buildEmittedManifest` now includes `PlatformError`, because it reads the source tree to expand wildcard exports
- `removeDeclarationMaps` accepts `{ dropComments: true }` to also remove each declaration file's `sourceMappingURL` line [#1861][#1861]

### Bug Fixes

- `ActionCheck` reports a POSIX file name that holds a backslash as written, and converts backslashes to `/` only where the path separator is a backslash [#1862][#1862]

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/config-file | dependency | updated | 0.47.1 | 0.47.2 |
| @effected/env | dependency | updated | 0.16.1 | 0.16.2 |
| @effected/files | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/images | dependency | updated | 0.14.1 | 0.14.2 |
| @effected/jsonc | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/jsonl | dependency | updated | 0.23.1 | 0.23.2 |
| @effected/manifest | dependency | updated | 0.3.1 | 0.3.2 |
| @effected/npm | dependency | updated | 0.42.1 | 0.42.2 |
| @effected/package-json | dependency | updated | 0.38.1 | 0.38.2 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/toml | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/tsconfig-json | dependency | updated | 0.34.1 | 0.34.2 |
| @effected/walker | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/workspaces | dependency | updated | 0.54.1 | 0.54.2 |
| @effected/yaml | dependency | updated | 0.36.1 | 0.36.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.16.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/config-file | dependency | updated | 0.47.0 | 0.47.1 |
| @effected/env | dependency | updated | 0.16.0 | 0.16.1 |
| @effected/files | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/images | dependency | updated | 0.14.0 | 0.14.1 |
| @effected/jsonc | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/jsonl | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/manifest | dependency | updated | 0.3.0 | 0.3.1 |
| @effected/npm | dependency | updated | 0.42.0 | 0.42.1 |
| @effected/package-json | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/toml | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/tsconfig-json | dependency | updated | 0.34.0 | 0.34.1 |
| @effected/walker | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/workspaces | dependency | updated | 0.54.0 | 0.54.1 |
| @effected/yaml | dependency | updated | 0.36.0 | 0.36.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.16.0

### Breaking Changes

#### `ConfigValidationError` is now `BuildConfigError`

- The error for a structurally invalid build config is renamed, including its `_tag` and `error.name`. A failed build's `issues.json` records `failure.name: "BuildConfigError"`.

- **Migration:** rename the import, and change any match on the `"ConfigValidationError"` tag or name to `"BuildConfigError"`.

#### The `JsxConfig` schema class is now `JsxBuildConfig`

- The class exported from `@effected/bundler` is renamed, its schema identifier included. The `jsx` config keys are unchanged.

- **Migration:** rename the import. [#1833][#1833]

#### `PortableTsconfig` and `ResolvedCompilerOptions` are no longer exported

- `resolvePortableTsconfig` now returns the `PortableTsconfig` of `@effected/tsconfig-json`. Its fields are `readonly`, `$schema` is typed as the literal `"https://json.schemastore.org/tsconfig"` rather than `string`, and `compilerOptions` is a `Record<string, unknown>`.

- **Migration:** import the type from `@effected/tsconfig-json`, and add that package to your own manifest. Replace `ResolvedCompilerOptions` with `PortableTsconfig["compilerOptions"]`. Code that assigned to a field of the result must build a new object instead.

```typescript
import type { PortableTsconfig } from "@effected/tsconfig-json";

type CompilerOptions = PortableTsconfig["compilerOptions"];
```

#### Two types have new names

| Before | After |
| :-- | :-- |
| `ResolvedTsconfig` | `DtsResolvedTsconfig` |
| `ExtractOptions` | `ExtractEntriesOptions` |

- **Migration:** rename the type imports. No function changes its name or behaviour. [#1836][#1836]

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Features

#### Local builds mark the next version

- A local (non-CI) build of a package that a pending changeset bumps now writes the next version as build metadata in the emitted manifest's `version`, such as `0.44.0+next.0.45.0`. Compare versions as SemVer, or strip `+next.` and what follows. The JavaScript, declarations, `targets.json` and API model are the same as a CI build's.

- The new optional `version` option of `BuildEmittedManifestOptions`, `EmitManifestOptions` and `RunMetaPassOptions`, and `manifestVersion` of `BuildTargetGroupsOptions`, set this value.

#### Warning for a release that `changeset version` skips

- A local (non-CI) package build now records the non-fatal warning `changeset-private-package` (source `config`) when a pending changeset would bump a package that publishes through `publishConfig.access = "public"`, but `changeset version` skips it. That happens when the source `package.json` is private and `.changeset/config.json` does not set `privatePackages.version`. The build writes no `+next` version for such a package.

- `NextVersions` gains a required `heldPrivate` map. Only code that constructs that type by hand is affected. [#1831][#1831]

### Bug Fixes

- `effected package build` now writes a control character in a string, an untagged template, a regular expression or a literal type as a `\xNN` escape, in every JavaScript and declaration file, minified or not. What it cannot escape is reported as the non-fatal warning `bundle-control-bytes`
- The `.cjs` file of a dual-format package is now minified when `minify` is set, and keeps an inlined package's own version [#1829][#1829]
- `effected action build` no longer fails a strict or CI build with `BUNDLE_CONTROL_BYTES` when a bundled dependency's literal ends up holding a raw control character, as happened to any action bundling `@effected/git`. The minifier can fold `String.fromCodePoint(30)` back into a literal holding the raw byte, which no source change could prevent
- Bundles now spell every control character other than tab, newline and CR, and DEL, in a string, an untagged template or a regular expression as a `\xNN` escape, and the source map is adjusted to match. A regular expression that held the raw byte matches the same text, but its `source` now shows the escape
- `BUNDLE_CONTROL_BYTES` now reports only what cannot be escaped, a comment or the text of a tagged template, and its message and hint say how to fix each [#1816][#1816]
- A persist path through a dangling symbolic link is now judged by where the link leads: a destination outside the workspace is refused as `outside-workspace`, where it was accepted at the link's own path
- A persist path that cannot be resolved (a link loop, an unreadable directory) is now refused as `outside-workspace`, where it was accepted as written [#1841][#1841]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/config-file | dependency | updated | 0.46.0 | 0.47.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/files | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/images | dependency | updated | 0.13.1 | 0.14.0 |
| @effected/jsonc | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.41.4 | 0.42.0 |
| @effected/package-json | dependency | updated | 0.37.0 | 0.38.0 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/toml | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/tsconfig-json | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/walker | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/workspaces | dependency | updated | 0.53.9 | 0.54.0 |
| @effected/yaml | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1816]: https://github.com/spencerbeggs/effected/pull/1816

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1831]: https://github.com/spencerbeggs/effected/pull/1831

[#1833]: https://github.com/spencerbeggs/effected/pull/1833

[#1836]: https://github.com/spencerbeggs/effected/pull/1836

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.15.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.25.1 | 0.26.0 |
| @effected/config-file | dependency | updated | 0.45.0 | 0.46.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/npm | dependency | updated | 0.41.3 | 0.41.4 |
| @effected/package-json | dependency | updated | 0.36.1 | 0.37.0 |
| @effected/workspaces | dependency | updated | 0.53.8 | 0.53.9 |
| @effected/yaml | dependency | updated | 0.34.2 | 0.35.0 |

## 0.15.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | dependency | updated | 4.2.1 | 4.2.2 |
| @effected/images | dependency | updated | 0.13.1 | 0.13.1 |

[#1802][#1802]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1802]: https://github.com/spencerbeggs/effected/pull/1802

## 0.15.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.25.0 | 0.25.1 |
| @effected/config-file | dependency | updated | 0.44.0 | 0.45.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/files | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/npm | dependency | updated | 0.41.2 | 0.41.3 |
| @effected/package-json | dependency | updated | 0.36.0 | 0.36.1 |
| @effected/tsconfig-json | dependency | updated | 0.32.0 | 0.33.0 |
| @effected/walker | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/workspaces | dependency | updated | 0.53.7 | 0.53.8 |

## 0.15.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.24.2 | 0.25.0 |
| @effected/config-file | dependency | updated | 0.43.2 | 0.44.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/files | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/images | dependency | updated | 0.13.1 | 0.13.1 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/package-json | dependency | updated | 0.35.13 | 0.36.0 |
| @effected/toml | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/tsconfig-json | dependency | updated | 0.31.1 | 0.32.0 |
| @effected/walker | dependency | updated | 0.38.1 | 0.39.0 |
| @effected/workspaces | dependency | updated | 0.53.6 | 0.53.7 |
| @microsoft/api-extractor | dependency | updated | ^7.61.1 | ^7.61.2 |

[#1787][#1787]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.15.0

### Features

#### `[action.validation.allow]` ships a known warning without turning strict mode off

- A strict action build, whether `validation.strict` is set or the build runs under CI, fails on any validation warning. An action that ships one warning knowingly, such as a bundled dependency's template literal that holds a control byte, had to turn strict mode off for every warning. `[action.validation.allow]` in `effected.toml` names the warning's code and the reason it is allowed:

```toml
[action.validation]
strict = true

[action.validation.allow]
BUNDLE_CONTROL_BYTES = "a dependency's template literal, fixed upstream in its next release"
```

- An allowed warning no longer fails the build. It is still reported, and it carries its reason as `ValidationIssue.allowed`. Every other warning still fails a strict build.

- The config decode is strict about the table:

- A key must be the code of a validation warning. A misspelt code, a code that does not exist and the code of an error (`MAIN_ENTRY_MISSING`, `ACTION_YML_SYNTAX_ERROR` and the rest) all fail the decode, and the message says that only a warning can be allowed.

- A reason is required and must hold at least one character that is not whitespace.

- The published JSON Schema for `effected.toml` lists every warning code under `allow`, each with its description, so an editor completes the keys. [#1766][#1766]

#### The `allow` option and `resultOf`'s fourth parameter

- `ActionValidationOptions.allow` decodes to `{}` when the table is absent, so an existing `effected.toml` reads as before. `ActionValidation.resultOf` takes an optional fourth `allow` parameter and marks each warning it names. Code that builds `ActionValidationOptions` or `ActionConfig` directly, without decoding, must now supply `allow`. [#1767][#1767]

[#1766]: https://github.com/spencerbeggs/effected/issues/1766

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.24.1 | 0.24.2 |
| @effected/config-file | dependency | updated | 0.43.1 | 0.43.2 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/files | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/package-json | dependency | updated | 0.35.12 | 0.35.13 |
| @effected/workspaces | dependency | updated | 0.53.5 | 0.53.6 |
| @microsoft/api-extractor | dependency | updated | ^7.60.2 | ^7.61.1 |
| @tsdown/exe | dependency | updated | ^0.23.7 | ^0.23.11 |
| rolldown | dependency | updated | ^1.3.4 | ^1.5.1 |
| rolldown-plugin-dts | dependency | updated | ^0.30.2 | ^0.31.3 |
| tsdown | dependency | updated | ^0.23.7 | ^0.23.11 |

[#1767][#1767]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1767]: https://github.com/spencerbeggs/effected/pull/1767

## 0.14.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.24.0 | 0.24.1 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/npm | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/package-json | dependency | updated | 0.35.11 | 0.35.12 |
| @effected/workspaces | dependency | updated | 0.53.4 | 0.53.5 |

## 0.14.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.23.1 | 0.24.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/npm | dependency | updated | 0.40.4 | 0.41.0 |
| @effected/package-json | dependency | updated | 0.35.10 | 0.35.11 |
| @effected/workspaces | dependency | updated | 0.53.3 | 0.53.4 |

## 0.14.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/config-file | dependency | updated | 0.43.0 | 0.43.1 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/files | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/npm | dependency | updated | 0.40.3 | 0.40.4 |
| @effected/package-json | dependency | updated | 0.35.9 | 0.35.10 |
| @effected/tsconfig-json | dependency | updated | 0.31.0 | 0.31.1 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/workspaces | dependency | updated | 0.53.2 | 0.53.3 |

## 0.14.2

### Bug Fixes

- A package whose `[[package.build.overrides]]` partitions share a module no longer warns `diagnostics-harvest-failed` and loses the source locations of its TSDoc findings. The last partition built replaced the others' copy of the shared declarations, and each now keeps its own [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/config-file | dependency | updated | 0.42.0 | 0.43.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/files | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/images | dependency | updated | 0.13.1 | 0.13.1 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.40.2 | 0.40.3 |
| @effected/package-json | dependency | updated | 0.35.8 | 0.35.9 |
| @effected/tsconfig-json | dependency | updated | 0.31.0 | 0.31.0 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.0 |
| @effected/workspaces | dependency | updated | 0.53.1 | 0.53.2 |
| @effected/yaml | dependency | updated | 0.34.1 | 0.34.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.14.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.21.1 | 0.22.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/images | dependency | updated | 0.13.1 | 0.13.1 |
| @effected/workspaces | dependency | updated | 0.53.0 | 0.53.1 |

## 0.14.0

### Breaking Changes

#### `ActionBuilderError` gains `ManifestPathError`

- A build can now fail with the new `ManifestPathError`, so the `ActionBuilderError` union has one more member. A handler that matches the union exhaustively must handle it.

- **Migration:** add a `ManifestPathError` branch beside the other config refusals. It carries `path`, `root`, `reason` and `cause`.

### Features

#### `[action] manifest` for an `action.yml` outside the package

- An action published from a repository root while its package lives in `action/` can now keep its manifest where GitHub looks for it:

```toml
[action]
manifest = "../action.yml"
```

- The path is resolved against the package and confined to the workspace root, links followed. One that leaves the root, cannot be resolved or names the root itself fails `ManifestPathError`
- `runs.main`, `runs.pre` and `runs.post` are relative to the manifest's own directory, and each is checked to name a built file after bundling
- The persisted `action.yml` has its `runs` paths rewritten to the persisted layout, so `action/dist/main.js` becomes `dist/main.js` beside the copy. Comments and quoting survive
- `--check` compares the rewritten copy, so a persist followed by a check is clean
- With `manifest` absent, nothing changes: the manifest is `action.yml` in the package and the persisted copy is byte for byte

#### New exports

- `ActionManifestPath` resolves the manifest's absolute path (`ActionManifestPath.resolve`) and checks its `runs` paths (`ActionManifestPath.checkRuns`)
- `ManifestPathError` is the refusal, and `PersistLocalOptions` is now exported as a type
- `ActionConfig` takes an optional `manifest`, `PersistLocal` takes `manifest`, `ActionValidation` run options take `root`, and `ActionCheck` compare options take `stagedActionYmlBytes` [#1739][#1739]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.21.0 | 0.21.1 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/workspaces | dependency | updated | 0.52.6 | 0.53.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1739]: https://github.com/spencerbeggs/effected/pull/1739

## 0.13.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/config-file | dependency | updated | 0.41.1 | 0.42.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/files | dependency | updated | 0.13.0 | 0.13.0 |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/images | dependency | updated | 0.13.0 | 0.13.1 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.40.1 | 0.40.2 |
| @effected/package-json | dependency | updated | 0.35.7 | 0.35.8 |
| @effected/tsconfig-json | dependency | updated | 0.30.1 | 0.31.0 |
| @effected/walker | dependency | updated | 0.37.1 | 0.38.0 |
| @effected/workspaces | dependency | updated | 0.52.5 | 0.52.6 |

## 0.13.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/config-file | dependency | updated | 0.41.1 | 0.41.1 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/files | dependency | updated | 0.13.0 | 0.13.0 |
| @effected/images | dependency | updated | 0.12.1 | 0.13.0 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.40.0 | 0.40.1 |
| @effected/package-json | dependency | updated | 0.35.6 | 0.35.7 |
| @effected/tsconfig-json | dependency | updated | 0.30.1 | 0.30.1 |
| @effected/walker | dependency | updated | 0.37.1 | 0.37.1 |
| @effected/workspaces | dependency | updated | 0.52.4 | 0.52.5 |

## 0.13.0

### Breaking Changes

#### `BundlerError.message` never quotes a child's output

- Manifest resolution runs a config dependency's hook replay, a subprocess, and its failure carries the child's output on its cause. `BundlerError.message` is now read along the cause chain only as far as that failure's own message, which names it without the output. The `failure` stamped in `issues.json` is the same message. The output stays on `cause`.

- `BundlerError.messageWithOutput()` renders the message followed by the tail of the output it withholds, cut to the last 2000 characters with the cut counted (`...[N chars truncated from head]...`), as `@effected/commands` errors render theirs. It returns the message alone when nothing is withheld.

- **Migration:** code that read a hook replay's printed output from `bundlerError.message` must call `bundlerError.messageWithOutput()` or read `bundlerError.cause`.

### Features

#### An action build reports a raw control byte in a bundle

- `effected action build` (and the `action_build` MCP tool) now reads each bundle it writes and reports a raw C0 control byte other than tab, newline and CR, or a DEL, as the warning `BUNDLE_CONTROL_BYTES`. The warning names the bundle file, gives the byte offset, line and column of each of the first ten such bytes, and quotes the text around the first three, with each control shown as an escape. A NUL makes git treat a committed bundle as binary and hide its diff, and a text lint refuses any control byte, so a bundler that prints an escape raw no longer goes unnoticed. `ActionValidation.checkBundleBytes` is the check on its own.

- It is a warning, not an error, like the bundle size check: the bundle still loads and runs, and the cause may be a dependency's source. In strict mode, which CI turns on, it fails the build as every warning does. `--no-validate`, or `validate: false` over MCP, skips it with the size check.

- No bundler option prevents it: rolldown's `output.charset: "ascii"` escapes only non-ASCII characters, and a control character is ASCII. [#1682][#1682]

- The `effected.bundler.Bundler.build` span ends with an empty token for the result and, for a failure, a `BundlerError` whose cause is `CatalogResolver.standIn` of the real one, so a build's trace never holds what a hook replay printed. The caller still receives the real result and the real error. [#1682][#1682]

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/config-file | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/images | dependency | updated | 0.12.0 | 0.12.1 |
| @effected/npm | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/package-json | dependency | updated | 0.35.5 | 0.35.6 |
| @effected/tsconfig-json | dependency | updated | 0.30.0 | 0.30.1 |
| @effected/walker | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/workspaces | dependency | updated | 0.52.3 | 0.52.4 |
| @effected/yaml | dependency | updated | 0.34.0 | 0.34.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.12.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.17.2 | 0.18.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/npm | dependency | updated | 0.38.1 | 0.39.0 |
| @effected/package-json | dependency | updated | 0.35.4 | 0.35.5 |
| @effected/workspaces | dependency | updated | 0.52.2 | 0.52.3 |

## 0.12.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.17.1 | 0.17.2 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/package-json | dependency | updated | 0.35.3 | 0.35.4 |
| @effected/workspaces | dependency | updated | 0.52.1 | 0.52.2 |

## 0.12.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.17.0 | 0.17.1 |
| @effected/config-file | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/npm | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/tsconfig-json | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/workspaces | dependency | updated | 0.52.0 | 0.52.1 |

## 0.12.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/config-file | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/files | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/images | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.37.2 | 0.38.0 |
| @effected/package-json | dependency | updated | 0.35.2 | 0.35.3 |
| @effected/tsconfig-json | dependency | updated | 0.29.0 | 0.29.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.36.0 |
| @effected/workspaces | dependency | updated | 0.51.2 | 0.52.0 |

## 0.12.0

### Features

#### An action build reports what it checked

- `BundleResult.importCheck` says what each entry's load check found: `passed`, `failed`, `skipped` (turned off by `build.importCheck` or the worker's own `importCheck`) or `incomplete` (it stopped at an external that is not installed). The `ImportCheckOutcome` schema is exported.

- `ActionBuildResult` carries `validated` (whether validation and the size check ran, which an empty, valid `validation` cannot say), `strict`, the resolved `config` and `files`, every file the bundle step wrote as `dist/<path>`.

- `ActionProgress`'s `Entries` event names the entries whose load check will run (`importChecked`), and each `EntryDone` carries its `importCheck` outcome.

- Every new field is optional, so a result written before them still decodes.

#### Exports the declaration pass typed `any` are reported

- The declaration pass writes `any`, with no diagnostic, for an export whose inferred type it cannot name: a type from a dependency the package does not import, or a sibling's unexported return type. The meta pass now finds each such export in the per-module declarations and follows the declaration map back to the source. An export the source annotates `any`, or asserts `as any`, is left alone. Any other is reported as `inferred-any-export`, naming the export and its source file and line.

- Locally it is a warning tagged `ciFatal`. Under CI it is an error and the build fails, as with `ae-forgotten-export`. Give the export an explicit type to fix it, or add a `suppressWarnings` rule with `messageId = "inferred-any-export"` to keep a deliberate one. [#1598][#1598]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1598]: https://github.com/spencerbeggs/effected/pull/1598

## 0.11.0

### Breaking Changes

#### `BuildJournal.pathAt` is removed

- The public static `BuildJournal.pathAt` is gone.

- **Migration:** join the workspace root with `.cache/effected/build.jsonl` yourself, or use `BuildJournal.layerAt(root)` or the new `BuildJournal.layerReadAt(root)` instead of asking for the path.

### Features

#### `BuildJournal.layerReadAt`

- `BuildJournal.layerReadAt(root)` is the layer of a reader that must write nothing: it creates neither the journal file nor its directory. With no journal there, `previous` answers none, and `record` and `recordAction` fail `JournalNotFound`. [#1591][#1591]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/config-file | dependency | updated | 0.38.0 | 0.39.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/files | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/npm | dependency | updated | 0.37.1 | 0.37.2 |
| @effected/package-json | dependency | updated | 0.35.1 | 0.35.2 |
| @effected/workspaces | dependency | updated | 0.51.1 | 0.51.2 |
| @effected/yaml | dependency | updated | 0.33.0 | 0.34.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.10.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/config-file | dependency | updated | 0.37.0 | 0.38.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/files | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/npm | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/package-json | dependency | updated | 0.35.0 | 0.35.1 |
| @effected/tsconfig-json | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/walker | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/workspaces | dependency | updated | 0.51.0 | 0.51.1 |

## 0.10.0

### Breaking Changes

#### Span names carry the `effected.bundler` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.bundler.Module.operation`: `Bundler.build` is now `effected.bundler.Bundler.build`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.bundler.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/config-file | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/env | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/files | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/images | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/jsonc | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/jsonl | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/package-json | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/toml | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/tsconfig-json | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/walker | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/workspaces | dependency | updated | 0.50.0 | 0.51.0 |
| @effected/yaml | dependency | updated | 0.32.0 | 0.33.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.9.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.13.0 | 0.14.0 |

## 0.9.0

### Breaking Changes

#### `verbose` is replaced by `pluginTimings`

- `BundlerBuildOptions.verbose` is gone. It measured gzip sizes and turned on rolldown's plugin-timings check; gzip sizes are now always measured. A caller that passed `verbose: true` to see plugin timings passes `pluginTimings: true` instead, and one that passed `verbose: false` drops the field.

- The build report also gains a meta pass: the files it wrote are listed per pass under the new `META_GROUP` (the empty string), and a pass that did not finish carries `ok: false`.

#### `renderCiAnnotations` is removed

- The bundler no longer renders workflow annotations from a build report. The `effected` CLI prints them from its own view; code that called it formats the report's diagnostics itself, with `GithubAnnotation` from `@effected/cli-kit`.

### Features

#### Live build progress

- `BundlerBuildOptions.onProgress` receives `BundlerProgress` events as the build runs: `Planned` once, naming each group's passes, then `PassStarted` and `PassDone` per pass. A failure or defect in the callback is dropped, so a front end's drawing cannot end a build. A `buildTargetGroups` seam is handed a `PassTracking` to report its passes through.

#### Action build progress

- `ActionBuilder` reports `ActionProgress` events, one per `ActionStep`, as an action builds. `ActionBuildResult` gains optional fields, among them `persistedTo`, and every `BundleResult` names its `entry`, a failed one included.

#### Sizes in the build journal

- A `build` line in the journal carries optional per-group `sizes` (`GroupSize`), and action builds append a new `action` event.
- `BuildJournal.previous` reads a package's last successful build, so a caller can show size deltas.

## 0.8.0

### Breaking Changes

- A failed atomic read or write now keeps `@effected/files`' typed error as the package's own error `cause`: `ConfigFileWriteError`, `PackageJsonWriteError`, `SchemaFileWriteError`, `SectionFileError`, `PersistLocalError` and `ScaffoldWriteError` carry an `AtomicFileWriteError` (or, for `SectionFileError` on a read, an `AtomicFileReadError`) rather than its unwrapped `PlatformError`. Read the platform reason at `cause.cause.reason` instead of `cause.reason`, and the failed step at `cause.operation`. A parent directory the package creates itself still fails with the bare `PlatformError` as `cause`.

#### `resolvePortableTsconfig` fails with `TsconfigResolveError`

- `resolvePortableTsconfig` used to fail with the global `Error`. It now fails with the new exported `TsconfigResolveError`, a tagged error carrying `path`, `reason` and `cause`. The message changed with it: it now reads `Cannot resolve tsconfig at <path>: ...` where it read `Cannot resolve portable tsconfig at <path>: ...`.

- **Migration:** recover with `Effect.catchTag("TsconfigResolveError", ...)` instead of matching on `Error` or on the old message text, and read `path` and `reason` from the error rather than parsing the message.

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/config-file | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/files | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/images | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/jsonc | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/manifest | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.36.0 |
| @effected/package-json | dependency | updated | 0.33.3 | 0.34.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/toml | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/tsconfig-json | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/workspaces | dependency | updated | 0.49.9 | 0.50.0 |
| @effected/yaml | dependency | updated | 0.31.0 | 0.32.0 |

## 0.7.12

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/workspaces | dependency | updated | 0.49.8 | 0.49.9 |

## 0.7.11

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.35.0 | 0.35.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.8.0 | 0.8.1 |
| @effected/glob | dependency | updated | 0.23.1 | 0.23.2 |
| @effected/tsconfig-json | dependency | updated | 0.26.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |
| @effected/workspaces | dependency | updated | 0.49.7 | 0.49.8 |

## 0.7.10

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/config-file | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/images | dependency | updated | 0.10.0 | 0.10.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/package-json | dependency | updated | 0.33.2 | 0.33.3 |
| @effected/toml | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/tsconfig-json | dependency | updated | 0.26.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |
| @effected/workspaces | dependency | updated | 0.49.6 | 0.49.7 |

## 0.7.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/config-file | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/images | dependency | updated | 0.10.0 | 0.10.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/package-json | dependency | updated | 0.33.1 | 0.33.2 |
| @effected/toml | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/tsconfig-json | dependency | updated | 0.26.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |
| @effected/workspaces | dependency | updated | 0.49.5 | 0.49.6 |

## 0.7.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/config-file | dependency | updated | 0.32.0 | 0.33.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/images | dependency | updated | 0.10.0 | 0.10.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/package-json | dependency | updated | 0.33.0 | 0.33.1 |
| @effected/tsconfig-json | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.32.0 | 0.33.0 |
| @effected/workspaces | dependency | updated | 0.49.4 | 0.49.5 |

## 0.7.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/config-file | dependency | updated | 0.31.1 | 0.32.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/package-json | dependency | updated | 0.32.3 | 0.33.0 |
| @effected/workspaces | dependency | updated | 0.49.3 | 0.49.4 |

## 0.7.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/config-file | dependency | updated | 0.31.0 | 0.31.1 |
| @effected/files | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/package-json | dependency | updated | 0.32.2 | 0.32.3 |

## 0.7.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/config-file | dependency | updated | 0.30.0 | 0.31.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.3.0 | 0.3.0 |
| @effected/images | dependency | updated | 0.10.0 | 0.10.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/package-json | dependency | updated | 0.32.2 | 0.32.2 |
| @effected/tsconfig-json | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/walker | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/workspaces | dependency | updated | 0.49.2 | 0.49.3 |
| @effected/yaml | dependency | updated | 0.30.0 | 0.31.0 |

## 0.7.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.7.0 | 0.7.0 |
| @effected/config-file | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.3.0 | 0.3.0 |
| @effected/images | dependency | updated | 0.10.0 | 0.10.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/package-json | dependency | updated | 0.32.2 | 0.32.2 |
| @effected/tsconfig-json | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/walker | dependency | updated | 0.30.0 | 0.31.0 |
| @effected/workspaces | dependency | updated | 0.49.1 | 0.49.2 |

## 0.7.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.6.2 | 0.7.0 |
| @effected/config-file | dependency | updated | 0.29.0 | 0.29.0 |
| @effected/glob | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/tsconfig-json | dependency | updated | 0.23.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.30.0 | 0.30.0 |

## 0.7.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/jsonl | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/workspaces | dependency | updated | 0.49.0 | 0.49.1 |

## 0.7.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.6.1 | 0.6.2 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/workspaces | dependency | updated | 0.48.2 | 0.49.0 |

## 0.7.0

### Breaking Changes

#### `[action.persistLocal]` targets and the persist API

- `persistLocal` can now put the action's local copy at the workspace root, and can keep the build out of the package's own `dist/`. The decoded `persistLocal.path` and `persistLocal.actTemplate` are now optional, because their defaults depend on the new `base` key. Code that read them as always present must handle absence.

- The programmatic surface changed shape with it:

- `PersistLocal.persist(resolved, { cwd, distDir })` takes the working directory and the bundle directory explicitly.

- `ActionBuilderOptions` requires `root` (the workspace root) and `check`.

- `ActionBundle.build` takes an `outDir`.

- `ActionValidationRunOptions` requires `base`, so `ActionValidation.validate(config, cwd, { ci })` must now pass `{ ci, base }`.

- A package-based `path` that was accepted before is now refused with `PersistPathError` (exit 2 from the CLI) when it resolves outside the workspace, is or contains the package, lands in the package's `dist/` or `.action-staging/`, or is or lies inside another package.

### Features

#### Workspace-based and dist-less local actions

- `[action.persistLocal]` gains two keys:

- `base`: `"package"` (the default) or `"workspace"`. `path` is relative to the package under `"package"` and to the workspace root under `"workspace"`. When `path` is absent it defaults to `.github/actions/local` under the package base and `.github/actions/<package directory name>` under the workspace base. `actTemplate` defaults to `true` under the package base and `false` under the workspace base.

- `dist`: whether the build also stays in the package's own `dist/`. `dist = false` requires `persistLocal.enabled`, and the bundles are staged in `<package>/.action-staging` instead.

```toml
[action.persistLocal]
enabled = true
base = "workspace"
dist = false
```

#### Atomic persist

- The persist replaces `dist/` atomically (via `@effected/files`) and leaves other files in the persisted directory alone. `action.yml` is written atomically. A committed symlink at either path is replaced, never written through. Act templates are written only when nothing is at their path (a dangling link included) and are skipped with a warning when their real path leaves the workspace. `PersistLocalResult` gains `actTemplateSkipped` and `ResolvedPersist` gains `root`.

#### Persist path safety

- A new `PersistTarget.resolve` refuses a persist path that falls outside the workspace, that sits inside or contains the package, or that is or lies inside another package (`reason: "inside-other-package"`, naming it in `packageDir`), with a `PersistPathError`. An action built with `base = "workspace"` that bundles externals now warns, since the persisted copy has no `node_modules` beside it.

#### Check mode

- A new check mode compares a fresh build against the committed copies without writing anything: `ActionCheck` returns a list of `DriftEntry` values (`target`, `path`, `kind` of `changed`, `missing` or `extra`). New errors report the outcome: `CheckFailed` carries the drift, `CheckUnavailable` and `NoOutput` say why no comparison was possible.

#### Published JSON Schema

- The `effected.toml` JSON Schema documents the new `base` and `dist` keys.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/workspaces | dependency | updated | 0.48.1 | 0.48.2 |

## 0.6.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/config-file | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.35.0 | 0.35.1 |
| @effected/tsconfig-json | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/workspaces | dependency | updated | 0.48.0 | 0.48.1 |

## 0.6.1

### Bug Fixes

- `resolveNextVersions` keeps the current versions when a pnpm-native plan releases two same-named projects, instead of letting one project's version stand for both, and logs the refusal at debug level naming the package and its directories.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/npm | dependency | updated | 0.34.1 | 0.35.0 |
| @effected/package-json | dependency | updated | 0.32.1 | 0.32.2 |
| @effected/workspaces | dependency | updated | 0.47.1 | 0.48.0 |

## 0.6.0

### Features

- `EffectedConfigSchema` is new. It holds the published `effected.toml` JSON Schema's identity: `host` (the `HostedSchema.github` input), `url` (the document's `$id`) and `directive` (the `#:schema` line a TOML file opens with).
- The `effected.toml` config schemas now carry editor annotations: a title or description on every key, defaults, examples, and enum documentation. An Open Graph image's exactly-one-of `path` and `url` rule is expressed in JSON Schema too. Decoding and its error messages are unchanged.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.5.0 | 0.5.1 |
| @effected/config-file | dependency | updated | 0.27.1 | 0.28.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.34.0 | 0.34.1 |
| @effected/tsconfig-json | dependency | updated | 0.21.1 | 0.22.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/workspaces | dependency | updated | 0.47.0 | 0.47.1 |

## 0.5.0

### Breaking Changes

- The bundler's helpers now run on Effect's `FileSystem` and `Path` services and fail with typed errors instead of using `node:fs` and returning Promises or plain values. Provide `FileSystem` and `Path` (for example `NodeServices.layer`) where you call them.

- `buildTargetGroups`, `buildEmittedManifest`, `emitManifest`, `resolveManifest`, `resolveNextVersions`, `loadBundleManifestSources`, `writeGeneratedOgImage`, `resolvePortableTsconfig`, `buildResolvedTsconfig`, `writeResolvedTsconfig`, `writeDtsEmitTsconfig`, `copyPublicDir` and `copyAmbientDts` now return Effects requiring `FileSystem | Path`

- `PackageJsonEntriesOptions.pkg` is now required and `cwd` is removed

- New exported error types `ResolveManifestError` and `CopyPublicDirError` describe the typed failures

- Migration: replace `await helper(...)` with `Effect.runPromise(helper(...).pipe(Effect.provide(NodeServices.layer)))`, or yield it inside your own Effect program, and pass `pkg` to `PackageJsonEntriesOptions` instead of `cwd`.

### Features

#### Bundling a sibling package into a published package

- The emitted manifest drops any package inlined into every partition of the build
- A `bundle` entry now covers its subpaths too: a bare name, and a glob such as `@effected/*`, whose matches would otherwise have been pruned from the manifest while their subpath imports stayed external
- Each inlined package gets its own `__PACKAGE_VERSION__` stamp, from the nearest `package.json` that carries a name; a nested `{"type":"module"}` marker no longer hides its owner
- A `THIRD_PARTY_LICENSES.txt` carries the licence of every inlined package, at the group root as well, so it also names what an `outSubdir` partition inlined
- Loose-file passes get the same subpath coverage, version stamping and licence collection as the entry passes

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.5.0 | 0.5.0 |
| @effected/config-file | dependency | updated | 0.27.1 | 0.27.1 |
| @effected/files | dependency | updated | 0.3.0 | 0.3.0 |
| @effected/images | dependency | updated | 0.10.0 | 0.10.0 |
| @effected/jsonl | dependency | updated | 0.19.0 | 0.19.0 |
| @effected/npm | dependency | updated | 0.34.0 | 0.34.0 |
| @effected/package-json | dependency | updated | 0.32.1 | 0.32.1 |
| @effected/tsconfig-json | dependency | updated | 0.21.1 | 0.21.1 |
| @effected/walker | dependency | updated | 0.28.0 | 0.28.0 |
| @effected/workspaces | dependency | updated | 0.47.0 | 0.47.0 |

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.4.1 | 0.5.0 |
| @effected/config-file | dependency | updated | 0.27.1 | 0.27.1 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.3.0 | 0.3.0 |
| @effected/images | dependency | updated | 0.10.0 | 0.10.0 |
| @effected/jsonl | dependency | updated | 0.19.0 | 0.19.0 |
| @effected/npm | dependency | updated | 0.34.0 | 0.34.0 |
| @effected/package-json | dependency | updated | 0.32.1 | 0.32.1 |
| @effected/tsconfig-json | dependency | updated | 0.21.1 | 0.21.1 |
| @effected/walker | dependency | updated | 0.28.0 | 0.28.0 |
| @effected/workspaces | dependency | updated | 0.46.0 | 0.47.0 |

### Maintenance

- Pins every `@effected/*` dependency to the exact version the tool was built and tested with, so a newer kit patch never reaches an installed tool without a release of the tool. Each library's kit peers resolve from these pins, so a consumer's other kit versions no longer split the tool's graph.

## 0.4.0

### Breaking Changes

- The type of `ActionEntries.workers` widens from `Record<string, string>` to a record of `string | ActionWorker`. Code that reads a worker value as a string narrows it first.

### Features

#### A worker can be its own table

- `ActionEntries.workers` accepts a plain source string or an `ActionWorker`, so a worker can carry settings beside its source. The string form is unchanged.

```toml
[action.entries.workers]
plain = "src/plain.ts"

[action.entries.workers.guarded]
source = "src/guarded.ts"
importCheck = false
```

- `importCheck = false` skips the post-build load check for that worker alone, for one that exits at import by design. `[action.build] importCheck = false` still turns the check off for every bundle.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.4.0 | 0.4.1 |
| @effected/config-file | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/npm | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/package-json | dependency | updated | 0.32.0 | 0.32.1 |
| @effected/tsconfig-json | dependency | updated | 0.21.0 | 0.21.1 |
| @effected/walker | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/workspaces | dependency | updated | 0.45.0 | 0.46.0 |

## 0.3.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/config-file | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/env | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/images | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/jsonc | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/jsonl | dependency | updated | 0.18.1 | 0.19.0 |
| @effected/manifest | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/npm | dependency | updated | 0.32.1 | 0.33.0 |
| @effected/package-json | dependency | updated | 0.31.2 | 0.32.0 |
| @effected/semver | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/toml | dependency | updated | 0.19.1 | 0.20.0 |
| @effected/tsconfig-json | dependency | updated | 0.20.2 | 0.21.0 |
| @effected/walker | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/workspaces | dependency | updated | 0.44.2 | 0.45.0 |
| @effected/yaml | dependency | updated | 0.29.0 | 0.30.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.2.1

### Bug Fixes

- A CI build that fails its API Extractor pass on a forgotten export now writes the same diagnostics to `dist/prod/issues.json` as a local build of the same tree. Before, the artifact kept only the error-level entries, with no `file` or `line`, and dropped every warning.
  - The build still fails as before, with exit code 1, `buildOk: false` and `MetaGenerationError`.
  - The CI-fatal entries are listed in `errors` at error level, with their source locations.
  - In a package with several entry points, the entries after the failing one are reported too. [#1318][#1318]
- The declaration pass now picks its declarations-only option from the rolldown-plugin-dts copy tsdown will load: `dtsOnly` on 0.30 and later, `emitDtsOnly` below that. Builds on 0.30 no longer record the warning "The `emitDtsOnly` option is deprecated. Use `dtsOnly` instead." in `dist/prod/issues.json`, and builds still on 0.29, such as a workspace carrying silk's `tsdown>rolldown-plugin-dts` override, keep their declarations-only pass. No consumer action is needed.
- `DtsPassDtsOptions` now carries `dtsOnly` or `emitDtsOnly` as optional fields, exactly one of them set, instead of a fixed `emitDtsOnly`. `dtsPassDtsOptions()` takes an optional second argument naming the rolldown-plugin-dts version to target. [#1318][#1318]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/jsonl | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/npm | dependency | updated | 0.32.0 | 0.32.1 |
| @effected/package-json | dependency | updated | 0.31.1 | 0.31.2 |
| @effected/semver | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/workspaces | dependency | updated | 0.44.1 | 0.44.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.2.0

### Breaking Changes

#### The documentation sidecar is `bundle.json`

- The manifest the meta pass writes, and the source files it reads, are named `bundle.json` instead of `tsdoctor.json`. That covers the emitted `meta/bundle.json`, every `[package.build.meta] localPaths` copy, and the source files at the package root and the workspace root.

- A build deletes a leftover `tsdoctor.json` from `meta/` and from each `localPaths` copy, and never writes one

- A source file still named `tsdoctor.json` is not read. The build reports it as a `bundle-manifest-retired-source` warning and carries on

- `TSDOCTOR_MANIFEST_FILENAME` is removed. Use `BUNDLE_MANIFEST_FILENAME`

#### `[package.tsdoctor]` is `[package.bundle]`

- The `effected.toml` table is renamed, with the same keys. The old table fails the config decode, and the error says it was renamed to `[package.bundle]`.

#### The tsdoctor-named API takes Bundle names

- Renamed, with no aliases:

- `TsdoctorConfig`, `TsdoctorOpenGraphConfig`, `TsdoctorOpenGraphImage` and `TsdoctorRegistryRef` are `BundleConfig`, `BundleOpenGraphConfig`, `BundleOpenGraphImage` and `BundleRegistryRef`, and `PackageConfig.tsdoctor` is `PackageConfig.bundle`

- `TsdoctorEmitError` and `TsdoctorSourceError` are `BundleManifestEmitError` and `BundleManifestSourceError`, `_tag`s included

- `loadTsdoctorSources` and `TsdoctorSources` are `loadBundleManifestSources` and `BundleManifestSources`

- `TsdoctorMetaOptions` is `BundleMetaOptions`, and `composeTsdoctorManifest` is `composeBundleManifest`

- The `Bundler.build` option `tsdoctor` is `bundle`

- The meta pass's issue codes are `bundle-manifest-source-invalid`, `bundle-manifest-emit-failed` and `bundle-manifest-workspace-discovery-failed`

#### Migration

1. `git mv` each checked-in `tsdoctor.json` to `bundle.json`.
2. Rename `[package.tsdoctor]` to `[package.bundle]` in `effected.toml`.
3. Update imports of the renamed names, and any reader of `meta/tsdoctor.json` or of a `localPaths` copy.
4. A reader that only decodes the manifest can depend on `@effected/manifest` instead of the bundler.

#### The build takes `FileSystem` and `Path` from its context

- The build's own reads and writes go through core `FileSystem` and `Path`, which the caller now provides. tsdown, rolldown, API Extractor and the SEA compiler still use the host disk, so a real build needs the host's layers. A memory filesystem suits a build whose passes are all replaced through `seams`.

- `Bundler.build` and `ActionBundle.build` require `FileSystem.FileSystem | Path.Path` in `R`

- `ConfigValidator.layer` requires `FileSystem.FileSystem`

- `BuildJournal.layerAt`, `IssueJournal.layerAt` and `BuildJournal.record` also require `Path.Path`

- `writeIssuesArtifact`, `writeTargetsBinding` and `readTsconfigJsx` return an `Effect` instead of a value

- `removeDeclarationMaps` returns an `Effect` of `ReadonlyArray<string>`, failing with `DescendError` or `PlatformError`

- `BundlerSeams` is unchanged, and its members keep their promise and sync types

- Every output of a successful build is byte for byte what it was. When an IO step the build owns fails (writing `targets.json`, stripping declaration maps, reading the emitted package), the failure in `issues.json` and the `BundlerError` message now name a `PlatformError` or `DescendError`, with that error's message, instead of a Node `Error`. An export target nested under a file (`./index.js/sub`) is now an `exports-pattern-unmatched` warning, where it used to crash the build.

#### Migration

- Provide the host's layers where you call the build. Callers that go through `@effected/engine`'s `BuildRun` or `ActionRun` need no change. [#1310][#1310]

```ts
import { NodeServices } from "@effect/platform-node";
import { Bundler } from "@effected/bundler";
import type { BundlerBuildOptions } from "@effected/bundler";
import { Effect } from "effect";

declare const options: BundlerBuildOptions;

const result = Bundler.build(options).pipe(Effect.provide(NodeServices.layer));
```

### Features

#### Write string keys over the emitted `package.json`

- `[package.build.manifest] set` writes top-level string keys over the emitted manifest, after `drop`. `set.name` renames everything the build names: the publish groups, `targets.json` and the API model, so two workspace packages can emit as one published name.

```toml
[package.build.manifest]
set = { name = "@modules/versioned", description = "The v1 line" }
```

- Only keys `package.json` types as a string are written: `name`, `description`, `homepage`, `license`, and the string forms of `author`, `bugs`, `funding`, `repository`, `browser` and `man`
- Keys the build or the release owns, such as `version`, `private`, `exports` and the dependency maps, fail `ConfigValidationError` at `manifest.set.<key>`
- A renamed package publishes under the emitted name, while changesets, the CHANGELOG and the git tag keep the source name

#### The `effected-built` export condition

- A source export can name its built output under the `effected-built` condition, listed first. A plain-Node workspace consumer run with `--conditions=effected-built` then loads built JS, while vitest, tsx and TypeScript keep resolving source.

```json
"exports": {
  ".": { "effected-built": "./dist/prod/npm/pkg/index.js", "default": "./src/index.ts" }
}
```

- The build strips the condition, so it never reaches the published manifest
- It must be the first key, a literal path under `./dist/prod/`, followed by an `import` or `default` source condition. Anything else fails `ConfigValidationError`
- A target that is not the file a group emitted warns `exports-built-condition-unmatched`, naming the path to write
- `--conditions` reaches Node's resolver only. A bundler the consumer runs needs the condition in its own list, such as rspack's `resolve.conditionNames`

### Documentation

- An `outSubdir` override ships a framework runtime one file per source, with its own externals and `import.meta.env` left unresolved. That is the `@savvy-web/rspress-builder` `runtime: true` shape, and it is now covered end to end

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/npm | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/package-json | dependency | updated | 0.31.0 | 0.31.1 |
| @effected/workspaces | dependency | updated | 0.44.0 | 0.44.1 |
| @effected/manifest | dependency | added | — | 0.1.0 |

- The manifest schema now comes from `@effected/manifest`. Every manifest name is still exported from the bundler's root as the same value. [#1310][#1310]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.1.0

### Features

- Adds `@effected/bundler`, the build behind the whole kit, replacing `@savvy-web/bundler` and `@savvy-web/github-action-builder`
- `Bundler.build` builds one package from its `effected.toml`: a JavaScript pass, a declaration pass, an API Extractor pass for the meta output, the SEA executable compile, and the build journals; the outputs land in `dist/prod`
- `ActionBuilder.build` bundles a GitHub Action from the `[action]` table of its `effected.toml` on rolldown, with `ActionValidation` and `PersistLocal` as separate steps
- Takes over the `tsdoctor.json` schema from `@tsdoctor/manifest`
- Emitted artifacts for the kit's packages are byte-identical to the previous bundler's output
- Adds `[package.build] copy` for shipping non-module assets in each publish group's `pkg/`, in the shape of tsdown's `copy` option, beside the zero-config `public/` directory; a directory `from` keeps its own basename under `to`, so `copy = ["../../schemas"]` ships `pkg/schemas/...` while `{ from = "../../schemas", to = "schemas" }` nests it as `pkg/schemas/schemas/...`
- Adds `[package.build.meta] localPaths` for copying the canonical group's API model into a directory a docs site reads
- Warns with `exports-pattern-unmatched` in `issues.json` when a manifest `exports` pattern matches no emitted file (an exports `*` spans `/`, so a wrongly nested copy still satisfies it)
- A subpath export written as a condition object whose `import`, `default` and `types` conditions all name one TypeScript source is published under its export key, like the bare-string form; any other condition object holding a TypeScript source fails `ConfigValidationError` before any pass, instead of a manifest that points at a file the build never writes
- A literal `./dist/foo.js` export or `bin` target, including an executable entry, points at the emitted file
- A literal export or `bin` target that names no emitted file warns `exports-pattern-unmatched`
- Every own source file in the declaration program is reported

### Bug Fixes

- `bundledPackages` naming a workspace sibling now inlines the sibling's built declarations, as it does a registry package's, instead of failing with `tsgo did not generate a declaration file`; an unbuilt sibling fails `ConfigValidationError` before any pass, naming it and the `dependsOn: ["^build"]` its consumer needs [#1249][#1249]
- A `*` pattern over build sources, a `*` key over a literal build source, and a condition object naming the executable fail with `ConfigValidationError` instead of producing a wrong manifest [#1295][#1295]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/changesets | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/config-file | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/files | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.30.1 | 0.31.0 |
| @effected/package-json | dependency | updated | 0.30.0 | 0.31.0 |
| @effected/tsconfig-json | dependency | updated | 0.20.1 | 0.20.2 |
| @effected/walker | dependency | updated | 0.25.1 | 0.26.0 |
| @effected/workspaces | dependency | updated | 0.43.0 | 0.44.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1249]: https://github.com/spencerbeggs/effected/pull/1249

[#1295]: https://github.com/spencerbeggs/effected/pull/1295
