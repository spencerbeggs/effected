---
"@effected/git": minor
---

## Features

### Forced-kill grace on every git spawn

* Every git process the package spawns now carries a five-second grace between the `SIGTERM` a stopped run sends and the `SIGKILL` that follows. A `git`, credential helper or hook that ignores `SIGTERM` no longer holds a timed-out or interrupted call open without limit. A command that sets its own `forceKillAfter` keeps it.
* `GitRunOptions.forceKillAfter` replaces the five-second default for the calls under a `Git.layerRunOptions` or `Git.withRunOptions` scope. The inner scope's value wins.

### Test fixtures

* `GitFixture.layerIsolatedWith(options)` is `GitFixture.layerIsolated` with run options of your own installed in the same layer: extra `env`, `config`, `timeout`, `forceKillAfter` or `untrusted`, and the fixture's `allowProtocol` and `globalConfig`. A key the fixture sets itself keeps the fixture's value, so extra variables cannot undo the isolation. Use it in place of `Layer.mergeAll(GitFixture.layerIsolated, Git.layerRunOptions(...))`, which builds both layers from the same ambient run options and silently drops one of them.
* `GitFixture.outsideRepository` is a scoped effect that makes a plain directory outside any repository and answers its `root`, its `cwd` and the `runOptions` to pass to `Git.withRunOptions`. The run options set `GIT_CEILING_DIRECTORIES`, so git started in `cwd` never finds a repository above the temporary directory, wherever it lives.
