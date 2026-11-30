---
"@effected/schemastore": minor
"@effected/engine": minor
"@effected/plugin": minor
---

## Features

### Name each keyword a schema change touches

`DocumentDiff.changes(existing, next)` lists every keyword-level difference between two schema documents. Each `KeywordChange` gives the JSON pointer (`path`), the `keyword`, its `kind` (`annotation` or `contract`), the `change` (`added`, `removed` or `changed`) and, for a declared non-standard keyword, its `family`. It runs the same walk as `DocumentDiff.classify` and shares its keyword tables, so each entry's `kind` is how `classify` counts that difference. The list is capped (50 entries by default, set with `limit`), `total` counts every difference, and the walk stays linear in the size of the documents. `annotationEdits` lists every kind of annotation edit the walk found, past the cap too. `DocumentDiff.changesOfText(existing, next)` runs the same walk over two documents' JSON text and returns `Option.none()` when either side does not parse.

`KeywordFamilies.familyOf(key)` returns the declared family of a keyword as an `Option` of `KeywordFamily` (`vscode`, `taplo`, `tombi`, `intellij` or `ai`). `@effected/plugin` re-exports the `KeywordFamily` type.

### See what `effected schema` replaced

Each `SchemaReport` in the `--format=json` document and in the `schema_check` / `schema_build` MCP result now has an optional `changes` field. It is present when `change` is `annotations` or `contract` and both documents parse. The human report lists up to ten of those changes under each `written`, `would write` and `DRIFT` line (for example `removed description (annotation) at /properties/name/description`), then a count of the rest. A lost `title` or `description` is therefore named even when the drift policy writes it freely. Exit codes and verdicts are unchanged.
