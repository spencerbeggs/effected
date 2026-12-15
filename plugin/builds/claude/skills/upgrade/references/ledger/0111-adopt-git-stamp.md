---
id: "0111"
title: "git: Git.stamp answers a GitStamp of HEAD and the index for a cache key, replacing a stat of .git/index plus a separate HEAD read"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.48.0"
detect: ["\\.git/index([^.]|$)", "\"\\.git\", \"index\""]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["swift-stamps-key-caches"]
closes: [1696]
---

`Git.stamp(cwd)` in `@effected/git` answers a `GitStamp`, a cheap stamp of a checkout's `HEAD` and index for a cache key. Nothing breaks if you keep your own.

- **Fields**: `head` is the object id `HEAD` resolves to (absent on an unborn branch), `ref` the full refname `HEAD` points at (absent when detached), and `index` a `GitIndexStamp` of the checkout's own index file, with modification time, size and inode (absent when nothing was ever staged). It finds the index through git, so a linked worktree's index is the right one.
- **Where code stats `.git/index` and reads `HEAD` separately** to decide whether a cached result is stale, replace both with one `Git.stamp`. Compare two stamps with `Equal.equals`, or key a `Map` by `stamp.key`.
- It moves on a commit, amend, reset, checkout, merge, rebase step and anything that writes the index. It does not see an unstaged edit, an untracked file, a config change or another ref; pair it with `Git.workTreeState` when those matter. It needs git 2.31 or later.

Check each shape against the installed `.d.ts`.
