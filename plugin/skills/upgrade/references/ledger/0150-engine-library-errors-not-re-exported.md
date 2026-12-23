---
id: "0150"
title: "engine: the schemastore and jsonl error types are no longer re-exported"
kind: breaking
shows: typed
applies:
  "@effected/engine": ">=0.29.0"
detect: ["CanonicalJsonError", "InstanceValidatorError", "SchemaConversionError", "SchemaFile(Read|Write)Error", "SchemaValidatorError", "UndeclaredAnnotationKeyError", "AppendError", "NotAnActionError"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["engine-drop-error-re-exports"]
closes: [1592]
---

- **Where you import a schema library error type** (`SchemaConversionError`, `SchemaFileReadError` and the like) from `@effected/engine/schema`, import it from `@effected/schemastore`.
- **Where you import `AppendError`** from `@effected/engine/build`, import it from `@effected/jsonl`.
- **Where you handle `NotAnActionError` on a `BuildWatch.target` of kind `"package"`**, delete the handler: only an action's target raises it.

Check each shape against the installed `.d.ts`.
