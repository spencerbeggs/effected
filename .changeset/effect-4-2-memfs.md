---
"@effected/memfs": minor
---

## Breaking Changes

Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Directory removal and ENOTEMPTY follow the node adapter

The node adapter changed with Effect 4.2.0, and the volume follows it, as every errno-backed failure does:

* `remove` of a directory without `recursive` now removes an empty directory (with or without `force`, or a trailing slash) instead of failing `Unknown` with `ERR_FS_EISDIR`. A non-empty directory fails `DirectoryNotEmpty` with `ENOTEMPTY`, and a `.` leaf on a directory fails `Unknown` with `EINVAL` (a `..` leaf fails `DirectoryNotEmpty` with `ENOTEMPTY`, as on Linux).
* `ENOTEMPTY` maps to the new `DirectoryNotEmpty` tag everywhere, so renaming a directory onto a non-empty one fails `DirectoryNotEmpty`, not `Unknown`.

Code that matched `Unknown` or `ERR_FS_EISDIR` for these cases, or relied on `remove` refusing an empty directory, sees the new shape against the volume and against the real disk alike.

### The recorder reads a glob's PathFilter input

`FileSystem.glob` takes a `PathFilter.Input`. A recorded `glob` call's `paths` now holds the input's pattern strings (the input itself when it is a string, the strings of an array input, none for a built `PathFilter`) and then `options.root` when given.
