---
"@effected/cli": minor
---

## Breaking Changes

### Schema command failures have their own errors and exit codes

* A schema that cannot become a document (it does not convert, carries an undeclared annotation key, or generates something that is not JSON or nests too deeply) now exits `2` with `SchemaConfigError`. It exited `3` before.
* A file or validation-engine failure still exits `3`, now as `SchemaRunError`
* `SchemaExecuteError` and `SchemaValidateError` no longer include the `@effected/schemastore` errors or `PlatformError`
* A package build whose build journal refuses a line now fails with `PackageRunError`, still exit `3`, and `PackageCommandError` no longer includes the journal errors or `NotAnActionError`

**Migration:** scripts that read exit `3` as any schema failure must also handle `2`. Code that matched the removed error tags should match `SchemaConfigError`, `SchemaRunError` or `PackageRunError`.

## Bug Fixes

* A failed schema command prints the cause after the failure's message
