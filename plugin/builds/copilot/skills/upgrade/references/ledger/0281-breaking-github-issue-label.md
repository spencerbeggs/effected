---
id: "0281"
title: "github: GitHubIssue.labelOption is GitHubIssue.label"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])labelOption([^A-Za-z0-9_]|$)"]
---

- `issues.labelOption(name)` is `issues.label(name)`. It still answers an `Option<GitHubIssue.Label>`, which was `LabelInfo`, `none` when the repository has no such label. There is no alias.
- Rename the key in a `GitHubIssue.makeTest` or `layerTest` override too.
- **The typecheck does not find the two names held in text.** The span `effected.github.GitHubIssue.labelOption` is `effected.github.GitHubIssue.label`, and the `operation` of the refusal of an empty name, `.` or `..` is `GitHubIssue.label`. The pattern finds both in a dashboard, an alert or a test kept in this repository. Change one kept elsewhere by hand.
- The request, the other errors and the answer are unchanged.
- A `labelOption` of your own or of another library matches too and needs no change.
