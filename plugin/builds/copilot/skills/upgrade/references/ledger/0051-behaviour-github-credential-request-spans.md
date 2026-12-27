---
id: "0051"
title: "github: credential requests open no HTTP client span"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.46.1"
detect: ["GitHubUserAuth", "[.]revokeGrant[(]", "[.]scopedToken[(]|GitHubApp[.]clientLayer|GitHubToken[.](provision|dispose)", "[.]revoke[(]$|[.]revoke[(][^{)]"]
exclude: ["*.md"]
closes: ["#1818"]
changesets: ["github-credential-spans"]
---

- `GitHubUserAuth`'s `exchange`, `refresh` and `revokeGrant`, and `GitHubApp.revoke`, no longer open the HTTP client's own span. Its result held the client secret, the code and verifier, the refresh token or the installation token. The kit's `effected.github.GitHubUserAuth.<operation>` and `effected.github.GitHubApp.revoke` spans stay. A `GitHubUserAuth` span has `http.response.status_code` once the whole response has arrived; a call that failed on the network or timed out has none.
- `GitHubApp.revoke` also runs without being named: when a `scopedToken` scope closes, when `GitHubApp.clientLayer` rotates or releases its token, and in `GitHubToken.dispose` (and a failed `provision`) from `@effected/github-actions`.
- Nothing changes in the API or in what the calls return. Act only when a dashboard, an alert or a test counts or reads the `POST` or `DELETE` client span beneath these operations, or `effected.github.GitHubClient.request` beneath `GitHubApp.revoke`: read the kit span instead. HTTP metrics are unchanged.
