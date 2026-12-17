---
"@effected/engine": minor
---

## Breaking Changes

### `ActionRun.run` can fail with `ManifestPathError`

The error union of `ActionRun.run` gains `ManifestPathError`, raised when `[action] manifest` in `effected.toml` points outside the workspace root. A handler that matches the union exhaustively must handle it.

**Migration:** add a `ManifestPathError` branch. Treat it as a config error, the way `PersistPathError` is treated.
