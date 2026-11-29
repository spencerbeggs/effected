---
id: "0054"
title: "@effected/git: GitRef validates branch, tag and full ref names by git's rules, with no spawn"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["check-ref-format", "refs/heads/"]
changesets: ["plain-remotes-parse"]
---

`GitRef.isBranchName`, `isTagName` and `isRefName` (with `{ allowOneLevel? }`) check a name by git's own refs rules, and `branchNameProblem`, `tagNameProblem` and `refNameProblem` answer the first rule broken as an `Option` of a closed `GitRefProblem` union, with `GitRef.describe` for a message. `GitRef.BranchName` and `GitRef.TagName` are checked string schemas for a config field. Find code that spawned `git check-ref-format`, or validated a branch from config with a hand-written regex, and replace it.

Check the problem names against the installed `.d.ts`.
