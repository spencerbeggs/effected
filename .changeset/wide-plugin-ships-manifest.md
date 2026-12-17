---
"@effected/plugin": minor
---

## Features

### `[action] manifest` in `effected.toml`

An action whose `action.yml` lives outside its package, such as a repository-root manifest for a package in `action/`, can now be built:

```toml
[action]
manifest = "../action.yml"
```

The path is confined to the workspace root. `runs.*` in that manifest resolve from its own directory, the persisted copy has them rewritten to the `dist/` beside it, and `--check` compares the rewritten copy. A path that leaves the workspace root exits 2 from `effected action build` and is refused by the `action_build` MCP tool, which names the key to fix. The published `schemas/1.0/config.json` accepts the new key.
