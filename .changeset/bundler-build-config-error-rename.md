---
"@effected/bundler": minor
---

## Breaking Changes

### `ConfigValidationError` is now `BuildConfigError`

The error for a structurally invalid build config is renamed, including its `_tag` and `error.name`. A failed build's `issues.json` records `failure.name: "BuildConfigError"`.

**Migration:** rename the import, and change any match on the `"ConfigValidationError"` tag or name to `"BuildConfigError"`.

### The `JsxConfig` schema class is now `JsxBuildConfig`

The class exported from `@effected/bundler` is renamed, its schema identifier included. The `jsx` config keys are unchanged.

**Migration:** rename the import.
