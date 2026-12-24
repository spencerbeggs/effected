---
"@effected/files": patch
---

## Bug Fixes

- `AtomicFile.withLock` under `confineTo` no longer changes a file outside the root when a directory above the lock becomes a link after the lock path was checked. The check now runs again on each look at a held lock and before each refresh, rename, link and remove. While the lock is being taken a refusal fails `AtomicFileLockError` with `operation: "confine"`. A refused refresh or release does nothing: the effect's result stands, and the lock file stays where its directory went until it is stale
- `AtomicFile.withLock` rejects a `mode` that is not permission bits as a defect whether or not the lock is held. A held lock used to hide it behind `AtomicFileLockBusyError`
