---
id: "0053"
title: "github-actions: TestActionCacheService, a loopback cache service for running the real ActionCache in a test"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["twirp/github\\.actions\\.results\\.api\\.v1\\.CacheService", "GetCacheEntryDownloadURL|CreateCacheEntry|FinalizeCacheEntryUpload"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
closes: [1664]
---

`@effected/github-actions` adds `TestActionCacheService`, a fake of the runner's cache service and the blob storage its signed URLs point at. Where a test hand-rolls that protocol (a server answering the `CacheService` Twirp methods and the blob uploads) to run the live `ActionCache` end to end, use it instead. Nothing breaks if you do not.

`TestActionCacheService.make()` answers a service with:

- `env` (`ACTIONS_RESULTS_URL` and `ACTIONS_RUNTIME_TOKEN`) and `httpClient`, an `HttpClient` layer serving it in process, to provide to the live `ActionCache.layer`;
- `handle`, a web-standard request handler, and `envFor(origin)`, for a test that mounts it on a real server, such as one an action's built bundle reaches from another process;
- `entries()` and `calls()` to inspect what was reserved and which RPCs ran, and `missNextLookups(count)` to answer the next lookups as misses, the shape of another job saving the key between a restore and a save.

A unit test over `ActionCache.layerTest` stays the lighter choice where the protocol does not matter. Check each shape against the installed `.d.ts`.
