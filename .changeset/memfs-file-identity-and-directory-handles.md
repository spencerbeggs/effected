---
"@effected/memfs": minor
---

## Breaking Changes

### `dev` and `ino` are required on stats

`MemoryFileSystemPortStats` and `MemoryFileSystemVolumeStat` have the required fields `dev` and `ino`.

**Migration:** code that builds either type by hand, such as a test double for a port, must add both.

### A directory opens for reading

`open` of a directory with flag `r` now succeeds, as on a real filesystem, where it failed `EISDIR` before. `stat` and `sync` work on the handle. A read of it fails `EISDIR`, a write `EBADF` and a truncate `EINVAL`. A flag that asks to write still fails `EISDIR` at `open`.

`fs.stream` of a directory still fails, and its error now names the method `readAlloc` rather than `open`.

**Migration:** code or tests that expected the `open` itself to fail must expect the failure from the first read instead.

## Features

- `stat`, the inspection view and the ports report the same `dev` and `ino`. Equal values mean the same entry: it keeps its `ino` across a rename or a write, hard links share it, and a volume never reuses one
