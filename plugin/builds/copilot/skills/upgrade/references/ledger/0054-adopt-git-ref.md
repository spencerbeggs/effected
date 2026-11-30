---
id: "0054"
title: "@effected/git: GitRef validates branch, tag and full ref names by git's rules, with no spawn, and its filters keep annotations in JSON Schema"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["check-ref-format", "refs/heads/", "makeFilter"]
changesets: ["plain-remotes-parse"]
---

`GitRef.isBranchName`, `isTagName` and `isRefName` (with `{ allowOneLevel? }`) check a name by git's own refs rules, and `branchNameProblem`, `tagNameProblem` and `refNameProblem` answer the first rule broken as an `Option` of a closed `GitRefProblem` union, with `GitRef.describe` for a message. `GitRef.BranchName` and `GitRef.TagName` are checked string schemas for a config field. Find code that spawned `git check-ref-format`, or validated a branch from config with a hand-written regex, and replace it.

The same rules ship as reusable filters, `GitRef.branchNameCheck` and `GitRef.tagNameCheck`, for a field that needs its own annotations or other checks: `Schema.String.annotate({ title, description, examples }).check(GitRef.branchNameCheck)`. Annotations survive into `Schema.toJsonSchemaDocument` output in either order, and `.annotate` on `GitRef.BranchName` keeps them too, because each filter declares the "constraint omitted" JSON Schema fragment (`toJsonSchema: () => [{}, true]`). A hand-written `makeFilter` with no `toJsonSchema` drops every annotation placed on it from the generated document; if your config schema wrapped a branch rule that way, switch to these filters and check the document gained the annotations.

Check the problem names against the installed `.d.ts`.
