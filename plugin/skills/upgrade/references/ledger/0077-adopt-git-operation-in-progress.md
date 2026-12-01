---
id: "0077"
title: "@effected/git: Git.operationInProgress reads only the operation in progress, and ignoreSubmodules chooses how workTreeState and unstagedChanges see submodules"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.37.0"
detect: ["MERGE_HEAD|CHERRY_PICK_HEAD|REVERT_HEAD|rebase-merge|BISECT_LOG", "ignore-submodules", "workTreeState", "unstagedChanges"]
closes: ["#1490", "#1491"]
changesets: ["git-ignore-submodules-operation"]
---

Find code that does this work by hand and replace it.

- `Git.operationInProgress(cwd)` answers `Option<WorkTreeOperation>`: `"merge"`, `"rebase"`, `"cherry-pick"`, `"revert"` or `"bisect"`, read exactly as `workTreeState`'s `operation` (entry 0074) but without running `git status`. Replace a check that stat-ed `MERGE_HEAD`, `rebase-merge` or `CHERRY_PICK_HEAD` under the git dir yourself, or ran the whole `workTreeState` only for its `operation`. `WorkTreeOperation` names the union.
- `workTreeState(cwd, { ignoreSubmodules })` and `unstagedChanges(cwd, { relative, ignoreSubmodules })` take a `GitIgnoreSubmodules` (`"none" | "untracked" | "dirty" | "all"`), passed as `--ignore-submodules=<value>`. Unset leaves it to the repository's config, as before. Replace a raw `git status --ignore-submodules` spawn, or a filter that dropped submodule paths from the answer afterwards.
- Under untrusted run options, `"none"` and `"untracked"` are raised to `"dirty"`, so a hostile submodule's work tree is never read. `"dirty"` and `"all"` pass through. Do not rely on a submodule's untracked or modified content showing up in an untrusted read.
- `GitCommand.statePaths` and `GitCommand.rootRefs` expose the argv these reads use, for a caller building its own invocation.

Check the option and the union against the installed `.d.ts`.
