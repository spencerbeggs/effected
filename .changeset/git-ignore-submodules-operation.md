---
"@effected/git": minor
---

## Breaking Changes

`GitShape` gains two required members (it now has 99), so any hand-written implementation of the service shape must add them. Several behaviours also changed to match what git itself does:

* `WorkTreeState.operation` now reports the sequencer-only state and reftable pseudorefs, so a work tree that previously read as idle can report an operation in progress
* `canonicalCone` and `sparseCheckoutList` normalise `//`, a leading `/`, `.` and `..` the way git does; cone entries that relied on the raw spelling come back normalised
* `GitRemote.sameLocal` is `false` for a `~` path unless `home` is supplied
* `configGetAll` keeps empty values instead of dropping them

To migrate, add the two new members to any custom `GitShape`, pass `home` to the local remote options when you compare `~` paths, and re-check code that matched on the old `operation` or cone spellings.

## Features

### Operation in progress

* `Git.operationInProgress` and the `WorkTreeOperation` type report a merge, rebase, cherry-pick, revert or bisect in progress
* `GitIgnoreSubmodules` and an `ignoreSubmodules` option on `workTreeState` and `unstagedChanges`; in untrusted mode `none` and `untracked` are raised to `dirty`, so the option cannot reopen the descent the mode closes

### Remotes and submodule URLs

* `remoteUrl({ asWritten })` returns the URL as it is written in config
* `Gitmodules.resolveUrl` and `Git.submoduleUrlBase` resolve a relative submodule URL against its base as `git submodule init` does, answering none where git writes a nonsense URL (including `.\` and `..\`)
* `GitRemote.resolveLocalPath`, `GitRemoteResolveOptions` and a `home` option on the local options resolve a local remote path
* `GitCommand.statePaths` and `rootRefs` expose the state paths and root refs a command touches

## Documentation

* Documented how submodule descent works, what `submoduleUpdate` and `submoduleAdd` do over a populated path, and that `GitSpawn.command` leaves the `PATH` lookup to the spawner and cannot report which binary it chose
