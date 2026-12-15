---
"@effected/git": minor
---

## Features

### `Git.stamp`

`Git.stamp(cwd)` answers a `GitStamp`, a cheap stamp of a checkout's `HEAD` and index for a cache key. Two stamps of the same checkout that differ mean `HEAD` or the index moved between the reads; compare two with `Equal.equals`, or key a `Map` by `GitStamp.key`.

* `head` is the full object id `HEAD` resolves to, absent on an unborn branch
* `ref` is the full refname `HEAD` points at, set on an unborn branch too and absent when `HEAD` is detached
* `index` is a `GitIndexStamp` of this checkout's own index file (modification time, size, inode), absent when nothing was ever staged

It moves on a commit, amend, reset, checkout, merge, rebase step and anything that writes the index. It does not see an unstaged edit, an untracked file, a configuration change or another ref; pair it with `Git.workTreeState` when those matter. A rewrite that lands in the same millisecond with the same size and inode reads as unchanged. It needs git 2.31 or later.
