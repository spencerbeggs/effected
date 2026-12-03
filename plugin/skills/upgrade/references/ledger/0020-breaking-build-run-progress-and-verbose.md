---
id: "0020"
title: "Build progress is live per pass, and the build's verbose option is gone"
kind: breaking
shows: typed
applies:
  "@effected/engine": ">=0.23.0"
  "@effected/bundler": ">=0.9.0"
detect:
  - "BuildProgress"
  - "BuildRunInput"
  - "_tag: \"PassDone\"|_tag === \"PassDone\"|case \"PassDone\""
  - "(BuildRun\\.run|Bundler\\.build)\\([^)]*verbose"
  - "renderCiAnnotations"
changesets: ["bold-gauges-report", "calm-frames-print"]
closes: [1485]
---

Only code that calls `BuildRun.run` from `@effected/engine/build` or `Bundler.build` from `@effected/bundler` itself is affected. A project that only runs `effected package build` has nothing to do here.

- Drop `verbose` from the input of `BuildRun.run` and from `Bundler.build`'s options. Sizes, gzip included, are always measured. If you passed it to get rolldown's plugin timings, pass `pluginTimings: true` instead.
- Re-read your `onProgress` handler against the installed `BuildProgress`. The engine now forwards the bundler's own events as they happen: `Planned` once, naming each group's passes, then a `PassStarted` and a `PassDone` for each group and pass. `PassDone` carries the pass's timing, sizes and whether it succeeded, and the meta pass reports under the group `""` (`META_GROUP`). A handler that switched on every tag needs the two new cases; one that waited for `PassDone` after the build returned now gets it during the build.
- `renderCiAnnotations` is removed from `@effected/bundler` and `@effected/engine/build`. Format a report's diagnostics yourself with `GithubAnnotation.format` from `@effected/cli-kit`, or let `effected package build` print them under CI.
- A progress callback that fails or dies no longer ends the build: its failure is dropped. Do not rely on it to abort a run.

`ActionRun.run` gained the same kind of callback (`ActionRunProgress`), and both results carry optional `wallMs` and `previous` (the last successful build's sizes). An action build that is not a check now appends an `action` line to `.cache/effected/build.jsonl`; a reader of that journal must accept the new event and the optional `sizes` on a `build` line.
