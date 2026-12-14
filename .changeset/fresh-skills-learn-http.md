---
"@effected/ai-plugins": patch
---

## Documentation

* The `effected-packages` skill gains `@effected/http` in its package table, with a reference page, construct index and span index
* The cache, GitHub resources and telemetry references now describe the new `CacheKey` helpers, the `ActionCache.restore` options object, ref-scoped test cache entries, `provisionBuild`, and the opt-in `mergeCommits` fill on pull requests
* The crypto, images, jwt, runtimes and sbom references describe `Sha256Hex` and `StableJson`
* The `github` skill pages are rewritten for the package's own transport over `HttpClient`: `GitHubError.fromResponse`, the `transport` error kind, the user agent and the paginating route types
* The `effect` skill gains an entry for the `Duration.fromInput(NaN)` trap, a routing row for capping a byte stream (`Stream.limitBytes`, `ResponseBody.readLimited`) and a recipe for overloaded signatures that narrow an option's error channel
* The construct index gains intents for canonical JSON (`StableJson`)
