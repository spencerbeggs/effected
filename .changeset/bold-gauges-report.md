---
"@effected/bundler": minor
---

## Breaking Changes

### `verbose` is replaced by `pluginTimings`

`BundlerBuildOptions.verbose` is gone. It measured gzip sizes and turned on rolldown's plugin-timings check; gzip sizes are now always measured. A caller that passed `verbose: true` to see plugin timings passes `pluginTimings: true` instead, and one that passed `verbose: false` drops the field.

The build report also gains a meta pass: the files it wrote are listed per pass under the new `META_GROUP` (the empty string), and a pass that did not finish carries `ok: false`.

### `renderCiAnnotations` is removed

The bundler no longer renders workflow annotations from a build report. The `effected` CLI prints them from its own view; code that called it formats the report's diagnostics itself, with `GithubAnnotation` from `@effected/cli-kit`.

## Features

### Live build progress

`BundlerBuildOptions.onProgress` receives `BundlerProgress` events as the build runs: `Planned` once, naming each group's passes, then `PassStarted` and `PassDone` per pass. A failure or defect in the callback is dropped, so a front end's drawing cannot end a build. A `buildTargetGroups` seam is handed a `PassTracking` to report its passes through.

### Action build progress

`ActionBuilder` reports `ActionProgress` events, one per `ActionStep`, as an action builds. `ActionBuildResult` gains optional fields, among them `persistedTo`, and every `BundleResult` names its `entry`, a failed one included.

### Sizes in the build journal

- A `build` line in the journal carries optional per-group `sizes` (`GroupSize`), and action builds append a new `action` event.
- `BuildJournal.previous` reads a package's last successful build, so a caller can show size deltas.
