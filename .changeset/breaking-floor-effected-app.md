---
"@effected/app": minor
---

## Breaking Changes

- Requires `@effected/memfs` 0.38.0 (`peerDependencies`: `^0.38.0`), a breaking release from 0.37.0. A consumer still on 0.37.0 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/xdg` 0.40.0 (`peerDependencies`: `^0.40.0`), a breaking release from 0.39.0. A consumer still on 0.39.0 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/yaml` 0.36.0 (`peerDependencies`: `^0.36.0`), a breaking release from 0.35.0. A consumer still on 0.35.0 cannot install this version beside it, so this release leaves its own version line too.

To upgrade, move `@effected/memfs` to 0.38.0, `@effected/xdg` to 0.40.0, `@effected/yaml` to 0.36.0 in the same install as this release.
