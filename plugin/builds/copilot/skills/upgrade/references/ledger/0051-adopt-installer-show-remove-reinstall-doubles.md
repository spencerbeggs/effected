---
id: "0051"
title: "github-actions: ToolInstaller.show and PackageManagerInstaller.show, ToolInstaller.remove, reinstall, the layerTestOnDisk doubles, ToolInstallerTestEntry.directory and layoutUnexpected's binary and subdirectory"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["case [\"'`](downloadFailed|extractFailed|cacheFailed|layoutUnexpected|integrityUnverifiable)[\"'`]", "\\.effected-integrity\\.json"]
exclude: ["*.md", "**/dist/**", "dist/**", "*.yml", "*.yaml"]
changesets: ["bright-installers-split-errors"]
closes: [1671, 1656]
---

Several additions to the installers in `@effected/github-actions` replace code an action or its tests write by hand. Nothing breaks if you adopt none of them.

- **`ToolInstaller.show(error)` and `PackageManagerInstaller.show(error)`.** Where code turns an installer error into a log or summary line itself (a `switch` on `reason` that picks words, or a message built from `subject`), call `show`: one line with the reason, the neutralized subject and any expected and actual digests, and never `stderr` or the `cause`. A URL subject has its userinfo, query and fragment removed. Keep your own words around it if you want them, and end with the `show` line. A `layoutUnexpected` from `provisionArchive` carries the `binary` and `subdirectory` that were looked for, and the error's message and `ToolInstaller.show` name both: drop a message of your own that re-derives them from the call's options.
- **`ToolInstaller.remove(tool, version)`.** Where code deletes a tool-cache entry itself (an `fs.remove` of `cachePath`, or of the `<arch>.complete` marker), call `remove`: it answers whether an entry was there, never leaves a partial entry for `find` to read as a hit, and removes a linked entry as a link. The tool cache is shared, so this evicts the entry for every later step on the runner.
- **`reinstall: true` on `provisionFile` and `provisionArchive`.** Where code removes an entry and provisions again because its own check of a hit failed (a binary whose `--version` names another version), pass `reinstall` instead: the new entry is staged and checked first, so a failed reinstall leaves the old one in place.
- **`PackageManagerInstaller.layerTestOnDisk(overrides, { root, cached })`.** Where a test seeds a real tool-cache entry by hand (writing the manager's files and an `.effected-integrity.json` record) so that what the double answers can run, use this: the `makeTest` cache model with each seeded entry's `files` written under `root`, and `.bin` shims written as a live hit writes them. It requires `FileSystem` and `Path`.
- **`ToolInstaller.layerTestOnDisk(overrides, { root, cached })`.** Where a test stages a tool-cache directory by hand so that a seeded binary runs, use this: the `makeTest` cache model with each seeded entry's `files` written under a required scratch `root` at mode `0o755`. `files` is a list of paths (empty files) or a record of path to contents, so a seeded script runs as written. `remove` also deletes the entry's directory, and a `provision*` call that takes the install path writes nothing. It requires `FileSystem` and `Path`.
- **`ToolInstallerTestEntry.directory`.** Where a test made an entry's directory itself and then fought the `ToolInstaller` double's own path, give the seeded entry that `directory`: `cachePath`, `find` and the `provision*` answers all name it.

Check each shape against the installed `.d.ts`.
