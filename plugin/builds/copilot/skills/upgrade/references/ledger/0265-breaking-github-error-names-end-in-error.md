---
id: "0265"
title: "github: four error classes end in Error, the two OAuth tags and two cause names included"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])GitHubUserAuth(Final|Temporary)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(TransportFailure|PageUrlFailure)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- Rename each of these. No old name remains as an alias. Fields and message text are unchanged.

| Before | After | What changes |
| --- | --- | --- |
| `GitHubUserAuthFinal` | `GitHubUserAuthFinalError` | export, class name, `_tag`, schema identifier |
| `GitHubUserAuthTemporary` | `GitHubUserAuthTemporaryError` | export, class name, `_tag`, schema identifier |
| `TransportFailure` | `GitHubTransportError` | the `name` of the `cause` of a request that got no usable response |
| `PageUrlFailure` | `PageUrlError` | the `name` of the `cause` of a comparison page whose own URL does not parse |

- Both classes are in the `GitHubUserAuth` namespace: write `GitHubUserAuth.GitHubUserAuthFinalError` and `GitHubUserAuth.GitHubUserAuthTemporaryError`. The union of the two keeps its name there, `GitHubUserAuth.GitHubUserAuthError`.
- The compiler finds an import, a class reference, and a `catchTag` or `_tag` comparison on a value typed as the error. It does not find a string that reaches a parameter typed `string`, such as `Predicate.isTagged(error, "GitHubUserAuthFinal")`, nor a string compared with an untyped value: a `_tag` read from a log, an encoded error or a JavaScript file, or a `cause.name`. Change those strings, then check tests, snapshots, saved log and trace queries and alerts.
- You can hold the two OAuth errors through `GitHubUserAuth`, or through a value that carries one as a `cause`.
- You can hold `GitHubTransportError` through the `cause` of each of these: a `GitHubError` of kind `"transport"`, from `GitHubClient` or any resource service built on it; a `GitHubGraphQLError` of kind `"transport"`; and a `GitHubUserAuthTemporaryError` of kind `"network"`.
- A `GitHubAppError` for a failed API call keeps that `GitHubError` as its `cause`, so the name sits one level deeper, at `error.cause.cause.name`. A `GitHubError` or `GitHubGraphQLError` from a client that authenticates as an app keeps the `GitHubAppError` as its `cause`, which puts the name deeper again. Walk the whole cause chain.
- You can hold `PageUrlError` through the `cause` of a `GitHubError` of kind `"transport"` from a paginated comparison, and so through any error that keeps that one.
- Any of these errors can reach you inside an error of another `@effected` package, such as `@effected/github-actions`.
- The `reason` of the transport cause is unchanged. It is the reason tag of the `HttpClient` failure, and one of those tags is `TransportError`, which `effect/http` also gives its own reason class. The `name` of the cause is `GitHubTransportError`, so the two differ: match `name` for the class and `reason` for what happened.
- No pattern finds a name put together at run time, or a search that lives outside the repository.
