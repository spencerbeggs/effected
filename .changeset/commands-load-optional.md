---
"@effected/commands": minor
---

## Features

### Load an optional dependency with `ModuleResolution.loadOptional`

`ModuleResolution.loadOptional(specifier, { from, esm })`, from `@effected/commands/node-sync`, loads a package the program works without, such as a native SDK in `optionalDependencies`. It answers the module namespace, or `Option.none()` when the package is not installed.

```ts
const sdk = yield* ModuleResolution.loadOptional("@acme/scanner", {
  from: import.meta.url,
  esm: import.meta.resolve,
});
```

* An installed package that does not load fails with `ModuleLoadError`. Its `reason` is `"unresolvable"` or `"loadFailed"`, and its `code` is the thrown error's code, such as `ERR_DLOPEN_FAILED`. A missing module that the package itself imports is `"loadFailed"`, not "not installed".
* The error's message holds none of the module's own text, which may name install paths. `Redacted.value(error.underlying)` reads what was thrown.

## Bug Fixes

* The dynamic import in `ModuleResolution.load` is marked `webpackIgnore`, so a webpack build leaves it to run as written.
