---
"@effected/files": minor
---

## Features

### `AtomicFile.create`

Creates a file only if it does not exist, failing with `AtomicFileExistsError` when it does and `AtomicFileCreateError` for any other failure.

### `AtomicFile.withLock`

Runs an effect while holding a lock file, taking over a stale lock. It fails with `AtomicFileLockBusyError` when a live holder keeps the lock and `AtomicFileLockError` otherwise, and takes an `owner` option that identifies the holder.

### `AtomicFile.readBytes`

Reads a bounded number of bytes from a regular file. It fails with `AtomicFileBytesError`, or `AtomicFileNotRegularError` for a path that is not a regular file.

Closes #1560.
