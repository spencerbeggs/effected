---
"@effected/files": minor
---

## Features

### `isConfinementRefusal`

`AtomicFile.isConfinementRefusal(error)` answers whether a `PlatformError` is a `confineTo` refusal, and each of the six step errors (`AtomicFileWriteError`, `AtomicFileReadError`, `AtomicFileCreateError`, `AtomicFileBytesError`, `AtomicFileLockError` and `AtomicFileStepError`) carries an `isConfinementRefusal` getter that answers it for its own `cause`. A caller no longer matches `operation` or `module` text by hand.

## Bug Fixes

* `AtomicFile.withLock` judges a lock file holding a `{ pid, at }` record with no `token`, as another tool writes it, by its process id and age instead of its modification time. A dead holder's lock is taken over, and a live one is respected. An `at` written in seconds is read as seconds. A record with no `host` is probed on this host, so a holder on another host that shares the directory must record its `host`.
