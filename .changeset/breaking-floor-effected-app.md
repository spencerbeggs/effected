---
"@effected/app": minor
---

## Breaking Changes

- Requires `@effected/glob` 0.27.0 (`peerDependencies`: `^0.27.0`), a breaking release from 0.26.1. A consumer still on 0.26.1 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/memfs` 0.35.0 (`peerDependencies`: `^0.35.0`), a breaking release from 0.34.0. A consumer still on 0.34.0 cannot install this version beside it, so this release leaves its own version line too.

To upgrade, move `@effected/glob` to 0.27.0, `@effected/memfs` to 0.35.0 in the same install as this release.
