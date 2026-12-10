---
id: "0045"
title: "github-actions: ToolInstallerShape gains a required remove member"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["ToolInstallerShape"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
closes: [1656]
---

`ToolInstallerShape` in `@effected/github-actions` gains `remove(tool, version)`, which evicts a cached tool version and answers whether an entry was there. A hand-written object typed as the full shape stops compiling.

For each match that builds such an object, add `remove`, or better, build the double with `ToolInstaller.makeTest(overrides)` or `ToolInstaller.layerTest(overrides, { cached })`, which already carry it and die naming any member a test calls without stubbing. A match that only names the type in a signature needs nothing.

Check the shape against the installed `.d.ts`.
