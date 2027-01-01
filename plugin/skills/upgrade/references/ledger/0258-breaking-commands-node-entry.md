---
id: "0258"
title: "commands: the ./node-sync entry is ./node, and its exports are members of NodeRunOnce, NodePrebuiltBinary, NodeToolDiscoverySync and ModuleResolver"
kind: breaking
shows: typed
applies:
  "@effected/commands": ">=0.32.0"
detect: ["@effected/commands/node-sync([^A-Za-z0-9_-]|$)", "(^|[^A-Za-z0-9_.\"'])(nodeSpawnSync|nodePrebuiltHost|nodeProcessLiveness|nodeRunOnceFileSystem|nodeRunOnceHost|nodeRunSync|ModuleResolveOptions|ModuleLoadOptions|ModuleLoadReason|ModuleLoadError)([^A-Za-z0-9_]|$)", "spyOn[(][[:space:]]*ModuleResolver[^A-Za-z0-9_]"]
exclude: ["*.md"]
---

- `@effected/commands/node-sync` no longer resolves, and there is no alias. The typecheck, the bundler and Node each fail on the import (`ERR_PACKAGE_PATH_NOT_EXPORTED`).
- Write `import { NodeRunOnce } from "@effected/commands/node"`. A module behind `./node` has no subpath of its own, so there is no `@effected/commands/NodeRunOnce`.
- Old name to new name:

| Old | New |
| --- | --- |
| `nodeProcessLiveness` | `NodeRunOnce.liveness` |
| `ProcessLiveness.layerFrom(nodeProcessLiveness)` | `NodeRunOnce.layerLiveness` |
| `nodeRunOnceFileSystem` | `NodeRunOnce.fileSystem` |
| `nodeRunOnceHost` | `NodeRunOnce.host` |
| `nodeRunSync` | `NodeRunOnce.runCommandSync` |
| `nodePrebuiltHost` | `NodePrebuiltBinary.makeHost` |
| `nodeSpawnSync` | `NodeToolDiscoverySync.spawnSync` |
| `ModuleResolver.resolve`, `.isStale`, `.load`, `.loadOptional` | the same names, in `ModuleResolver` from `./node` |
| `ModuleResolveOptions`, `ModuleLoadOptions` | `ModuleResolver.ResolveOptions`, `ModuleResolver.LoadOptions` |
| `ModuleLoadError` | `ModuleResolver.ModuleLoadError` |
| `ModuleLoadReason` | `ModuleResolver.LoadReason` |

- The entry also re-exported the port types. Import them from the root: `PrebuiltBinary.PrebuiltHost`, `ToolDiscoverySync.SyncSpawn`, `RunOnce.SyncRun` and the rest of entry 0260's table.
- The values are the same bindings over the same Node modules. `Effect.catchTag("ModuleLoadError", ...)` needs no change.
- `./node-bounded` and its `runBounded` have not moved.
- If you emit declarations, an export whose inferred type holds `ModuleResolver.ModuleLoadError` and that comes through another of your files fails with `TS2883` ("cannot be named without a reference"), because no module subpath names the class. Annotate that export with the type, `ModuleResolver` imported from `@effected/commands/node`. An export that calls `ModuleResolver` itself needs nothing.
- No pattern finds a specifier put together at run time, or a path alias that maps to `node-sync.js` inside the package. Search for `node-sync` in the build and test configuration too, `bundledPackages` and `external` lists among them. `@effected/workspaces/node-sync` is another entry and is not this change.
- `ModuleResolver` is a namespace now, not a class: a test that replaces one of its functions with `vi.spyOn` no longer works. Use the `importer` option or `vi.mock("@effected/commands/node", { spy: true })`.
- No other package of the kit re-exports these names. `AtomicFile.withLock`'s `owner` in `@effected/files` takes `NodeRunOnce.liveness` as it took the old value.
