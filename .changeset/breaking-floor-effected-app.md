---
"@effected/app": minor
---

## Breaking Changes

- Requires `@effected/config-file` 0.44.0 (`peerDependencies`: `^0.44.0`), a breaking release from 0.43.2. A consumer still on 0.43.2 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/memfs` 0.37.0 (`peerDependencies`: `^0.37.0`), a breaking release from 0.36.0. A consumer still on 0.36.0 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/toml` 0.25.0 (`peerDependencies`: `^0.25.0`), a breaking release from 0.24.0. A consumer still on 0.24.0 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/walker` 0.39.0 (`peerDependencies`: `^0.39.0`), a breaking release from 0.38.1. A consumer still on 0.38.1 cannot install this version beside it, so this release leaves its own version line too.

To upgrade, move `@effected/config-file` to 0.44.0, `@effected/memfs` to 0.37.0, `@effected/toml` to 0.25.0, `@effected/walker` to 0.39.0 in the same install as this release.
