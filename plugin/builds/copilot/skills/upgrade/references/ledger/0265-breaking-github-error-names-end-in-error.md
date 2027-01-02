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
| `TransportFailure` | `TransportError` | the `name` of the `cause` of a request that got no usable response |
| `PageUrlFailure` | `PageUrlError` | the `name` of the `cause` of a comparison page whose own URL does not parse |

- The `GitHubUserAuthError` union keeps its name.
- The compiler finds an import, a class reference and a typed `catchTag` or `_tag` comparison. It does not find a string compared with an untyped value: a `_tag` read from a log, an encoded error or a JavaScript file, or a `cause.name`. Change those strings, then check tests, snapshots, saved log and trace queries and alerts.
- You can hold the two OAuth errors through `GitHubUserAuth`, or through a value that carries one as a `cause`. You can hold the two cause names through the `cause` of a `GitHubError` of kind `"transport"`, from `GitHubClient` or any resource service built on it. `TransportError` is also the `cause` of a `GitHubUserAuthTemporaryError` of kind `"network"`. Each of these can reach you inside an error of another `@effected` package, such as `@effected/github-actions`.
- The `reason` of that cause is unchanged. It is the HTTP client's reason tag, and one of those tags is also spelled `TransportError`: a `name` of `TransportError` says which class the cause is, and a `reason` of `TransportError` says the request did not get through.
- A `TransportError` from `effect/http` (`HttpClientError`) is a different type.
- No pattern finds a name put together at run time, or a search that lives outside the repository.
