---
"@effected/bundler": minor
---

## Features

### Per-module declarations

The new `declarations` key under `[package.build]` chooses how the published `.d.ts` files are laid out:

- `"rollup"` (default): one `.d.ts` per entry
- `"modules"`: one `.d.ts` per source module, so a type that two entries reach is declared once

```toml
[package.build]
declarations = "modules"
```

Under `"modules"`:

- `bundle`, `bundledPackages` and `bundleNodeModules` are refused with `BuildConfigError`, as are two export keys over one source file and published types from a package that is not in `dependencies` or `peerDependencies`
- An entry that imports the package root by the package's own name no longer needs that name in `dtsExternals`
- `{@link}` references are checked against the finished API model, and a dead one is still reported as `ae-unresolved-link`. In a build that is already failing, `link-check-failed` warns that the links could not be checked

### Pure call marks

The new `pureCalls` key marks the calls a published module binds while it loads with `/* @__PURE__ */`, so a consumer's bundler can drop unused bindings. It takes `false` (default), `true`, or a table naming source modules to leave unmarked:

```toml
[package.build]
pureCalls = { exclude = ["src/Registry.ts"] }
```

A bound call made for a side effect, such as `export const registered = register(x)`, is dropped by a consumer that never reads the binding. List its module in `exclude`. An excluded path that matches no built module warns `pure-calls-exclude-unmatched`.

### Wildcard exports

A source wildcard in `exports` now builds one entry per matching file instead of being refused:

```json
{
  "exports": {
    ".": "./src/index.ts",
    "./*": "./src/*.ts",
    "./internal/*": null
  }
}
```

A wildcard takes only the files directly in its directory, `*` matches one or more characters, and a `null` target keeps a module private. Each matched file name must start with an uppercase letter. Hand-written export keys whose files differ only in case warn `exports-case-collision`.

With both new keys left at their defaults and no wildcard export, build output is unchanged.

### Library API

- The error channel of `buildEmittedManifest` now includes `PlatformError`, because it reads the source tree to expand wildcard exports
- `removeDeclarationMaps` accepts `{ dropComments: true }` to also remove each declaration file's `sourceMappingURL` line
