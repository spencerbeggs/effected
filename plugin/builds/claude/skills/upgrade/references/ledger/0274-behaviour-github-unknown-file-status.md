---
id: "0274"
title: "github: a changed file or a comparison with an unknown status is a typed decode failure, not a defect"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])(changedFiles|listFiles)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])GitHubCommit([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(FileStatus|CommitFile|CommitComparison)([^A-Za-z0-9_]|$)"]
---

- `GitHubCommit.compare`, `GitHubCommit.changedFiles` and `PullRequest.listFiles` fail with a `GitHubError` of kind `"decode"` when GitHub reports a file status outside `GitHubCommit.FileStatus`. They used to die with a schema error that no `catchTag` saw. The `reason` quotes the status.
- `GitHubCommit.compare` fails the same way when the comparison itself has a `status` other than `diverged`, `ahead`, `behind` or `identical`.
- Code that handles `GitHubError` from these calls now handles this case too: check that a broad handler does not read it as "no files changed".
- Delete a `catchDefect`, `catchCause` or `sandbox` around these calls that was there only for this. No pattern looks for them, since they are common.
- A fixture or recorded reply with a made-up `status` fails in the error channel now. Use one of `added`, `removed`, `modified`, `renamed`, `copied`, `changed` or `unchanged`.
- `@effected/git` has a `changedFiles` of its own, which did not change: skip a match that calls it.
- No pattern finds `compare` on its own, since the word is common: look at each use of the service.
