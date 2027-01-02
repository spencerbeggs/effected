---
id: "0277"
title: "github, github-actions: retry takes a RetryPolicy, so \"off\" is RetryPolicy.none"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])retry[^A-Za-z0-9_].*[\"'`]off[\"'`]", "(^|[^A-Za-z0-9_])RetryPolicy[[:space:]]*[|][[:space:]]*[\"']off[\"']"]
---

- Write `retry: RetryPolicy.none` where you wrote `retry: "off"`, and import the `RetryPolicy` namespace from `@effected/github`. It does what `"off"` did: one attempt, no retry.
- It is the `retry` option of every client and app layer: `GitHubClient.layerFromToken` and `layerFromConfig`, `GitHubApp.layerWith`, `layerClient`, `layerAppClient` and `layerCachedClient` (the last three were `clientLayer`, `appClientLayer` and `cachedClientLayer`), and `GitHubToken.clientLayer` in `@effected/github-actions`.
- A variable or a parameter of your own typed `RetryPolicy | "off"` becomes `RetryPolicy.RetryPolicy`.
- In JavaScript, or behind a cast, `"off"` still builds the layer and the first request dies with a defect.
- A policy left out is still the default one, which is `RetryPolicy.standard` now and was `RetryPolicy.default`.
- No pattern finds the word held in a constant of another name. The typecheck does.
- A hit in code that has nothing to do with GitHub, such as another library's `retry` option, needs no change.
