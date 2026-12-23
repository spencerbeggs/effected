---
"@effected/engine": minor
---

## Breaking Changes

### Library error types are no longer re-exported

* `@effected/engine/schema` no longer exports `CanonicalJsonError`, `InstanceValidatorError`, `SchemaConversionError`, `SchemaFileReadError`, `SchemaFileWriteError`, `SchemaValidatorError` or `UndeclaredAnnotationKeyError`
* `@effected/engine/build` no longer exports `AppendError`

**Migration:** import the schema error types from `@effected/schemastore` and `AppendError` from `@effected/jsonl`.

### `BuildWatch.target` declares `NotAnActionError` for an action only

**Migration:** delete a `NotAnActionError` handler on a `"package"` target, which no longer compiles and never ran.

## Bug Fixes

* An action build that cannot read or write the build journal logs a warning naming the file, where it logged only a debug line. The build's verdict is unaffected.
