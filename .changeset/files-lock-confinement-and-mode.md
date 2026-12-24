---
"@effected/files": patch
---

## Bug Fixes

- `AtomicFile.withLock` under `confineTo` no longer changes a file outside the root when a directory above the lock becomes a link after the lock path was checked. The check now runs again on each look at a held lock and before each refresh, rename, link and remove. While the lock is being taken a refusal fails `AtomicFileLockError` with `operation: "confine"`. A refused refresh or release does nothing: the effect's result stands, and the lock file stays where its directory went until it is stale
- `AtomicFile.update` under `confineTo` no longer deletes another holder's lock, or creates its own, outside the root when a directory above the lock becomes a link during the update. The lock path is checked again before each attempt to create the lock and before its removal. A refused attempt fails `AtomicFileStepError` with `operation: "lock"`; a refused removal leaves the lock file where its directory went. An `update` trace no longer holds an `effected.files.AtomicFile.checkConfined` child span
- `AtomicFile.withLock` no longer deletes a running holder's lock record when it captured that lock during a stale takeover and could not link it back. The call fails `AtomicFileLockError` and keeps the record as `<lock>.<token>.stale`. It used to remove the record, and could then take the lock while that holder ran
- `AtomicFile.withLock` rejects a `mode` that is not permission bits as a defect whether or not the lock is held. A held lock used to hide it behind `AtomicFileLockBusyError`
