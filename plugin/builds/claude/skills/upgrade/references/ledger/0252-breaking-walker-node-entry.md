---
id: "0252"
title: "walker: the ./node-sync entry is ./node, and its three exports are NodeSyncPort.fileSystem, NodeSyncPort.path and NodeSyncPort.ops"
kind: breaking
shows: typed
applies:
  "@effected/walker": ">=0.42.0"
detect: ["@effected/walker/node-sync([^A-Za-z0-9_-]|$)", "(^|[^A-Za-z0-9_.\"'])(nodeWalkerFileSystem|nodeWalkerPath|nodeWalkerSyncOps)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `@effected/walker/node-sync` no longer resolves, and there is no alias. The typecheck, the bundler and Node each fail on the import (`ERR_PACKAGE_PATH_NOT_EXPORTED`).
- Write `import { NodeSyncPort } from "@effected/walker/node"`. A module behind `./node` has no subpath of its own, so there is no `@effected/walker/NodeSyncPort`.
- Old name to new name:

| Old | New |
| --- | --- |
| `nodeWalkerFileSystem` | `NodeSyncPort.fileSystem` |
| `nodeWalkerPath` | `NodeSyncPort.path` |
| `nodeWalkerSyncOps` | `NodeSyncPort.ops` |

- The three values are the same ports over `node:fs` and `node:path`. `...NodeSyncPort.ops` spreads into the options of a sync form as before.
- `@effected/walker` is still free of `node:` modules, and `./node` is the one entry that imports them.
- No pattern finds a specifier put together at run time, or a path alias that maps to `node-sync.js` inside the package. Search for `node-sync` in the build and test configuration too. `@effected/commands/node-sync` and `@effected/workspaces/node-sync` are other entries and are not this change.
- No other package of the kit re-exports these names.
