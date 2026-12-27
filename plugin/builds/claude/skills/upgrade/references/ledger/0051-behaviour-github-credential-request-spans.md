---
id: "0051"
title: "github: credential requests open no HTTP client span"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.46.1"
detect: ["GitHubUserAuth", "[.]revokeGrant[(]", "GitHubApp[.]revoke|[.]revoke[(]"]
exclude: ["*.md"]
closes: ["#1818"]
changesets: ["github-credential-spans"]
---

- `GitHubUserAuth`'s `exchange`, `refresh` and `revokeGrant`, and `GitHubApp.revoke`, no longer open the HTTP client's own span. Its result held the client secret, the code and verifier, the refresh token or the installation token. The kit's `effected.github.GitHubUserAuth.<operation>` span stays, with `http.response.status_code`.
- Nothing changes in the API or in what the calls return. Act only when a dashboard, an alert or a test counts or reads the `POST` or `DELETE` client span beneath these operations, or `effected.github.GitHubClient.request` beneath `GitHubApp.revoke`: read the kit span instead. HTTP metrics are unchanged.
