---
"@effected/files": patch
---

## Documentation

* `AtomicFile.write` states up front that parent directories are not created, and that every failure is a `PlatformError` to branch on by `reason._tag`
* `AtomicFile.readText` states that every failure is a `PlatformError`: `NotFound`, `InvalidData` or a confined read's `PermissionDenied`
