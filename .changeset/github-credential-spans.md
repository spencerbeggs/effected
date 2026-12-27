---
"@effected/github": patch
---

## Bug Fixes

- **Security:** the `GitHubUserAuth` code exchange, refresh and `revokeGrant`, and `GitHubApp.revoke`, no longer record core's HTTP client span. It held the client secret, authorization code, PKCE verifier, refresh token, Basic credential or installation token, so an application that exported traces sent them to its tracing backend. Each `GitHubUserAuth` call is still timed by its own `effected.github.GitHubUserAuth.<operation>` span
- **Security:** an error for a response that is not JSON, `GitHubGraphQLError` included, no longer quotes the response body in its `reason`, message or cause
