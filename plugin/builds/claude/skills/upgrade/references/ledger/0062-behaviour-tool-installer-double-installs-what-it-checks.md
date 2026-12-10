---
id: "0062"
title: "github-actions: the ToolInstaller double records what a missed provisioning call installs, so the next call hits"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["ToolInstaller\\.(makeTest|layerTest|layerTestOnDisk)\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
---

`ToolInstaller.makeTest` and `ToolInstaller.layerTestOnDisk` in `@effected/github-actions` model a tool cache when they are given `cached` (or, for `layerTestOnDisk`, always). A `provisionFile` or `provisionArchive` call that missed there used to answer the install path and record nothing, so every call for that version missed again. It now records the installed entry, so the next call for that version is a hit. With no `installs` entry declared for the tool and version, the entry holds an empty file at each path the call checks (the binary and each `requires` path), and `layerTestOnDisk` writes those files under `root`. A declared `installs` entry that lacks a path the call checks fails `layoutUnexpected` and records nothing.

Check each match that gives the double `cached` (a double with no cache model is unchanged):

- **A test that relied on every call missing** (it calls `provision*` twice for one version and expects two downloads, or a second install after a first) must seed a fresh double per call, call `remove` between calls, or pass `reinstall: true`.
- **A test that counts `download` calls or reads the files an install left** declares the entry in `installs` (`{ tool, version, files }`, in the shape of a `cached` entry, with each path mapped to its contents for `layerTestOnDisk`) instead of reading an empty file.

Check each shape against the installed `.d.ts`.
