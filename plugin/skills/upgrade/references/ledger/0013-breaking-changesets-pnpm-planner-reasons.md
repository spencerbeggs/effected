---
id: "0013"
title: "changesets: two more VersioningError reasons"
kind: breaking
shows: typed
applies:
  "@effected/changesets": ">=0.26.0"
detect: ["VersioningError", "ERR_PNPM_VERSIONING_", "epicOverlap"]
exclude: ["*.md"]
closes: ["#1482"]
changesets: ["changesets-pnpm-12-30"]
---

Add `epicCycle` and `prereleaseOverflow` to a `switch` or a `Match` that covers every `VersioningError.reason`, and their two codes to one over `VersioningErrorCode`. Read `cycle` and `lane` for what is at fault. Code that prints `message` needs nothing.
