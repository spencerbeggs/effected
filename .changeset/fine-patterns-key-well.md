---
"@effected/glob": minor
---

## Features

* A compiled `GlobPattern` exposes the `options` it was compiled with, as passed to `compile` or `compileResult`; a pattern built with `make`, decoded, or compiled with none answers an empty `GlobPatternOptions`
* `GlobPattern.key` is a stable string naming the pattern's source and its effective options, for a `Map` or a cache of compiled patterns. Two patterns with the same source and effective options share a key whatever order the options were written in and whether a default was spelled out, so `{ dot: false }` keys as no options at all. Treat the format as opaque and compare it whole
