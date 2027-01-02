---
id: "0286"
title: "github: a GitHubApp.layerClient request whose token cannot be renewed fails transport or rateLimited when that was the cause"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])GitHubApp[.]clientLayer([^A-Za-z0-9_]|$)"]
---

- A client from `GitHubApp.layerClient`, which was `GitHubApp.clientLayer`, renews its installation token when it is about to expire. When that failed, every request failed with kind `"unauthorized"`, whatever the reason. Now a network failure or a 5xx is kind `"transport"`, and a rate limit is kind `"rateLimited"` with `retryAfterMillis` when GitHub advised a delay. Both are `retryable`. The same goes for `GitHubGraphQLError` from `graphql`.
- A refusal is `"unauthorized"` as before: a 401, a 403 that is not a rate limit, a 404, a 422, a reply that cannot be used, or a key that will not sign.
- The `cause` is the `GitHubAppError`, as before. GitHub's status is on that, not on the request's error.
- Code that handles `"unauthorized"` as "the app is misconfigured" no longer runs for an outage. Add `"transport"` and `"rateLimited"`, or test `error.retryable`, where an outage needs handling too.
- The client does not retry such a failure: the renewal has used the layer's `RetryPolicy` already. A retry of your own, around the request, renews again with the whole policy, so keep it short.
- `WorkflowDispatch.dispatchAndWait` that runs out while the token cannot be renewed fails with `RunTimeoutError`, not `"unauthorized"`.
- Building the layer is unchanged: a first token that cannot be had fails with `GitHubAppError`. `GitHubApp.layerAppClient`, which was `GitHubApp.appClientLayer`, signs without a request, so its failures stay `"unauthorized"`.
- No pattern finds a handler that only compares `kind`, or a layer taken off `GitHubApp` by destructuring.
