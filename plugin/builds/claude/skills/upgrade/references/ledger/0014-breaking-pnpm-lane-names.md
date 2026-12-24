---
id: "0014"
title: "pnpm: a lane name pnpm refuses no longer decodes"
kind: breaking
shows: behavioural
applies:
  "@effected/pnpm": ">=0.10.0"
detect: ["VersioningConfig", "(^|[^A-Za-z])lanes:"]
exclude: ["*.md"]
closes: ["#1482"]
changesets: ["pnpm-lane-names", "breaking-floor-effected-lockfiles"]
---

Rename a lane under `versioning.lanes` that holds anything but letters, digits and hyphens, or is all digits (`alpha.1`, `a_b`, `123`). pnpm refuses the same names, so a workspace it already versions needs nothing. Check test fixtures.
