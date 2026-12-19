---
"@effected/app": minor
---

## Breaking Changes

- Requires `@effected/config-file` 0.43.0 (`peerDependencies`: `^0.43.0`), a breaking release from 0.42.0. A consumer still on 0.42.0 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/memfs` 0.36.0 (`peerDependencies`: `^0.36.0`), a breaking release from 0.35.0. A consumer still on 0.35.0 cannot install this version beside it, so this release leaves its own version line too.

To upgrade, move `@effected/config-file` to 0.43.0, `@effected/memfs` to 0.36.0 in the same install as this release.
