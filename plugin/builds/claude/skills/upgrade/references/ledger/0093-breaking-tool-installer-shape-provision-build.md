---
id: "0093"
title: "github-actions: ToolInstallerShape gains provisionBuild, so a hand-written ToolInstaller implementation must add it"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.45.0"
detect: ["ToolInstallerShape", "Layer\\.succeed\\(ToolInstaller", "ToolInstaller\\.of\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-tools-build-inplace"]
closes: [1701]
---

`ToolInstallerShape` in `@effected/github-actions` gains a required member, `provisionBuild`, which builds a tool at its final cache path (the new surface is its own adopt entry).

Check each match:

- **A complete hand-written implementation** (an object typed `ToolInstallerShape`, `Layer.succeed(ToolInstaller, { ... })`, or `ToolInstaller.of({ ... })`) stops compiling until it adds `provisionBuild`. A double that never builds can answer it with `Effect.die`.
- **A reference to one member's type** (`ToolInstallerShape["place"]`, `Partial<ToolInstallerShape>`) is unaffected.
- **The kit's own doubles** (`ToolInstaller.layerTest`, `makeTest`, `layerTestOnDisk`) supply the member; switch a hand-written double to one of them where you can. `ToolInstallerTestEntry.built` lets a seeded entry model a built tool.

Check each shape against the installed `.d.ts`.
