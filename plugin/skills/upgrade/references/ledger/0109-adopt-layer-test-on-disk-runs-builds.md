---
id: "0109"
title: "github-actions: ToolInstaller.layerTestOnDisk runs provisionBuild for real, so a test needs no hand-wired live provisionBuild override"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.46.0"
detect: ["ToolInstallerShape\\[\"provisionBuild\"\\]", "layerTest\\(\\{ *provisionBuild", "liveBuild"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["keen-builds-verify-clean"]
closes: []
---

`ToolInstaller.layerTestOnDisk` in `@effected/github-actions` is documented to do what it already did: it runs the caller's `build` at the entry path on the filesystem it was given, writes the integrity record, and runs `verify` as the live layer does. Nothing breaks if you keep your helper.

- **A test helper that lifts `provisionBuild` out of one layer** (a `liveBuild`, a function typed `ToolInstallerShape["provisionBuild"]`) **to pass it as an override into `ToolInstaller.layerTest({ provisionBuild })`** exists only to get a real build into a double. Provide `ToolInstaller.layerTestOnDisk(overrides, { root, arch })` directly, over a scratch directory or `@effected/memfs`, and drop the helper.
- Its hits are its own model's: a tree a test writes to disk by hand is built over, not answered as a hit. Seed a prebuilt entry through its `cached` option, with `built: true` on the entry, instead.

Check each shape against the installed `.d.ts`.
