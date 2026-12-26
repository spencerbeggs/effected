---
"@effected/engine": minor
---

## Breaking Changes

### `DocumentDiff` is now `DocumentLineDiff`

The schema class exported from `@effected/engine/schema` as `DocumentDiff` is now `DocumentLineDiff`, its schema identifier included. Its fields are unchanged.

**Migration:** rename the import.

### `BuildRun.run` fails with `BuildConfigError`

The error for a structurally invalid build config in the `BuildRun.run` error channel is now `BuildConfigError`, renamed from `ConfigValidationError` in `@effected/bundler`.

**Migration:** change `Effect.catchTag("ConfigValidationError", ...)`, and any other match on that tag, to `"BuildConfigError"`.
