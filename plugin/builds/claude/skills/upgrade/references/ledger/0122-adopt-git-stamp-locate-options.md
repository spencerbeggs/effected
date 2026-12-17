---
id: "0122"
title: "git: Git.stamp takes GitLocateOptions, so a hook can stamp the repository it located instead of the one GIT_DIR names"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.49.0"
detect: ["ignoreRepositoryEnv"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quick-git-stamp-takes-locate"]
closes: [1729]
---

`Git.stamp(cwd, options?)` in `@effected/git` now takes the same `GitLocateOptions` as `Git.gitDir` and `Git.treeIdentity`. Nothing breaks if you keep calling `Git.stamp(cwd)`.

- **Inside a git hook, or wherever you located the repository with `{ ignoreRepositoryEnv: true }`**, pass the same options to the stamp: `Git.stamp(cwd, { ignoreRepositoryEnv: true })`. Without them an inherited `GIT_DIR` stamps the hook's repository rather than the one you located, and an inherited `GIT_INDEX_FILE` chooses the index.
- **Where you hand-rolled a stamp** (`Git.gitDir` with the option, then a `stat` of the index) so that it stamps the repository you located, replace it with the one call.

The search lists every use of `ignoreRepositoryEnv`, so its hits are candidates: look for a `stamp` or a hand-built stamp beside the locating call. Check the shape against the installed `.d.ts`.
