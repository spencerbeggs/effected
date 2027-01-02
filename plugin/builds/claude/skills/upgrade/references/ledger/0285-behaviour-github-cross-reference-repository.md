---
id: "0285"
title: "github: isCrossReferencedBy counts only a pull request of the issue's own repository"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])isCrossReferencedBy([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])issueCrossReferences([^A-Za-z0-9_]|$)", "CROSS_REFERENCED_EVENT"]
---

- `GitHubIssue.isCrossReferencedBy(issue, pr)` answers `true` only for the pull request `pr` of the repository in `Repo`. A pull request with the same number in any other repository that mentioned the issue used to answer `true`, so a guarded step was skipped by mistake. Expect that step to run now.
- Owner and name are compared without case, and a repository asked for by a name it had before a rename still matches.
- **Recorded replies and fixtures of `issueCrossReferences` need the repository.** Each pull request in `timelineItems.nodes[].source` carries `repository: { nameWithOwner: "owner/name" }`. A source without it is not a match, so a test that expects `true` gets `false`.
- To ask about a pull request of another repository, read the timeline with a document of your own.
- A test that replaces the whole service with `makeTest` or `layerTest` is unaffected.
- No pattern finds a reply kept in a JSON file under a name of your own.
