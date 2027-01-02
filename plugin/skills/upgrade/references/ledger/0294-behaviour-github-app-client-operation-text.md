---
id: "0294"
title: "github: a GitHubApp client that cannot get its token names the layer GitHubApp.layerClient or GitHubApp.layerAppClient"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["GitHubApp[.]clientLayer([\"'`]| failed)", "GitHubApp[.]appClientLayer([\"'`]| failed)", "GitHubApp\\\\[.]clientLayer", "GitHubApp\\\\[.]appClientLayer"]
---

- A request whose App token or App JWT cannot be renewed fails with the layer's name in `operation` and at the start of `message`. Both layers have a new name, and the text follows it:

| Before | After |
| --- | --- |
| `GitHubApp.clientLayer` | `GitHubApp.layerClient` |
| `GitHubApp.appClientLayer` | `GitHubApp.layerAppClient` |

- Change a comparison with `error.operation`, a match on the message, and a test, a log query or an alert that holds an old string. The compiler reports none of them.
- It is the same for `GitHubError` and for `GitHubGraphQLError`. `kind`, `retryable`, `retryAfterMillis` and `cause` are as before.
- `GitHubApp.layerCachedClient`, before `cachedClientLayer`, is not affected. It gets its token when the layer is built, and a token that cannot be had fails the build with `GitHubAppError`, as before.
- No pattern finds a string that is put together from parts, or a query outside the repository.
