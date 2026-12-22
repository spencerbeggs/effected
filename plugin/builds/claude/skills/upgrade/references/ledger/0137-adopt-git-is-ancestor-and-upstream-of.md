---
id: "0137"
title: "git: Git.isAncestor and Git.upstreamOf answer ancestry and any branch's upstream"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.50.0"
detect: ["merge-base.*--is-ancestor", "upstream:(short|track)", "aheadBehind\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["git-ancestry-and-branch-upstream"]
closes: [1772]
---

- **Where you run `git merge-base --is-ancestor` yourself, or call `aheadBehind` only to learn whether one side is contained in the other**, use `git.isAncestor(cwd, a, b)`. A ref that does not resolve is an `UnknownRefError`, not `false`. In a shallow clone an ancestor behind the shallow boundary reads as `false`.
- **Where you read `branch.<name>.remote` and `branch.<name>.merge`, or format `%(upstream)` yourself, for a branch that is not checked out**, use `git.upstreamOf(cwd, branch)`. It answers a `BranchUpstream` with the remote, the tracking ref, `gone`, `ahead` and `behind`. Pass the short branch name: a full refname answers `Option.none()`.
- **Where a test double implements the whole `Git` service by hand**, add both members, or build it with `Git.makeTest`.

Check each shape against the installed `.d.ts`.
