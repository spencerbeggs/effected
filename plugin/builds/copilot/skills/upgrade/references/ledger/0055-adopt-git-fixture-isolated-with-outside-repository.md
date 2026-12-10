---
id: "0055"
title: "git: GitFixture.layerIsolatedWith and GitFixture.outsideRepository"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.46.0"
detect: ["Git\\.layerRunOptions\\(GitFixture\\.runOptionsWith", "mergeAll\\(GitFixture\\.layerIsolated", "GIT_CEILING_DIRECTORIES", "mkdtemp.*(norepo|no-repo|nogit|outside)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["firm-spawns-force-kill-sooner"]
closes: [1635]
---

`GitFixture` in `@effected/git/testing` adds two helpers that replace test setup written by hand. Nothing breaks if you adopt neither.

- **`GitFixture.layerIsolatedWith(options)`** is `GitFixture.layerIsolated` with run options of your own in the same layer: extra `env`, `config`, `timeout`, `forceKillAfter` or `untrusted`, plus the fixture's `allowProtocol` and `globalConfig`. A key the fixture sets itself keeps the fixture's value, so extra variables cannot undo the isolation. Use it where a test merges `GitFixture.layerIsolated` with `Git.layerRunOptions(...)` (`Layer.mergeAll` builds both from the same ambient run options and silently drops one of them), or provides `Git.layerRunOptions(GitFixture.runOptionsWith(...))` without the isolation.
- **`GitFixture.outsideRepository`** is a scoped effect that makes a plain directory outside any repository and answers its `root`, its `cwd` and the `runOptions` to pass to `Git.withRunOptions`. The run options set `GIT_CEILING_DIRECTORIES`, so git started in `cwd` never finds a repository above the temporary directory, wherever the test runs. Use it where a test makes its own temporary "not a repository" directory, which finds the checkout it runs in when the temporary directory sits inside one.

Check each shape against the installed `.d.ts`.
