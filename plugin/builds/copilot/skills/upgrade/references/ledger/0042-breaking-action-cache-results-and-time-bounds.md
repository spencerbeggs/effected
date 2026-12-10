---
id: "0042"
title: "github-actions: ActionCache.save answers written or exists, restore answers a hit with an optional matched key and exact, and cache calls are time-bounded with a new timedOut reason"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.42.0"
detect: ["ActionCache\\.(layerTest|makeTest)", "ActionCacheError", "ActionCacheShape", "\\.restore\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
closes: []
---

`ActionCache` in `@effected/github-actions` changes in four ways a consumer can notice.

- **`restore` answers `Option<ActionCacheHit>` instead of `Option<string>`.** A hit is `{ matchedKey, exact }`. `matchedKey` is an `Option<string>`: the key the cache service named, or `Option.none()` when it named none. The old answer filled an unnamed key in with the primary key, so a hit through a restore key could read as an exact hit. `exact` is `true` only when the service named the primary key (compared without case, as `actions/cache` compares them). Replace a comparison of the answered string with your primary key by `hit.exact`, and read the key from `hit.matchedKey`. Code that saves only on a non-exact hit now saves when the service named no key; that save answers `"exists"` if the entry was in fact exact.
- **`save` answers `"written" | "exists"` instead of `void`.** `"exists"` means the key was already taken, by another job or an earlier run, and nothing was uploaded. It is still a success. Log or report the answer rather than claiming every successful save wrote the entry. Code that ignores the value still compiles.
- **`ActionCacheError.reason` gains `"timedOut"`.** Both members take a new last parameter, an `ActionCacheOptions` object: `timeout` bounds the whole call (no default) and fails `timedOut`; `requestTimeout` bounds each cache-service RPC attempt (default 30 seconds); `stallTimeout` bounds each archive transfer request's time without progress (default one minute). An exhaustive `switch` on `reason` stops compiling: add the case. `restore` keeps `restoreKeys` as its third parameter, so pass `undefined` there to give options with a `CacheKey`. A bound that is not a positive duration (`NaN`, zero, negative, unparseable) dies with a `RangeError`. Remove a deadline you wrapped around `restore` or `save` yourself, or keep it and know the kit's own bounds now apply inside it.
- **Every cache call is now bounded even with no options.** A cache-service attempt with no answer in 30 seconds is retried and the last one fails `unreachable`, where it used to wait for the HTTP client's own timeout. A transfer request that stalls for a minute retries and then fails `transferFailed`. Every `tar` the cache spawns, and every archiver, the ambient `npm --version` probe and `icacls` the package spawns, carries a five-second `forceKillAfter`, so an interrupted call no longer waits without limit on a child that ignores `SIGTERM`. `Artifact` and `GitHubCacheBlobStore` share the RPC and transfer bounds at their defaults.

Smaller additions: `ActionCache.literalPath(path)` escapes a path so a `save` or `restore` pattern matches only it (a path holding `[` or `*` otherwise matches something else or nothing); `CacheKey.encodeSegment(value)` percent-encodes `-`, `%`, `,` and line breaks so one key's restore rung cannot prefix-match another key whose segment merely starts the same way. Both change the key or the version a call uses, so adopt each on the save and restore side together. Update an `ActionCache.layerTest` or `makeTest` stub to answer the new shapes: `save` with `"written"` or `"exists"`, `restore` with `Option.some({ matchedKey, exact })`.

Check each shape against the installed `.d.ts`.
