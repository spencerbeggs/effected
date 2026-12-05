---
id: "0034"
title: "An untrusted-mode refusal's message names no repository path"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.42.0"
detect:
  - "untrusted mode(:| refuses repository config)"
  - "work-tree-moved|repository-config|repository-local-remote"
exclude:
  - "*.md"
closes: [1557]
changesets: ["git-objects-apply-untrusted"]
---

The `message` of a `GitCommandError` that untrusted mode raised (one whose `reason` is set) is now its `detail` alone. It no longer names a directory, and only tests or a run find this.

- The repository-config refusal used to end with `(in <cwd>)` after the key list; it now ends at the key list.
- The work-tree refusals used to quote the work tree git found, in `message` and in `detail`. Neither holds it now. Read the new `workTree` field, set with `reason: "work-tree-moved"`, or `cwd`.
- The search finds the handlers that branch on `reason` and the tests that match the message text. Fix each test that matches a path, or the `(in <cwd>)` suffix, in such a message, and any handler that shows or parses a path out of `message` or `detail`.
- The new `display` getter answers one line with no path, no argument value and none of git's stderr. Show it, not `message`, where the text reaches a model, a log or another user. `SigningFailedError` has a `display` too.
- An error git itself failed (no `reason`) keeps its `message`, working directory and stderr included.
