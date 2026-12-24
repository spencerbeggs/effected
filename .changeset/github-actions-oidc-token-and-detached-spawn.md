---
"@effected/github-actions": minor
---

## Breaking Changes

### `DetachedProcess.spawn` is asynchronous

`DetachedProcess.spawn` now starts the child through core's Node `ChildProcessSpawner`, so it can no longer be run with `Effect.runSync`. Its type does not change: it still requires no services, and a spawner in your context is not used.

A failed start still fails `DetachedSpawnFailedError`. Its `cause` is now an `Error` that names the program and the platform's error code, such as `ENOENT`, and holds none of the arguments.

**Migration:** run it with `Effect.runPromise`, or compose it into the program you already run. Code that read other fields from the error's `cause` must stop.

### No HTTP client span for the OIDC token request

`OidcTokenIssuer` turns tracing off around the token request, because that span ended with the token. A dashboard or alert that reads the HTTP client span for this request no longer receives it.

**Migration:** read the `effected.github_actions.OidcTokenIssuer.token` span, which still times the request.

## Bug Fixes

- **Security:** the `effected.github_actions.OidcTokenIssuer.token` span no longer ends with the raw OIDC token, and no HTTP client span records the request or its response. An application that exported traces was sending the token to its tracing backend
