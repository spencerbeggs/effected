---
id: "0043"
title: "changesets: ReleaseContext carries the release manager that made the plan"
kind: breaking
shows: typed
applies:
  "@effected/changesets": ">=0.27.0"
detect: ["ReleaseContext", "readWithContext", "ReleaseManager\\.detect"]
exclude: ["*.md"]
closes: ["#1832"]
changesets: ["changesets-release-context-manager"]
---

- `ReleaseContext` has a required `manager` field, `"changesets"` or `"pnpm"`: the release manager `ReleasePlan.readWithContext` planned with. Code that only reads a context needs no change.
- Add `manager` wherever you build or decode a `ReleaseContext` yourself, a test double included.
- Remove a `ReleaseManager.detect` call made only to learn which manager a plan came from, and read `context.manager`.
