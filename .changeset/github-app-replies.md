---
"@effected/github": minor
---

## Features

- `TestArtifactServer` is an `HttpClient` for tests of `WorkflowArtifact.download`: GitHub's API and the storage host it redirects to, in memory. It answers with bytes, or refuses for either host, and lists the requests it got, so a test can assert that storage never received the token

## Bug Fixes

- `GitHubApp.token` leaves the raw token out of what its spans end with. The request that mints has no `GitHubClient.request` or HTTP span any more; the `GitHubApp.token` span covers it
- `GitHubApp.token`, `installations` and `identity` fail with `GitHubAppError` on a successful reply they cannot read, such as `null` or an installation without an id, where some died and a list that was none read as no installations. `identity` leaves out a bot user it cannot read
- `GitHubClient.paginate` and `paginateStream` fail with `kind: "decode"` on a successful reply that holds no list, where they answered nothing or died. An empty body is still an empty page
- `GitHubClient.paginate` answers the commits of a comparison, the statuses of `GET /repos/{owner}/{repo}/commits/{ref}/status` and the Copilot seats of an organization, where real replies read as empty lists

## Documentation

- `GitHubApp.appClientLayer` reads its credentials again for each signature, so a changed private key is used without a new layer
