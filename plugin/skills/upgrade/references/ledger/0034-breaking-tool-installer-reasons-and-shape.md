---
id: "0034"
title: "github-actions: ToolInstallerError gains three reasons and ToolInstallerShape gains provisionArchive"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.42.0"
detect: ["ToolInstallerShape", "case [\"'`](downloadFailed|extractFailed|cacheFailed)[\"'`]", "integrityMismatch"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-installers-check-archives"]
closes: []
---

Two additions to `ToolInstaller` in `@effected/github-actions` break code that enumerates it.

- **`ToolInstallerError.reason` gains `"integrityMismatch"`, `"integrityUnverifiable"` and `"layoutUnexpected"`.** An exhaustive `switch` on `reason` stops compiling: add all three cases. `integrityMismatch` is a download that hashed to something other than its `sha256`, and always carries both `expected` and `actual`. `integrityUnverifiable` is a download that could not be checked: a `sha256` that is not 64 hex digits (refused before any request, `expected` holding the value as given) or a downloaded file that could not be read back to hash (no `actual`). Do not treat it as a mismatch: nothing was compared. `layoutUnexpected` is an archive that does not hold the binary where `subdirectory` says, or a binary that links out of it. None is worth retrying.
- **`ToolInstallerShape` gains a required `provisionArchive` member.** A hand-written object typed as the shape stops compiling. Build a test double with `ToolInstaller.makeTest(overrides)` instead, which dies naming any member you did not stub; its second argument, `{ cached: [{ tool, version, files? }] }`, models the tool cache when the test is about a cache hit.

Check each shape against the installed `.d.ts`.
