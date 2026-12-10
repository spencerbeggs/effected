---
"@effected/lockfiles": patch
---

## Maintenance

* `LockfileFormat` reads each format's lockfile filenames from `PackageManagerLockfile.filenames` in `@effected/npm` instead of keeping its own copy. Detection and the names it answers are unchanged.
