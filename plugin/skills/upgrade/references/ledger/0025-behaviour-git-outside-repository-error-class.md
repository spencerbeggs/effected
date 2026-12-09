---
id: "0025"
title: "git: outside a repository the diff reads and config members fail NotARepositoryError, not GitCommandError"
kind: behaviour
shows: behavioural
applies:
  "@effected/git": ">=0.45.0"
detect: ["catchTags?\\(.*GitCommandError|\"GitCommandError\"|instanceof GitCommandError"]
exclude: ["*.md"]
changesets: ["plain-git-fails-outside"]
closes: []
---

In a directory that is not a git repository, these `Git` members now fail `NotARepositoryError` carrying the call's `cwd`, like every other member that needs a repository:

- the diff reads `changedFiles`, `nameStatus`, `unstagedChanges`, `stagedChanges` and `workingChanges`;
- the config writes with no `file`: `configSet`, `configAdd`, `configUnset`, `configRemoveSection`, `configRenameSection`;
- `configGet` and `configList` at scope `"local"` or `"worktree"`.

Before, they failed `GitCommandError` with `kind: "failed"` (exit 129 for the diffs, 128 for config), because git words its answer differently for them. Nothing fails to compile: both classes were already in each member's error type.

Read each match and keep only the ones that sit around one of the members above:

- **The code recovered from "not a repository" by catching `GitCommandError`** (a fallback to "no changes", a default config value): that handler no longer runs outside a repository. Catch `NotARepositoryError` there, and keep the `GitCommandError` handler only if it also covers a real git failure.
- **The code already caught `NotARepositoryError`** and the outside-a-repository case used to slip past it: it is now handled. Delete any second handler that existed to catch the stray `GitCommandError`.
- **A test asserts the error class** for one of these members outside a repository: update it, or replace its hand-built double with `Git.layerNotARepository`.

A match around `fetch`, `clone`, `lsRemote`, `push` or any member not listed needs no change: a remote that is not a repository is still a `GitCommandError`. Check each shape against the installed `.d.ts`.
