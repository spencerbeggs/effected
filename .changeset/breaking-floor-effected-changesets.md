---
"@effected/changesets": minor
---

## Breaking Changes

- Requires `@effected/markdown` 0.39.0 (`peerDependencies`: `^0.39.0`), a breaking release from 0.38.0. A consumer still on 0.38.0 cannot install this version beside it, so this release leaves its own version line too.
- Requires `@effected/npm` 0.39.0 (`peerDependencies`: `^0.39.0`), a breaking release from 0.38.1. A consumer still on 0.38.1 cannot install this version beside it, so this release leaves its own version line too.

To upgrade, move `@effected/markdown` to 0.39.0, `@effected/npm` to 0.39.0 in the same install as this release.
