---
"@effected/engine": minor
---

## Features

* `./build` re-exports `AppendError` and `./schema` re-exports `CanonicalJsonError`, `InstanceValidatorError`, `SchemaConversionError`, `SchemaFileReadError`, `SchemaFileWriteError`, `SchemaValidatorError` and `UndeclaredAnnotationKeyError`, the errors `BuildRun.run`, `SchemaRun.run` and `SchemaValidate.run` fail with, so a front end names them through the engine

## Bug Fixes

* An action build with `check` reads the build journal read-only, so a drift check no longer creates `.cache/effected/build.jsonl`
