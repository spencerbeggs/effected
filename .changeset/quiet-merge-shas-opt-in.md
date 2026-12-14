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

### The package sends its own requests over `HttpClient`, and `GitHubError.fromOctokit` is gone

Octokit's runtime is replaced by the package's own transport over `HttpClient`, which takes about 47 kB off a bundle. `@octokit/core` and `@octokit/plugin-paginate-rest` are no longer runtime dependencies; `@octokit/types` stays, so route-keyed request and response types are unchanged.

* `GitHubError.fromOctokit` is removed. Use `GitHubError.fromResponse`
* A transport failure is now `kind: "transport"` with no `status`. It used to carry status 500. Its `cause` is a `TransportFailure`
* A REST error's `reason` is the body's `message`, or `HTTP <status>` when there is none. The documentation-URL suffix is gone, the body may be JSON or raw text, and a REST error built from a response keeps no `cause`
* A GraphQL HTTP-failure `reason` drops the documentation URL, and a HEAD error's `reason` is `HTTP <status>`
* A bare-string `errors[]` entry is carried on `error.validation` as `{ message }`, so a 409 or 422 whose string entry says "already exists" still classifies as `alreadyExists`

**Migration:** replace `GitHubError.fromOctokit(error)` with `GitHubError.fromResponse`. Code that matched on status 500 to detect a network failure should match on `error.kind === "transport"`. Code that parsed the documentation URL out of a `reason` must read it from elsewhere.

## Features

### New transport behavior

* The default user agent is `@effected/github`, and the `userAgent` option is put in front of it
* New public type `RestPaginatingRouteNamespaces`; `RestPaginatingRoute` and `RestItem` derive from it
* A relative `Link` target is resolved against the configured base URL
* A paginating response with no array in its envelope is an empty page
* A malformed `content-type` no longer throws
* Integers past 2^53 in a response parse as plain numbers, not bigint. A bigint in a request body, an unsupported body or an unsupported method is refused as `rejected` with nothing sent

## Refactoring

* Outbound HTTP telemetry now comes from `@effected/http`. Span names, attributes and metrics are unchanged
