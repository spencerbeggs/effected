---
"@effected/app": minor
---

## Breaking Changes

- Requires `@effected/memfs` 0.29.0 (`peerDependencies`: `^0.29.0`), a breaking release from 0.28.0. A consumer still on 0.28.0 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/walker` 0.33.0 (`peerDependencies`: `^0.33.0`), a breaking release from 0.32.0. A consumer still on 0.32.0 cannot install this version beside it, so this release leaves its own version line too.

To upgrade, move `@effected/memfs` to 0.29.0, `@effected/walker` to 0.33.0 in the same install as this release.
