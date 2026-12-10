---
id: "0062"
title: "github-actions: the ToolInstaller double records what a missed provisioning call installs, so the next call hits, and the PackageManagerInstaller double runs verify over an install override"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["ToolInstaller\\.(makeTest|layerTest|layerTestOnDisk)\\(", "PackageManagerInstaller\\.(makeTest|layerTest|layerTestOnDisk)\\(", "[[:space:]]install: \\([A-Za-z_]*[,)]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
---

`ToolInstaller.makeTest` and `ToolInstaller.layerTestOnDisk` in `@effected/github-actions` model a tool cache when they are given `cached` (or, for `layerTestOnDisk`, always). A `provisionFile` or `provisionArchive` call that missed there used to answer the install path and record nothing, so every call for that version missed again. It now records the installed entry, so the next call for that version is a hit. With no `installs` entry declared for the tool and version, the entry holds an empty file at each path the call checks (the binary and each `requires` path), and `layerTestOnDisk` writes those files under `root`. A declared `installs` entry that lacks a path the call checks fails `layoutUnexpected` and records nothing.

`PackageManagerInstaller.makeTest`, `layerTest` and `layerTestOnDisk` change in one case: a double given no `cached` and an `install` override. The override used to replace the member outright, so it was handed the call's `verify` and ran it, or ignored it. It is now handed the pin and the call's options without `verify`, and the double runs `verify` over its answer as over a fresh install (`hit: false`): a `verify` that fails the answer fails the call, and nothing is evicted.

Check each match that gives the double `cached` (a double with no cache model is unchanged):

- **A test that relied on every call missing** (it calls `provision*` twice for one version and expects two downloads, or a second install after a first) must seed a fresh double per call, call `remove` between calls, or pass `reinstall: true`.
- **A test that counts `download` calls or reads the files an install left** declares the entry in `installs` (`{ tool, version, files }`, in the shape of a `cached` entry, with each path mapped to its contents for `layerTestOnDisk`) instead of reading an empty file.

Check each match that gives a `PackageManagerInstaller` double an `install` override and no `cached`:

- **An override that read `options.verify`**, ran it over its own answer or passed it on, stops: it never sees `verify` now, and the double runs it once.
- **A test that counted how often the override ran its `verify`** counts the double's single run over the answer instead.

The `ToolInstaller` doubles hand a `provisionFile` or `provisionArchive` override the options without `verify` in the same way, whether it is a plain function or a member typed as the service's own (passed in a `Partial<ToolInstallerShape>`): an override that ran the call's `verify` itself never sees one now, and the double runs it once over the answer.

Check each shape against the installed `.d.ts`.
