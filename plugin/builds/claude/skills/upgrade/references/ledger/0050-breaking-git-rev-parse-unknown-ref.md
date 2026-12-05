---
id: "0050"
title: "Git.revParse fails a name git cannot resolve with UnknownRefError"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.43.0"
detect:
  - "revParse\\("
exclude:
  - "*.md"
closes: [1581]
changesets: ["git-unknown-ref-conflict-marker"]
---

`Git.revParse` failed with a generic `GitCommandError` for a name that did not resolve. It now fails with `UnknownRefError` for every name git cannot resolve to exactly one object: a ref that does not exist, a path missing at a ref (`HEAD:no-such-file`) and a peel the object cannot satisfy (`<ref>^{tag}` on a commit). `UnknownRefError` was already in the member's declared error union, so the compiler reports nothing.

- Where the search finds a `revParse` call whose recovery matches `GitCommandError` to mean "no such ref" (a `catchTag`, a `_tag` comparison, a test on the stderr text), match `UnknownRefError` instead. The old arm no longer runs for a missing ref, so a fallback behind it is silently skipped.
- A handler that catches `GitCommandError` to report a real git failure keeps doing that; other failures still arrive as `GitCommandError`.
- A scripted git test that answers `rev-parse --verify` with `fatal: Needed a single revision` now sees `UnknownRefError`.

Check the member's error union in the installed package's `.d.ts`.
