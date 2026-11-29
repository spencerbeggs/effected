---
"@effected/schemastore": minor
---

## Features

`SchemaWriteOptions` accepts `confineTo`, a directory the file `SchemaFile` writes must stay inside, applied as `AtomicFile.write` applies it. A refused write fails with `SchemaFileWriteError`, carrying the `PermissionDenied` `PlatformError` as its `cause`.

Under `confineTo`, missing parent directories are created with `AtomicFile.makeParents`, and the root itself must exist: an absent root fails `NotFound` instead of being created. The option governs the write only, so a target that needs no rewrite is reported `"unchanged"` without the check running, and `check` ignores it.
