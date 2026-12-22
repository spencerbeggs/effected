---
"@effected/git": minor
---

## Features

- `Git.isAncestor(cwd, a, b)` says whether one commit is contained in another, which is whether moving the first to the second is a fast-forward
- `Git.upstreamOf(cwd, branch)` gives any local branch's upstream without checking the branch out: the remote, its tracking ref, whether that ref is gone, and the ahead and behind counts. A branch with no upstream is `Option.none()`
- `BranchUpstream`, `GitCommand.isAncestor` and `GitCommand.upstreamOf` are exported beside them

## Documentation

- The API docs name every member that pins the `ext::` and `fd::` transports, reports `GitCommandError.access` or fails with `UnmergedPathsError`
