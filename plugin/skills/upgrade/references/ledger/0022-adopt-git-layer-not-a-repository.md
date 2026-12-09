---
id: "0022"
title: "git: test code outside a repository with Git.layerNotARepository"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.45.0"
detect: ["NotARepositoryError"]
exclude: ["*.md", "src/**", "packages/*/src/**"]
changesets: ["plain-git-fails-outside"]
closes: [1623]
---

A test of code that must behave sensibly outside a git repository no longer stubs `repoRoot`, `commonDir` and the rest by hand. `Git.layerNotARepository(overrides?)` (and `Git.makeNotARepository`) is a double whose members fail the way the live layer does in a directory that is not a repository, each error carrying the call's own `cwd`.

For each test that hand-builds a "not a repository" `Git`:

- Replace the stubs with `Git.layerNotARepository()`. Pass `overrides` for the one member the test wants to answer differently.
- Every member that needs a repository fails `NotARepositoryError`, the diff reads and the config members included, so one `catchTag("NotARepositoryError")` in the code under test covers them all.
- A member whose live answer depends on more than the directory (`clone`, `init`, `version`, `raw`, a global config read) dies naming itself. Stub it through `overrides` when the test reaches it.

Check each shape against the installed `.d.ts`.
