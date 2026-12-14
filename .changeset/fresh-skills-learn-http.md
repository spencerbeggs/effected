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
* The markdown reference, the facts page and the construct index name the frontmatter codecs' new `@effected/markdown/yaml`, `/toml` and `/json` entry points
* The `upgrade` skill's ledger gains entries 0086 to 0100 for this release: the opt-in `mergeCommits` fill and the octokit transport in `github`, `Sha256Hex` across `sbom`, `images` and `runtimes`, the `ActionCache.restore` options object, `provisionBuild`, typed `CacheKey` throws and the ref-scoped test cache in `github-actions`, and adopt entries for `Sha256Hex` and `StableJson`, the new `@effected/http` and the new `github-actions` helpers, and a breaking entry for the frontmatter codecs leaving `@effected/markdown`'s root entry, and an adopt entry for memfs's `directoryWritePermission` fault factory
