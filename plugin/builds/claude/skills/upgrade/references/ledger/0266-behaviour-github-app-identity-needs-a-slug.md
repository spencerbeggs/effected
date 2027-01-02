---
id: "0266"
title: "github: GitHubApp.identity fails when GitHub's app reply has no slug"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["[Aa]pps?\\.identity\\(", "(^|[^A-Za-z0-9_])AppIdentity([^A-Za-z0-9_]|$)"]
---

- `GitHubApp.identity` fails with a `GitHubAppError` of kind `"identity"` when the `GET /app` reply has a missing, `null` or empty `slug`. Before, a missing or `null` slug read as `""`: the call then looked up the user `[bot]` and answered an `AppIdentity`, which is `GitHubApp.Identity` now, with an empty `slug`, and possibly that user's id.
- Delete any check for an empty `slug` on the answer, and handle the failure where you already handle a failed `identity` call.
- A stored identity with an empty `slug` came from this reply. Resolve it again.
- `GitHubToken.provision` of `@effected/github-actions` reads the identity through this call. For such a reply it now logs a warning and returns the token with no `appSlug`, so `botIdentity()` falls back to `github-actions[bot]`.
- No pattern finds the service held under a name that does not end in `app`, or `identity` taken off it by destructuring. Look for both wherever you use `GitHubApp`.
