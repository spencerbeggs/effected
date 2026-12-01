---
"@effected/files": minor
---

## Breaking Changes

`AtomicFile.update` now fails with `AtomicFileStepError` instead of a bare `PlatformError`. The error carries an `operation` of `lock`, `read` or `write`, so a handler can tell which step failed. A non-lock entry sitting at the lock path now fails at once with `AtomicFileLockConflictError` rather than being waited on.

To migrate, catch `AtomicFileStepError` where you caught `PlatformError` from `update`, and handle `AtomicFileLockConflictError` for the lock-path case.

## Features

* New `AtomicFileUpdateExistingOptions` and `AtomicFileUpdateCreateOptions` types describe the two shapes of `update` options

## Documentation

* The TSDoc now states that `AtomicFile` never breaks a stale lock
