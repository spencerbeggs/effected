---
"@effected/app": minor
---

## Breaking Changes

- Requires `@effected/memfs` 0.30.0 (`peerDependencies`: `^0.30.0`), a breaking release from 0.29.0. A consumer still on 0.29.0 cannot install this version beside it, so this release leaves its own version line too.

To upgrade, move `@effected/memfs` to 0.30.0 in the same install as this release.
