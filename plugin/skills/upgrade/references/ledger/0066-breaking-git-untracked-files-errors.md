---
id: "0066"
title: "@effected/git: untrackedFiles no longer declares UnknownRefError"
kind: breaking
shows: typed
applies:
  "@effected/git": ">=0.36.0"
detect: ["untrackedFiles", "UnknownRefError"]
changesets: ["plain-remotes-parse"]
---

`Git.untrackedFiles` names no ref, so its error union is now `GitCommandError | NotARepositoryError`. Before, an unknown-ref phrase that happened to appear in git's stderr could surface as `UnknownRefError`; it now fails `GitCommandError` like any other failure. `ignoredFiles` has the same union.

- Find a `catchTag("UnknownRefError", ...)` or a `UnknownRefError` branch of a `catchTags` on an `untrackedFiles` call. The compiler now rejects it; delete it, since nothing raises it there.
- An exhaustive match over the member's error union loses that case.

Check the member's error union against the installed `.d.ts`.
