---
id: "0092"
title: "github-actions: ActionCache.restore takes restoreKeys inside an options object, its third and last argument"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.45.0"
detect: ["[Cc]ache\\.restore\\(", "restore: \\([^)]*,[^)]*,[^)]*,", "restore\\([^)]*,[^)]*,[[:space:]]*(\\[|undefined)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-tools-build-inplace"]
closes: [1686]
---

`ActionCache.restore` in `@effected/github-actions` used to take `(paths, key, restoreKeys?, options?)`. It now takes `(paths, key, options?)`, where `options` is `ActionCacheRestoreOptions`: the time bounds (`timeout`, `requestTimeout`, `stallTimeout`) plus `restoreKeys`. A `CacheKey` still supplies its own ladder, and a given `restoreKeys` replaces either ladder whole (an empty list means none).

Check each match:

- **A call with a restore-key array third** (`restore(paths, key, ["linux-"])`) stops compiling. Wrap it: `restore(paths, key, { restoreKeys: ["linux-"] })`.
- **A call with four arguments** (`restore(paths, key, undefined, { timeout })` or `restore(paths, key, rungs, { timeout })`) stops compiling. Merge them into one object: `{ restoreKeys: rungs, timeout }`. A multi-line call is matched by its opening line only, so read the arguments below it.
- **A stub of `restore` with four parameters** (`restore: (paths, key, restoreKeys, options) => ...` in an `ActionCache.layerTest`, `makeTest` or hand-written double) still compiles, because a shorter caller is assignable, but its third parameter is now the options object and its fourth is always `undefined`. Read `options?.restoreKeys` instead, or a recorded call's `restoreKeys` silently becomes the whole options object.

Check each shape against the installed `.d.ts`.
