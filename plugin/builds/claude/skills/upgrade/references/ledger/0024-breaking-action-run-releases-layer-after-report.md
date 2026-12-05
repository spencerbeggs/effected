---
id: "0024"
title: "Action.run releases its layer after the failure report, and a failing release only warns"
kind: breaking
shows: behavioural
applies:
  "@effected/github-actions": ">=0.40.0"
detect:
  - "Action\\.run\\("
exclude:
  - "**/dist/**"
changesets: ["kit-telemetry-github-actions"]
---

`Action.run` now holds the `layer` you pass it open until the program has finished and its failure, if any, has been reported, and only then releases it. The compiler sees no change; only a run does.

- A finalizer in that layer now sees the run's real exit. If one branches on success or failure (a post-run summary, a status update), check that it now treats a failed run as failed.
- A layer finalizer that fails no longer fails the step. It prints one `::warning::` line with the rendered cause, and the exit code is unchanged. If the action relied on a failing cleanup, such as a cache save or an artifact upload, to turn the step red, move that work into the program and check its result there.
- A tracer or exporter in the layer is released after the failure report, so its final flush carries the failing run's spans.

Check the run's ordering against the installed `Action.run` TSDoc.
