---
id: "0063"
title: "@effected/git: GitCommand.lsFiles runs ls-files --stage -v, so each entry starts with a status tag, and LsFilesEntry gains skipWorktree and assumeUnchanged"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.36.0"
detect: ["GitCommand\\.lsFiles", "LsFilesEntry", "ls-files.*--stage"]
changesets: ["plain-remotes-parse"]
---

`GitCommand.lsFiles(pathspec)` now builds `git ls-files --stage -v -z [-- <pathspec>...]`. With `-v` git prefixes each NUL-terminated entry with a one-letter tag and a space (`H`, `S` for skip-worktree, `M` for unmerged, lower case when marked assume-unchanged), before the mode, oid and stage. The compiler sees nothing.

- Find code that spawns `GitCommand.lsFiles(...)` itself and parses the output, or asserts its argv. Read the tag before the mode, or switch to the `Git.lsFiles` member, which parses it for you. A test that pinned the old argv fails until it adds `-v`.
- `LsFilesEntry` gains `skipWorktree` and `assumeUnchanged`, both defaulting to `false` in the constructor, so `LsFilesEntry.make({ mode, oid, stage, path })` still compiles. An encoded entry (a JSON snapshot, a cached result) now carries both fields: refresh a stored snapshot, and drop code that read `git ls-files -v` separately to find skip-worktree paths.

Check the argv and the entry's fields against the installed `.d.ts`.
