---
"@effected/github": minor
---

## Breaking Changes

### `PullRequest.get` and `update` no longer fill `mergeCommitSha` by default

`PullRequest.get`, `list`, `listAssociatedWithCommit` and `update` now fill `mergeCommitSha` from GraphQL only when called with `{ mergeCommits: true }`. `get` and `update` used to fill it on every call.

Without the option, the overloads drop `GitHubGraphQLError` from the error channel, and `upsert` narrows to `GitHubError`.

**Migration:** pass the option where you read the field.

```ts
const pr = yield* PullRequest.get(ref, { mergeCommits: true });
```

## Refactoring

* Outbound HTTP telemetry now comes from `@effected/http`. Span names, attributes and metrics are unchanged
