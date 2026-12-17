---
"@effected/workspaces": minor
---

## Features

### `ImportGraph` reports the specifiers a walk reached

`ReachabilityScan` gains two fields, so the same walk that proves a forbidden import is unreachable also answers a dependency-closure question:

* `specifiers` lists every non-relative specifier a reached file imports (`effect/Schema`, `node:fs`, `#internal`), as written, once each and sorted. A type-only import counts, as it does for the walk itself. With `followPackage`, a followed specifier is listed along with everything the files it led to import
* `packages` is a getter over `specifiers` that returns the package names they spell (`effect` for `effect/Schema`, `@org/pkg` for `@org/pkg/x`), once each and sorted. A `node:`, URL-scheme, `#`-subpath or absolute specifier names no package and is left out of it

Pass `forbid: []` when the closure is the only question.
