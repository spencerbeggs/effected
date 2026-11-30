---
"@effected/app": minor
---

## Breaking Changes

- Requires `@effected/config-file` 0.34.0 (`peerDependencies`: `^0.34.0`), a breaking release from 0.33.0. A consumer still on 0.33.0 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/memfs` 0.30.0 (`peerDependencies`: `^0.30.0`), a breaking release from 0.29.0. A consumer still on 0.29.0 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/toml` 0.21.0 (`peerDependencies`: `^0.21.0`), a breaking release from 0.20.0. A consumer still on 0.20.0 cannot install this version beside it, so this release leaves its own version line too.

To upgrade, move `@effected/config-file` to 0.34.0, `@effected/memfs` to 0.30.0, `@effected/toml` to 0.21.0 in the same install as this release.
