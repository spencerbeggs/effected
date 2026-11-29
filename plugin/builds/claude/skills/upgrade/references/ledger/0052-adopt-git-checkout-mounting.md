---
id: "0052"
title: "@effected/git: clone, workTreeState, aheadBehind, submoduleState, mergeFastForward, info/exclude and sparse-checkout reads, and GitCommandError.access"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["\"clone\"", "--ff-only", "--porcelain", "--left-right", "info/exclude", "sparse-checkout", "Authentication failed|Could not resolve host|Repository not found"]
changesets: ["plain-remotes-parse"]
---

`Git` gained the members a tool needs to mount one repository inside another and decide whether a checkout is safe to move. Find hand-spawned `git` for any of these, or several `Git` reads stitched into one decision, and replace them.

- `clone(cwd, { url, directory, depth?, branch?, noCheckout?, sparse?, filter? })`; `submoduleAdd` takes `branch` and `name`.
- `workTreeState(cwd)` answers branch, `HEAD`, the upstream with its ahead and behind counts (or `gone: true`), and whether anything is staged, unstaged, conflicted or untracked, in one process. Replace a `currentBranch` + `upstream` + `status` sequence at a decision point with it. `aheadBehind(cwd, left, right)` counts a divergence between any two refs.
- `mergeFastForward(cwd, ref)` runs `git merge --ff-only` with no fetch and fails `FastForwardRefusedError` (`histories: "diverged"` or `"unrelated"`, the second being a shallow checkout re-fetched with a depth). Replace a `pull({ ffOnly: true })` that existed only to avoid a second fetch.
- `submoduleState(cwd, path)` answers one registered submodule's entry, recorded gitlink, checkout `HEAD` and `+`/`-`/`U` state as an `Option`. `sparseCheckoutList(cwd)` answers the sparse-checkout state, off being `{ enabled: false, cone: false, patterns: [] }`. `infoExcludeList(cwd)` and `infoExcludeAdd(cwd, pattern)` read and idempotently extend the checkout's real `info/exclude` (the common directory's in a linked worktree), atomically. These three need `FileSystem` and `Path` in `R`.
- The network members (`clone`, the fetch members, `lsRemote`, `submoduleAdd`, `submoduleUpdate`) set `GitCommandError.access` to `"authentication"`, `"not-found"` or `"unreachable"` when git's stderr says so, and never prompt for credentials. Replace stderr matching on `Authentication failed`, `Could not resolve host` or `Repository not found` with it. A TLS failure carries no `access`: it stays a visible error.

Check the members against the installed `.d.ts`.
