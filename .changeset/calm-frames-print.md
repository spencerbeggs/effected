---
"@effected/engine": minor
---

## Breaking Changes

### `BuildProgress` reports the build as it happens

The after-the-fact `PassDone` event, read from the report once the bundler returned, is gone. `BuildProgress` now forwards the bundler's live `Planned`, `PassStarted` and `PassDone` events between `Started` and `Done`. A consumer that matched on the old `PassDone` shape must match the new one, and one that waited for all passes at the end now sees each as it ends.

### `BuildRunInput.verbose` is now `pluginTimings`

`verbose` is renamed `pluginTimings` and is optional. It no longer measures gzip sizes, which are always measured; it turns on rolldown's plugin-timings check for a profiling session.

### `Report.human`, `Report.markdown` and `Report.warnings` are removed

`@effected/engine/schema` no longer renders a schema report as text. `Report.json` and `rulesLabel` stay. The `effected` CLI draws these reports itself now; code that called the removed functions must format the report's fields instead.

### `renderCiAnnotations` is no longer re-exported

`@effected/engine/build` drops its re-export of the bundler's `renderCiAnnotations`, which the bundler removes.

## Features

- `ActionRunProgress` reports an action build step by step.
- `SchemaProgress`'s `Started` carries the optional `configPath` the run loaded.
- Build and action results carry optional `wallMs`, `previous` (each group's size in the last successful build) and, for actions, `package` and `at`. Build results also name the config's `formats`, `bundled` and `external` lists.
- An action build appends an `action` line to the build journal, as a package build appends its own.
