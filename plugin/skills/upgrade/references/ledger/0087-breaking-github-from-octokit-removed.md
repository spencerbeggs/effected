---
id: "0087"
title: "github: GitHubError.fromOctokit is removed and octokit's runtime is gone; classify a response with GitHubError.fromResponse"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.39.0"
detect: ["fromOctokit", "@octokit/(core|plugin-paginate-rest|request-error|request)[\"/]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-merge-shas-opt-in"]
closes: [1638]
---

`@effected/github` now sends its REST and GraphQL requests over the application's `HttpClient` with its own transport. `@octokit/core` and `@octokit/plugin-paginate-rest` are no longer its runtime dependencies; `@octokit/types` stays, so route-keyed request and response types (`Rest.Params`, `Rest.Data` and kin) are unchanged.

Check each match:

- **`GitHubError.fromOctokit(operation, error, nowMillis)`** is removed and stops compiling. Classify a failed response with `GitHubError.fromResponse(operation, { status, headers, body }, nowMillis)`, which reads the same facts. There is no replacement for classifying an arbitrary thrown value: the kit no longer throws octokit's errors.
- **An import of `@octokit/core`, `@octokit/request`, `@octokit/request-error` or `@octokit/plugin-paginate-rest`** that resolved only because the kit brought it in now fails to resolve. Declare the package yourself if you still use it, or move the call onto `GitHubClient`.
- **Code that read octokit's shape off `GitHubError.cause`** (`cause.response`, `cause.request`, `instanceof RequestError`) reads nothing: a REST error built from a response keeps no `cause`, and a transport failure's `cause` is the kit's credential-free `TransportFailure`.

The behaviour changes that come with the new transport (status, `reason` text, user agent) are a separate entry. Check each shape against the installed `.d.ts`.
