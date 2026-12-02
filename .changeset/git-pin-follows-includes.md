---
"@effected/git": minor
---

## Features

### Pin mode follows include directives

Under `repositoryConfig: "pin"`, untrusted mode now follows `include` and `includeIf` directives instead of refusing them. It reads every included file whatever its condition, and pins the keys they set as if they were listed in the repository's own config.

A repository is refused only when an include cannot be followed:

* the includes form a cycle, or nest deeper than 10 levels
* the target is unreadable or is not a regular file
* the target sits inside any of the repository's work trees

Two further rules apply under `"pin"`. `core.sshCommand` is refused in the repository's config and in any included file, and `core.worktree` is refused in an included file. `repositoryConfig: "refuse"` behaves as before.

### New `GitCommand` constructors

* `GitCommand.configEntriesIn` lists the entries of one config file
* `GitCommand.includePathsIn` lists the include paths of one config file
* `GitCommand.submoduleEntriesInBlob` reads submodule settings from a `.gitmodules` blob
* `GitCommand.gitmodulesObjects` finds the `.gitmodules` objects in the index and HEAD

## Bug Fixes

* Under `reuse: "scope"`, the cache re-checks the `.gitmodules` content before reusing cached untrusted-mode overrides, so a changed `.gitmodules` is picked up
* Submodule discovery reads settings from the index or HEAD when the work-tree `.gitmodules` is absent, as git does, in both `"pin"` and `"refuse"` modes

Closes #1518.
