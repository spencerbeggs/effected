---
id: "0023"
title: "Every live GitHub layer requires an HttpClient, and the fetch options are gone"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.37.0"
  "@effected/github-actions": ">=0.40.0"
detect:
  - "GitHubClient\\.layer(FromToken|FromConfig)"
  - "GitHubUserAuth\\.layer"
  - "GitHubApp\\.(layer|layerWith|clientLayer|appClientLayer|cachedClientLayer)"
  - "GitHubToken\\.clientLayer|Checkout\\.checkout"
  - "ClientLayerOptions|GitHub(Client|App|UserAuth)Options"
changesets: ["kit-telemetry-github", "kit-telemetry-github-actions"]
---

`@effected/github` sends every request, octokit's included, through Effect's `HttpClient` instead of the global `fetch`. The compiler finds each site below as an unsatisfied `HttpClient` in a layer's requirements, or as an unknown `fetch` property.

- Provide an `HttpClient` layer beside the GitHub layers, such as `FetchHttpClient.layer` from `effect/http`. `GitHubClient.layerFromToken`, `layerFromConfig`, `GitHubUserAuth.layer` and `GitHubApp.cachedClientLayer` now require it; `GitHubApp.layer`, `layerWith`, `clientLayer` and `appClientLayer` require it beside `Signature`.
- Remove `fetch` from `GitHubClientOptions`, `GitHubAppOptions`, `GitHubUserAuthOptions` and `@effected/github-actions`' `ClientLayerOptions`. Where you passed a custom `fetch`, provide a custom `HttpClient` instead. Use a plain client: no base URL, credentials or retries of its own, since the package adds those.
- A GitHub Action on `ActionRuntime.layer` needs no change there: that layer already provides an `HttpClient`. A test that builds `GitHubToken.clientLayer` or runs `Checkout.checkout` outside it must provide one.
- `GitHubUserAuthTemporary.cause` is now a credential-free transport failure with a fixed message and no underlying cause. Code that inspected the wrapped error must read the tag instead.
- A request with a stream or form body is refused, and an interrupted call returns only after its request has ended.
- Each attempt now also appears as core's HTTP client span under your tracer. Turn it off with `HttpClient.TracerDisabledWhen` if you do not want it.

Check each constructor's requirements against the installed `.d.ts`.
