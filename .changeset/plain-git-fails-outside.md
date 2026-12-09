---
"@effected/git": minor
---

## Breaking Changes

### Outside a repository, every repository-bound member fails `NotARepositoryError`

Outside a git repository, `Git`'s diff reads (`changedFiles`, `nameStatus`, `unstagedChanges`, `stagedChanges`, `workingChanges`), its config writes with no `file` (`configSet`, `configAdd`, `configUnset`, `configRemoveSection`, `configRenameSection`) and `configGet` / `configList` at scope `"local"` or `"worktree"` now fail `NotARepositoryError { cwd }`, like every other repository-bound member. Before, they failed `GitCommandError` (`kind: "failed"`, exit 129 for the diffs, 128 for config), because git words its answer differently there.

A caller that recovered from a non-repository with `catchTag("GitCommandError")` around these members should catch `NotARepositoryError` instead. A caller that already catches `NotARepositoryError` now gets the case it expected.

When `stagedChanges` fails with exit 129 it runs one more `git rev-parse --absolute-git-dir` to tell "no repository" from a usage error. A successful call spawns nothing more.

## Features

### `lsRemote` can report symbolic refs

`Git.lsRemote(cwd, remote, { symref: true })` passes `--symref`, and a listed entry that is a symbolic ref carries the ref it points at in the new optional `symref` field of `LsRemoteEntry`. One listing of `HEAD` then answers both which branch the remote's `HEAD` names and its object id, whose length gives the repository's object format. `GitCommand.lsRemote` takes the same flag as a fifth argument.

### Test doubles for a directory outside a repository

`Git.makeNotARepository(overrides?)` and `Git.layerNotARepository(overrides?)` are doubles of the service run in a directory that is not inside a git repository. Each member fails or answers as `Git.layer` does there, with the same error class and field values, so a test of code that must cope outside a repository takes the error path the live layer takes. `Git.layerTest` stays the double whose unstubbed members die; this one fails the way real git does.

* Members that need a repository (`repoRoot`, `commonDir`, `gitDir`, `status`, `revParse`, `log`, the fetch, push and pull members and the whole mutating tier) fail with `NotARepositoryError` naming the `cwd` the call was given
* The change reads (`changedFiles`, `nameStatus`, `unstagedChanges`, `stagedChanges`, `workingChanges`), the config writes with no `file` and a `"local"` or `"worktree"` config read fail with `NotARepositoryError` too
* `treeIdentity` answers `Option.none()`
* A member whose live answer depends on more than the directory (`version`, `raw`, `init`, `clone`, a merged config read and the rest) dies, naming itself and what its answer depends on, so a test never reads a made-up answer; pass an override to stub it

```ts
import { Git, NotARepositoryError } from "@effected/git";
import { Effect } from "effect";

const outside = Git.makeNotARepository();
const error = Effect.flip(outside.repoRoot("/tmp/plain"));
// fails with NotARepositoryError { cwd: "/tmp/plain" }, as Git.layer does
```

Closes #1623.
