---
id: "0034"
title: "github-actions: ToolInstallerError gains two reasons and ToolInstallerShape gains provisionArchive"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.42.0"
detect: ["ToolInstallerShape", "case [\"'`](downloadFailed|extractFailed|cacheFailed)[\"'`]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-installers-check-archives"]
closes: []
---

Two additions to `ToolInstaller` in `@effected/github-actions` break code that enumerates it.

- **`ToolInstallerError.reason` gains `"integrityMismatch"` and `"layoutUnexpected"`**, with optional `expected` and `actual` digests on the first. An exhaustive `switch` on `reason` stops compiling: add both cases. `integrityMismatch` is a `sha256` the download did not hash to (or a malformed `sha256`); `layoutUnexpected` is an archive that does not hold the binary where `subdirectory` says, or a binary that links out of it. Neither is worth retrying.
- **`ToolInstallerShape` gains a required `provisionArchive` member.** A hand-written object typed as the shape stops compiling. Build a test double with `ToolInstaller.makeTest(overrides)` instead, which dies naming any member you did not stub; its second argument, `{ cached: [{ tool, version, files? }] }`, models the tool cache when the test is about a cache hit.

Check each shape against the installed `.d.ts`.
