---
"@effected/config-file": minor
---

## Features

`ConfigFileOptions` accepts `confineTo`, a directory that every file written by `write`, `save` and `update` must stay inside, applied as `AtomicFile.write` applies it. A refused write fails with `ConfigFileWriteError`, carrying the `PermissionDenied` `PlatformError` as its `cause`. Reads are not confined.

Under `confineTo`, `save` and `update` create missing parent directories with `AtomicFile.makeParents`, and the root itself must exist: an absent root fails `NotFound` instead of being created. Without `confineTo`, writes behave as before.
