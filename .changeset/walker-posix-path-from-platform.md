---
"@effected/walker": minor
---

## Breaking Changes

### `PosixPath.relative` throws on a Windows absolute path

A drive-letter path with a separator, or a UNC path, used to be read as one relative name and returned a broken path. It now throws.

**Migration:** convert a platform path with `PosixPath.fromPlatform` first, and ask the `Path` service for a relative path between platform paths.

## Features

* `PosixPath.fromPlatform(path, sep)` converts a platform path (separator `"/"` or `"\\"`) to a POSIX path

Closes #1567.
