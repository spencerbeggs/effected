---
"@effected/bundler": minor
---

## Breaking Changes

### `ActionBuilderError` gains `ManifestPathError`

A build can now fail with the new `ManifestPathError`, so the `ActionBuilderError` union has one more member. A handler that matches the union exhaustively must handle it.

**Migration:** add a `ManifestPathError` branch beside the other config refusals. It carries `path`, `root`, `reason` and `cause`.

## Features

### `[action] manifest` for an `action.yml` outside the package

An action published from a repository root while its package lives in `action/` can now keep its manifest where GitHub looks for it:

```toml
[action]
manifest = "../action.yml"
```

* The path is resolved against the package and confined to the workspace root, links followed. One that leaves the root, cannot be resolved or names the root itself fails `ManifestPathError`
* `runs.main`, `runs.pre` and `runs.post` are relative to the manifest's own directory, and each is checked to name a built file after bundling
* The persisted `action.yml` has its `runs` paths rewritten to the persisted layout, so `action/dist/main.js` becomes `dist/main.js` beside the copy. Comments and quoting survive
* `--check` compares the rewritten copy, so a persist followed by a check is clean
* With `manifest` absent, nothing changes: the manifest is `action.yml` in the package and the persisted copy is byte for byte

### New exports

* `ActionManifestPath` resolves the manifest's absolute path (`ActionManifestPath.resolve`) and checks its `runs` paths (`ActionManifestPath.checkRuns`)
* `ManifestPathError` is the refusal, and `PersistLocalOptions` is now exported as a type
* `ActionConfig` takes an optional `manifest`, `PersistLocal` takes `manifest`, `ActionValidation` run options take `root`, and `ActionCheck` compare options take `stagedActionYmlBytes`
