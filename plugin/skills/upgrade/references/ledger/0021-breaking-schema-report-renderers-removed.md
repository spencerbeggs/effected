---
id: "0021"
title: "Report.human, Report.markdown and Report.warnings are removed from @effected/engine/schema"
kind: breaking
shows: typed
applies:
  "@effected/engine": ">=0.23.0"
detect:
  - "Report\\.(human|markdown|warnings)"
changesets: ["calm-frames-print"]
closes: [1485]
---

The engine no longer draws the schema report for a person, a step summary or a warning list; the `effected` CLI does, and it keeps that renderer private. `Report.json` and `Report.rulesLabel` are unchanged, and so are `RunReport`, the verdict and the JSON document.

For each call the search finds:

- If the text was only printed, run `effected schema build` or `effected schema check` instead and let it print; under GitHub Actions it also appends the step summary.
- If your own front end needs a report, render it from the `RunReport` you already hold: `schemas` (each with `outcome`, `change`, `version`, `nextVersion`, `findings`), `catalog` and `orphaned`. `Report.json` gives the same data as the stable document.
- A drift let through by `onDrift: "warn"` was what `Report.warnings` listed. Find it as a schema whose `verdict` is `drift` in a report whose `onDrift` is `warn` and whose `gateFailed` is false.
