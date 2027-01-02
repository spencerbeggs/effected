---
id: "0299"
title: "github: linkedIssues and isCrossReferencedBy pass over a null node, where they failed the decode"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])(linkedIssues|isCrossReferencedBy)([^A-Za-z0-9_]|$)"]
---

GitHub can answer `null` for an issue or a timeline entry. One such `null` failed the whole call with a `GitHubGraphQLError` of kind `"decode"`.

- `GitHubIssue.linkedIssues` now answers the other issues and leaves that one out. Where code must know that the list is complete, this call no longer fails to tell it.
- `GitHubIssue.isCrossReferencedBy` now answers from the other entries. A reference in an entry that is `null` is not found, so the answer can be `false`.
- Delete a handler for kind `"decode"` that only guarded against this. One that means "the answer could not be read" still has a use.
- An answer that also carries `errors` still fails the call, as before.
- A test that replaces the whole service with `makeTest` or `layerTest` is unaffected.
