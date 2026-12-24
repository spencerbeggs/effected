---
"@effected/github-actions": patch
---

## Performance

- `ActionCache.save` looks its key up before it archives the paths, so a key another job already saved answers `"exists"` after one request instead of after packing the whole tree. A failed lookup only means the paths are archived as before, and two jobs that finish at the same moment still both archive
- A `save` with no results backend configured fails `misconfigured` before it archives the paths, not after

## Other

- `"exists"` can now name an entry on the default branch, or a pull request's base branch, when a restore of the key would already hit it exactly. A save used to write a second copy on its own branch. Pass `save` the `CacheKey` the restore used, not its text, so a branch with an older entry of its own still gets the new one
- Every `save` makes one `GetCacheEntryDownloadURL` request first, so a test that asserts `TestActionCacheService`'s `calls()`, or arms `missNextLookups`, sees one lookup more
