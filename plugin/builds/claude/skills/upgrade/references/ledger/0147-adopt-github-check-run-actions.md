---
id: "0147"
title: "github: check runs take actions, the buttons GitHub shows on them"
kind: adopt
shows: none
applies:
  "@effected/github": ">=0.43.0"
detect: ["requested_action", "checks\\.(create|update)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["github-check-run-actions"]
---

- **Where you call the checks API directly only to add buttons**, pass `actions` to the `CheckRun` members instead, built with `CheckRunAction.make`, which measures GitHub's length limits. At most three are accepted.
- An update without `actions` sends no field. Send an empty array to say there are none.

Check each shape against the installed `.d.ts`.
