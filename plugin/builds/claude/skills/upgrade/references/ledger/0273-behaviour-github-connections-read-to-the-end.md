---
id: "0273"
title: "github: linked issues, cross-references and a commit's pull requests are read past the first 50"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])(linkedIssues|isCrossReferencedBy)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])ChangelogInfo([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(issueCrossReferences|changelogInfo|associatedPullRequests|timelineItems|allLinked|manuallyLinked)([^A-Za-z0-9_]|$)"]
---

- `GitHubIssue.linkedIssues` answers every issue a pull request closes. It stopped at 50, and `userLinked` was wrong for an issue past the first 50 links made by hand.
- `GitHubIssue.isCrossReferencedBy` reads the issue's whole timeline, oldest first, and stops at the first match. It looked at the newest 50 references only, so an older one answered `false`.
- `ChangelogInfo.commit` credits the earliest-merged of all a commit's pull requests. It chose among the first 50.
- A list that fits in one page still costs one request. `linkedIssues` asks for up to 100 at once and `ChangelogInfo` for 50. A longer one is read again from its start, one request per 100.
- **Recorded replies and fixtures need `pageInfo`.** A reply without it fails with kind `"decode"`:

| Document | Where | Field |
| --- | --- | --- |
| `linkedIssues` | beside `nodes`, in `allLinked` and in `manuallyLinked` | `pageInfo: { hasNextPage: false }` |
| `issueCrossReferences` | beside `nodes`, in `timelineItems` | `pageInfo: { hasNextPage: false, endCursor: null }`; each `source` also needs its `repository` (entry 0285) |
| `changelogInfo` | beside `nodes`, in `associatedPullRequests` | `pageInfo: { hasNextPage: false }` |

- Two documents are new, and a fixture client needs them only for a list longer than one page: `linkedIssuesPages` and `changelogInfoPulls`.
- A test that compares the text of one of these queries, or its variables, must be recorded again.
- A test that replaces the whole service with `makeTest` or `layerTest` is unaffected.
- Delete a workaround that reads the rest of a long list by hand.
- No pattern finds a reply kept in a JSON file under a name of your own.
