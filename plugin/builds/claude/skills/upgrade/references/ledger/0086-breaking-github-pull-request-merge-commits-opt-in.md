---
id: "0086"
title: "github: PullRequest.get and update fill mergeCommitSha only with { mergeCommits: true }, and without it no PullRequest read carries GitHubGraphQLError"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.39.0"
detect: ["mergeCommitSha"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-merge-shas-opt-in"]
closes: [1715]
---

`PullRequest.get` and `PullRequest.update` in `@effected/github` used to fill `mergeCommitSha` on a merged pull request from GraphQL on every call. They now fill it only when called with `{ mergeCommits: true }`, the option `list` and `listAssociatedWithCommit` already took. Without the option the field is absent, and the compiler cannot tell you: `mergeCommitSha` was always optional.

The overloads also narrow the error channel. Without `mergeCommits: true`, `get`, `update`, `list` and `listAssociatedWithCommit` fail with `GitHubError` alone, and `upsert` narrows to `GitHubError`. With the option they still carry `GitHubGraphQLError`.

Check each match:

- **Code that reads `mergeCommitSha` from a `get` or `update` result** now reads `undefined` on a merged pull request. Pass `{ mergeCommits: true }` to that call. A comparison such as `pr.mergeCommitSha === sha` otherwise answers `false` silently.
- **A test that stubs the GraphQL fill for a `get`** and asserts the sha must pass the option too.
- **A `catchTag("GitHubGraphQLError", ...)` or a declared error type on a call without the option** handles an error the call can no longer raise. Drop it, or keep it and pass the option. Check whether your build flags it.

Check each shape against the installed `.d.ts`.
