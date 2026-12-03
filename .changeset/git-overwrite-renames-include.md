---
"@effected/git": minor
---

## Features

- `Git.wouldOverwrite(cwd, ref)` lists every path a move to `ref` would clobber, each tagged `modified`, `untracked`, `ignored`, `kind-change`, `fold-collision` or `unreadable`, reading through links with `lstat` and asking the volume itself about case and Unicode folding (#1530).
- `Git.workTreePatch` takes `include` and `exclude` pathspec roots, matched literally (#1530).
- `renames?: boolean` on `changedFiles`, `nameStatus`, the staged, unstaged and working change reads, and `log` passes `--find-renames` or `--no-renames`; left out, `diff.renames` decides. `log` refuses `renames: false` with `follow: true`, which git cannot honour (#1530).
- `GitFixture.makeRemote(dir, files, { network: true })` from `@effected/git/testing` answers a `NetworkRemote` whose `networkUrl` strict untrusted mode accepts, served by a fixture-owned `globalConfig`; `GitFixture.layerWith(options)` provides the run options as a layer (#1515).

## Bug Fixes

`sparseCheckoutList` reads `core.sparseCheckoutCone` as git reads a boolean, through the new `GitCommand.configGetBool`: a bare key or a spelling such as `yes` or `2` is cone mode, where a bare key used to read as pattern mode.
