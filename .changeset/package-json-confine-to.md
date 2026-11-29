---
"@effected/package-json": minor
---

## Features

`PackageJsonFile`'s write options accept `confineTo`, a directory the written file must stay inside, applied as `AtomicFile.write` applies it. A refused write fails with `PackageJsonWriteError`, carrying the `PermissionDenied` `PlatformError` as its `cause`.

Under `confineTo`, missing parent directories are created with `AtomicFile.makeParents`, and the root itself must exist: an absent root fails `NotFound` instead of being created. Without `confineTo`, writes behave as before.
