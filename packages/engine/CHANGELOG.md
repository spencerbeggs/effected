# @effected/engine

## 0.30.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Refactoring

- The schema commands strip a byte order mark with `ByteOrderMark` from `@effected/source`, with no change in behaviour [#1862][#1862]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.16.1 | 0.17.0 |
| @effected/files | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/jsonc | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/jsonl | dependency | updated | 0.23.1 | 0.23.2 |
| @effected/kit | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/schemastore | dependency | updated | 0.39.1 | 0.39.2 |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/workspaces | dependency | updated | 0.54.1 | 0.54.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.30.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.16.0 | 0.16.1 |
| @effected/files | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/jsonc | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/jsonl | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/kit | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/schemastore | dependency | updated | 0.39.0 | 0.39.1 |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/workspaces | dependency | updated | 0.54.0 | 0.54.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.30.0

### Breaking Changes

#### `ConfigLoadError` is now `SchemastoreConfigLoadError`

- The error class exported from `@effected/engine/schema` has a new name, and its `_tag` and Schema identifier change with it. Its `path`, `reason` and message are unchanged.

- **Migration:** rename the import, and change every match on the old tag.

```typescript
import { SchemastoreConfigLoadError } from "@effected/engine/schema";
import { Effect } from "effect";

program.pipe(
  Effect.catchTag("SchemastoreConfigLoadError", (error: SchemastoreConfigLoadError) => Effect.logError(error.message)),
);
```

#### `RunOptions` is now `RunnerOptions`

- The options interface of `Runner.run`, exported from `@effected/engine/schema`, has a new name. Its fields are unchanged.

- **Migration:** rename the type import. [#1836][#1836]

#### `DocumentDiff` is now `DocumentLineDiff`

- The schema class exported from `@effected/engine/schema` as `DocumentDiff` is now `DocumentLineDiff`, its schema identifier included. Its fields are unchanged.

- **Migration:** rename the import.

#### `BuildRun.run` fails with `BuildConfigError`

- The error for a structurally invalid build config in the `BuildRun.run` error channel is now `BuildConfigError`, renamed from `ConfigValidationError` in `@effected/bundler`.

- **Migration:** change `Effect.catchTag("ConfigValidationError", ...)`, and any other match on that tag, to `"BuildConfigError"`. [#1833][#1833]

#### `schema check` under `warn` reports drift as stale

- A schema run under `onDrift: "warn"` in check mode now reports a drifted document that a build would write with the outcome `would-write`, not `drift`. The run's verdict is then `stale`, and the stale count includes that document. The schema's own `verdict` stays `drift`, and a build is unchanged.

- **Migration:** code that found drifted documents by `outcome === "drift"` under `warn` must read the schema's `verdict` instead. A check that should pass must have the documents built first. [#1829][#1829]

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Bug Fixes

- When `StepSummary.append` cannot update `GITHUB_STEP_SUMMARY`, the warning now carries the error in the log entry's cause instead of its message, so an application's cause redactor applies to it
- The warning for a build journal that cannot be used is now a fixed string naming `.cache/effected/build.jsonl`, with the failure in the log entry's cause. It no longer holds the workspace's absolute path or the error's text [#1839][#1839]

### Documentation

- The documentation of `Runner.run` now names `options.override`, not `options.policy`, as what overrides each schema's drift rules [#1831][#1831]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.15.4 | 0.16.0 |
| @effected/files | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/jsonc | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/kit | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/schemastore | dependency | updated | 0.38.4 | 0.39.0 |
| @effected/source | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/workspaces | dependency | updated | 0.53.9 | 0.54.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1831]: https://github.com/spencerbeggs/effected/pull/1831

[#1833]: https://github.com/spencerbeggs/effected/pull/1833

[#1836]: https://github.com/spencerbeggs/effected/pull/1836

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.29.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.15.3 | 0.15.4 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/workspaces | dependency | updated | 0.53.8 | 0.53.9 |

## 0.29.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.15.2 | 0.15.3 |
| effect | dependency | updated | 4.2.1 | 4.2.2 |

[#1802][#1802]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1802]: https://github.com/spencerbeggs/effected/pull/1802

## 0.29.0

### Breaking Changes

#### Library error types are no longer re-exported

- `@effected/engine/schema` no longer exports `CanonicalJsonError`, `InstanceValidatorError`, `SchemaConversionError`, `SchemaFileReadError`, `SchemaFileWriteError`, `SchemaValidatorError` or `UndeclaredAnnotationKeyError`

- `@effected/engine/build` no longer exports `AppendError`

- **Migration:** import the schema error types from `@effected/schemastore` and `AppendError` from `@effected/jsonl`.

#### `BuildWatch.target` declares `NotAnActionError` for an action only

- **Migration:** delete a `NotAnActionError` handler on a `"package"` target, which no longer compiles and never ran.

### Bug Fixes

- An action build that cannot read or write the build journal logs a warning naming the file, where it logged only a debug line. The build's verdict is unaffected. [#1793][#1793]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.15.1 | 0.15.2 |
| @effected/files | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/schemastore | dependency | updated | 0.38.3 | 0.38.4 |
| @effected/workspaces | dependency | updated | 0.53.7 | 0.53.8 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1793]: https://github.com/spencerbeggs/effected/pull/1793

## 0.28.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/files | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/schemastore | dependency | updated | 0.38.2 | 0.38.3 |
| @effected/workspaces | dependency | updated | 0.53.6 | 0.53.7 |

## 0.28.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.14.5 | 0.15.0 |
| @effected/files | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/schemastore | dependency | updated | 0.38.1 | 0.38.2 |
| @effected/workspaces | dependency | updated | 0.53.5 | 0.53.6 |

## 0.28.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.14.4 | 0.14.5 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/workspaces | dependency | updated | 0.53.4 | 0.53.5 |

## 0.28.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.14.3 | 0.14.4 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/workspaces | dependency | updated | 0.53.3 | 0.53.4 |

## 0.28.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.14.2 | 0.14.3 |
| @effected/files | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/schemastore | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/workspaces | dependency | updated | 0.53.2 | 0.53.3 |

## 0.28.1

### Bug Fixes

- `effected action build --watch` no longer sometimes builds a second time on macOS right after its first build. The event for the `.github` directory the build had just created was read as a changed file inside it, reported as `rebuilding: .github/.github`.
- A change to the package directory itself, such as its permissions, no longer starts a rebuild in `--watch`.
- `effected schema validate`, the `schema_validate` MCP tool and `AjvInstanceValidator` name the key in a finding about a property the document does not allow. The finding points at the object that holds the key, so the key itself was missing. [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.14.1 | 0.14.2 |
| @effected/files | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/kit | dependency | updated | 0.24.1 | 0.25.0 |
| @effected/schemastore | dependency | updated | 0.37.4 | 0.38.0 |
| @effected/workspaces | dependency | updated | 0.53.1 | 0.53.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.28.0

### Features

- `effected schema validate` and the `schema_validate` MCP tool validate against JSON Schema draft 2020-12 documents as well as Draft-07, chosen by the document's `$schema`. `effected schema check` and `build` still hold a published document to Draft-07

### Bug Fixes

- A document of any other draft is refused with a message that names the draft (`SchemaResolutionError`, exit `2`), instead of the generic `Instance validation engine failed` (exit `3`)
- A payload keeps its `$schema` when the document declares that property under `then`, `else` or `dependentSchemas`. It was stripped before, so a branch that required it failed [#1744][#1744]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.14.0 | 0.14.1 |
| @effected/kit | dependency | updated | 0.24.0 | 0.24.1 |
| @effected/workspaces | dependency | updated | 0.53.0 | 0.53.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1744]: https://github.com/spencerbeggs/effected/pull/1744

## 0.27.0

### Breaking Changes

#### `ActionRun.run` can fail with `ManifestPathError`

- The error union of `ActionRun.run` gains `ManifestPathError`, raised when `[action] manifest` in `effected.toml` points outside the workspace root. A handler that matches the union exhaustively must handle it.

- **Migration:** add a `ManifestPathError` branch. Treat it as a config error, the way `PersistPathError` is treated. [#1739][#1739]

### Bug Fixes

#### `effected schema validate` keeps `$schema` for a union document

- A document whose root is a `Schema.Union`, emitted as a root `anyOf` of `$ref`s whose branches each declare and require `$schema`, no longer has the payload's `$schema` stripped before validation. The check for a declared `$schema` now follows `anyOf` and `oneOf` members as well as `$ref` and `allOf`, so a valid payload is no longer reported as missing `$schema` in every branch. [#1741][#1741]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.13.2 | 0.14.0 |
| @effected/kit | dependency | updated | 0.24.0 | 0.24.0 |
| @effected/workspaces | dependency | updated | 0.52.6 | 0.53.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1739]: https://github.com/spencerbeggs/effected/pull/1739

[#1741]: https://github.com/spencerbeggs/effected/pull/1741

## 0.26.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.13.1 | 0.13.2 |
| @effected/files | dependency | updated | 0.13.0 | 0.13.0 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/kit | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/schemastore | dependency | updated | 0.37.4 | 0.37.4 |
| @effected/workspaces | dependency | updated | 0.52.5 | 0.52.6 |

## 0.26.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.13.0 | 0.13.1 |
| @effected/files | dependency | updated | 0.13.0 | 0.13.0 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/kit | dependency | updated | 0.23.0 | 0.23.0 |
| @effected/schemastore | dependency | updated | 0.37.4 | 0.37.4 |
| @effected/workspaces | dependency | updated | 0.52.4 | 0.52.5 |

## 0.26.0

### Features

- `BuildRunResult` has a new optional `failureOutput`: the tail of a child process's output that the failure which crashed the build carried beyond its message, such as what a config dependency's hook replay printed while the manifest resolved. It is for a front end to show beneath `issues.failure`. It never enters `issues`, `issues.json` or a journal line, and is absent when the build did not crash or its failure carried no output.
- The `effected.engine.BuildRun.run` span ends with a stand-in for the answer, so a crashed build's `failureOutput` never reaches a tracer. [#1682][#1682]

#### An action build reports a raw control byte in a bundle

- `effected action build` (and the `action_build` MCP tool) now reads each bundle it writes and reports a raw C0 control byte other than tab, newline and CR, or a DEL, as the warning `BUNDLE_CONTROL_BYTES`. The warning names the bundle file, gives the byte offset, line and column of each of the first ten such bytes, and quotes the text around the first three, with each control shown as an escape. A NUL makes git treat a committed bundle as binary and hide its diff, and a text lint refuses any control byte, so a bundler that prints an escape raw no longer goes unnoticed. `ActionValidation.checkBundleBytes` is the check on its own.

- It is a warning, not an error, like the bundle size check: the bundle still loads and runs, and the cause may be a dependency's source. In strict mode, which CI turns on, it fails the build as every warning does. `--no-validate`, or `validate: false` over MCP, skips it with the size check.

- No bundler option prevents it: rolldown's `output.charset: "ascii"` escapes only non-ASCII characters, and a control character is ASCII. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.12.4 | 0.13.0 |
| @effected/kit | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/workspaces | dependency | updated | 0.52.3 | 0.52.4 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.25.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.12.3 | 0.12.4 |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/workspaces | dependency | updated | 0.52.2 | 0.52.3 |

## 0.25.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.12.2 | 0.12.3 |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/workspaces | dependency | updated | 0.52.1 | 0.52.2 |

## 0.25.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.12.1 | 0.12.2 |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/schemastore | dependency | updated | 0.37.3 | 0.37.4 |
| @effected/workspaces | dependency | updated | 0.52.0 | 0.52.1 |

## 0.25.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.12.0 | 0.12.1 |
| @effected/files | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/jsonl | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/kit | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/schemastore | dependency | updated | 0.37.2 | 0.37.3 |
| @effected/source | dependency | updated | 0.5.0 | 0.5.1 |
| @effected/workspaces | dependency | updated | 0.51.2 | 0.52.0 |

## 0.25.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.20.0 | 0.21.0 |

## 0.25.0

### Features

- `./build` re-exports `AppendError` and `./schema` re-exports `CanonicalJsonError`, `InstanceValidatorError`, `SchemaConversionError`, `SchemaFileReadError`, `SchemaFileWriteError`, `SchemaValidatorError` and `UndeclaredAnnotationKeyError`, the errors `BuildRun.run`, `SchemaRun.run` and `SchemaValidate.run` fail with, so a front end names them through the engine

### Bug Fixes

- An action build with `check` reads the build journal read-only, so a drift check no longer creates `.cache/effected/build.jsonl` [#1591][#1591]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/files | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/schemastore | dependency | updated | 0.37.1 | 0.37.2 |
| @effected/workspaces | dependency | updated | 0.51.1 | 0.51.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.24.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.10.0 | 0.10.1 |
| @effected/files | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/kit | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/schemastore | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/workspaces | dependency | updated | 0.51.0 | 0.51.1 |

## 0.24.0

### Breaking Changes

#### Span names carry the `effected.engine` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.engine.Module.operation`: `ActionInit.write` is now `effected.engine.ActionInit.write`. The per-item `Runner.syncFile` and `Runner.syncCatalog` spans now declare the `Debug` level.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name.

### Features

- New metrics `effected.engine.build.duration` (seconds per build run, tagged `outcome`: `ok`, `failed` or `cancelled`) and `effected.engine.build.issues` (issues in a run's final report, tagged `severity`: `error`, `warning` or `suppressed`) [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.9.1 | 0.10.0 |
| @effected/files | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/jsonc | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/jsonl | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/kit | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/schemastore | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/workspaces | dependency | updated | 0.50.0 | 0.51.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.23.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.9.0 | 0.9.1 |

## 0.23.0

### Breaking Changes

#### `BuildProgress` reports the build as it happens

- The after-the-fact `PassDone` event, read from the report once the bundler returned, is gone. `BuildProgress` now forwards the bundler's live `Planned`, `PassStarted` and `PassDone` events between `Started` and `Done`. A consumer that matched on the old `PassDone` shape must match the new one, and one that waited for all passes at the end now sees each as it ends.

#### `BuildRunInput.verbose` is now `pluginTimings`

- `verbose` is renamed `pluginTimings` and is optional. It no longer measures gzip sizes, which are always measured; it turns on rolldown's plugin-timings check for a profiling session.

#### `Report.human`, `Report.markdown` and `Report.warnings` are removed

- `@effected/engine/schema` no longer renders a schema report as text. `Report.json` and `rulesLabel` stay. The `effected` CLI draws these reports itself now; code that called the removed functions must format the report's fields instead.

#### `renderCiAnnotations` is no longer re-exported

- `@effected/engine/build` drops its re-export of the bundler's `renderCiAnnotations`, which the bundler removes.

### Features

- `ActionRunProgress` reports an action build step by step.
- `SchemaProgress`'s `Started` carries the optional `configPath` the run loaded.
- Build and action results carry optional `wallMs`, `previous` (each group's size in the last successful build) and, for actions, `package` and `at`. Build results also name the config's `formats`, `bundled` and `external` lists.
- An action build appends an `action` line to the build journal, as a package build appends its own.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.8.0 | 0.9.0 |

## 0.22.0

### Breaking Changes

- A failed atomic read or write now keeps `@effected/files`' typed error as the package's own error `cause`: `ConfigFileWriteError`, `PackageJsonWriteError`, `SchemaFileWriteError`, `SectionFileError`, `PersistLocalError` and `ScaffoldWriteError` carry an `AtomicFileWriteError` (or, for `SectionFileError` on a read, an `AtomicFileReadError`) rather than its unwrapped `PlatformError`. Read the platform reason at `cause.cause.reason` instead of `cause.reason`, and the failed step at `cause.operation`. A parent directory the package creates itself still fails with the bare `PlatformError` as `cause`.
- Runs on Effect 4.2.0: its exact `effect` dependency (and any `@effect/*` one) moves from 4.1.7 to 4.2.0, so a workspace that installs it beside kit libraries needs `effect` 4.2 as well.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.12 | 0.8.0 |
| @effected/files | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/jsonc | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/kit | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/schemastore | dependency | updated | 0.35.1 | 0.36.0 |
| @effected/workspaces | dependency | updated | 0.49.9 | 0.50.0 |

## 0.21.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.11 | 0.7.12 |
| @effected/kit | dependency | updated | 0.16.0 | 0.16.0 |
| @effected/workspaces | dependency | updated | 0.49.8 | 0.49.9 |

## 0.21.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.10 | 0.7.11 |
| @effected/files | dependency | updated | 0.8.0 | 0.8.1 |
| @effected/kit | dependency | updated | 0.16.0 | 0.16.0 |
| @effected/workspaces | dependency | updated | 0.49.7 | 0.49.8 |

## 0.21.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.9 | 0.7.10 |
| @effected/files | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/kit | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/schemastore | dependency | updated | 0.35.0 | 0.35.1 |
| @effected/workspaces | dependency | updated | 0.49.6 | 0.49.7 |

## 0.21.0

### Breaking Changes

#### The run report carries rules and an action

- `SchemaReport.published` and `SchemaReport.policy` are removed. Each schema now reports `rules`, the resolved `ChangeRules` it was held to, and `action`: `write`, `bump` or `refuse`. `verdict` is `drift` exactly when `action` is not `write`. `nextVersion` is set for a `bump`, and still for any contract change on a pinned version.

- `RunReport.policy` is replaced by `override`, a `RunOverride` (`{ drift?, allow? }`) that is present only when a flag replaced the rules. In `RunReport.Json` this is `drift: { onDrift, override? }`, which replaces `drift: { onDrift, policy? }`.

- `RunOptions.policy` is replaced by `override`. `SchemaRunInput.drift` takes a preset (`open`, `semantic` or `strict`). The new `allow` names the kinds of change that write whatever the rules say. `force` means `drift: "open"`. `ConflictingFlagsError` now means `force` beside a `drift` other than `open`. `SchemaChecked` gains `action`.

- The human report labels each schema `[rules semantic]`, with a preset's name or the rules spelled out. A drift line says what the rules call for: `DRIFT contract at 1.2, needs a version bump → suggest 1.3`, or `DRIFT contract, refused by its rules`. The step summary's `published` column is now `rules`.

### Features

- `Report.rulesLabel(rules)` renders rules as a short label. The config loader checks each target's `changes` rules in a forged config.

#### Name each keyword a schema change touches

- `DocumentDiff.changes(existing, next)` lists every keyword-level difference between two schema documents. Each `KeywordChange` gives the JSON pointer (`path`), the `keyword`, its `kind` (`annotation` or `contract`), the `change` (`added`, `removed` or `changed`) and, for a declared non-standard keyword, its `family`. It runs the same walk as `DocumentDiff.classify` and shares its keyword tables, so each entry's `kind` is how `classify` counts that difference. The list is capped (50 entries by default, set with `limit`), `total` counts every difference, and the walk stays linear in the size of the documents. `annotationEdits` lists every kind of annotation edit the walk found, past the cap too. `DocumentDiff.changesOfText(existing, next)` runs the same walk over two documents' JSON text and returns `Option.none()` when either side does not parse.

- `KeywordFamilies.familyOf(key)` returns the declared family of a keyword as an `Option` of `KeywordFamily` (`vscode`, `taplo`, `tombi`, `intellij` or `ai`). `@effected/plugin` re-exports the `KeywordFamily` type.

#### See what `effected schema` replaced

- Each `SchemaReport` in the `--format=json` document and in the `schema_check` / `schema_build` MCP result now has an optional `changes` field. It is present when `change` is `annotations` or `contract` and both documents parse. The human report lists up to ten of those changes under each `written`, `would write` and `DRIFT` line (for example `removed description (annotation) at /properties/name/description`), then a count of the rest. A lost `title` or `description` is therefore named even when the drift policy writes it freely. Exit codes and verdicts are unchanged.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.8 | 0.7.9 |
| @effected/files | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/kit | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/schemastore | dependency | updated | 0.34.1 | 0.35.0 |
| @effected/workspaces | dependency | updated | 0.49.5 | 0.49.6 |

## 0.20.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.7 | 0.7.8 |
| @effected/files | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/kit | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/schemastore | dependency | updated | 0.34.0 | 0.34.1 |
| @effected/workspaces | dependency | updated | 0.49.4 | 0.49.5 |

## 0.20.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.6 | 0.7.7 |
| @effected/files | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/schemastore | dependency | updated | 0.33.2 | 0.34.0 |
| @effected/workspaces | dependency | updated | 0.49.3 | 0.49.4 |

## 0.20.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.5 | 0.7.6 |
| @effected/files | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/schemastore | dependency | updated | 0.33.1 | 0.33.2 |

## 0.20.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.4 | 0.7.5 |
| @effected/files | dependency | updated | 0.3.0 | 0.3.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/schemastore | dependency | updated | 0.33.1 | 0.33.1 |
| @effected/workspaces | dependency | updated | 0.49.2 | 0.49.3 |

## 0.20.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.3 | 0.7.4 |
| @effected/files | dependency | updated | 0.3.0 | 0.3.0 |
| @effected/jsonl | dependency | updated | 0.20.0 | 0.20.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/schemastore | dependency | updated | 0.33.1 | 0.33.1 |
| @effected/workspaces | dependency | updated | 0.49.1 | 0.49.2 |

## 0.20.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.2 | 0.7.3 |

## 0.20.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.1 | 0.7.2 |
| @effected/jsonl | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/workspaces | dependency | updated | 0.49.0 | 0.49.1 |

## 0.20.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.7.0 | 0.7.1 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/workspaces | dependency | updated | 0.48.2 | 0.49.0 |

## 0.20.0

### Breaking Changes

- `ActionRunInput.check` is a new required field, so every programmatic `ActionRun.run` call must pass `check` (`false` for a plain build).
- `ActionRun.run` propagates `PersistPathError`, `CheckUnavailable` and `NoOutput` from `@effected/bundler`. Callers that handle `ActionRun.run` errors exhaustively must handle these.

### Features

#### Check and local-only actions

- `ActionRun.run` supports `check`: it writes nothing, and a check that finds drift still succeeds, answering the verdict `"failed"` with the drift in `result.drift`.
- `ActionInit` takes `local`, scaffolding a local-only action: `[action.persistLocal]` with `base = "workspace"` and `dist = false`, plus a `.gitignore` for the staging directory.

### Bug Fixes

- `--watch` excludes `.action-staging` from its watched paths and resolves the persist path by `base`, so a dist-less action no longer retriggers itself.
- `--watch` ignores the `.effected-<random>.tmp` atomic-write temporaries at any depth, so persisting act templates no longer triggers a rebuild.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.6.2 | 0.7.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/workspaces | dependency | updated | 0.48.1 | 0.48.2 |

## 0.19.0

### Features

#### BuildWatch

- `@effected/engine/build` gains `BuildWatch`, the watch loop behind `effected package build --watch` and `effected action build --watch`.

- `BuildWatch.run` watches a package directory (plus the root config tier when the package is not the workspace root), debounces events into batches, and runs one build at a time. Changes made during a build become a single follow-up build.

- `BuildWatch.target` resolves the directories a watch covers. `BuildWatch.packageExcludes` adds the in-package `[package.build.meta] localPaths` directories a package build copies its API model into, and `BuildWatch.actionExcludes` adds an action's enabled `persistLocal.path`, unless `persist: false`.

- `DEFAULT_EXCLUDES` lists what every watched build ignores: `dist`, `node_modules`, `.turbo`, `.git`, `.cache` and the other files a build writes, so a build never triggers itself.

- The types `WatchTrigger`, `BuildWatchOptions` and `WatchTarget` are exported alongside.

## 0.18.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.6.1 | 0.6.2 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/workspaces | dependency | updated | 0.48.0 | 0.48.1 |

## 0.18.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/schemastore | dependency | updated | 0.33.0 | 0.33.1 |
| @effected/workspaces | dependency | updated | 0.47.1 | 0.48.0 |

## 0.18.0

### Features

- `ConfigLoader.load` resolves `effect/Schema` beside the config, through the same jiti that loaded it, and returns its generator as the new `LoadedConfig.toJsonSchemaDocument`.
- `RunOptions.toJsonSchemaDocument` is new, and `SchemaRun` lowers schemas with it, falling back to the tool's own `effect` copy when none resolves beside the config.
- `SchemaRunDeps.toJsonSchemaDocument` is new. A caller that loads the config itself and passes it in through `importModule` uses it to hand over the generator that load resolved.
- `effected action init` now opens the `effected.toml` it scaffolds with a `#:schema` directive naming the published `effected.toml` JSON Schema, so tombi, taplo and other TOML editors complete and validate it.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/schemastore | dependency | updated | 0.32.0 | 0.33.0 |
| @effected/workspaces | dependency | updated | 0.47.0 | 0.47.1 |

## 0.17.2

### Bug Fixes

- The schemastore version-mismatch remedy now names the `@effected/plugin` authoring surface as the way to build a config the tool's version check accepts

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.4.1 | 0.5.0 |
| @effected/files | dependency | updated | 0.3.0 | 0.3.0 |
| @effected/jsonl | dependency | updated | 0.19.0 | 0.19.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/schemastore | dependency | updated | 0.32.0 | 0.32.0 |
| @effected/workspaces | dependency | updated | 0.47.0 | 0.47.0 |
| effect | dependency | updated | 4.1.3 | 4.1.4 |

## 0.17.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.4.0 | 0.4.1 |
| @effected/files | dependency | updated | 0.3.0 | 0.3.0 |
| @effected/jsonl | dependency | updated | 0.19.0 | 0.19.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/schemastore | dependency | updated | 0.32.0 | 0.32.0 |
| @effected/workspaces | dependency | updated | 0.46.0 | 0.47.0 |

### Maintenance

- Pins every `@effected/*` dependency to the exact version the tool was built and tested with, so a newer kit patch never reaches an installed tool without a release of the tool. Each library's kit peers resolve from these pins, so a consumer's other kit versions no longer split the tool's graph.

## 0.17.0

### Breaking Changes

- `BuildRun.run` can now fail with `BuildLockTimeoutError`. A caller that handles the run's failures by tag adds that case; a `BuildProgress` consumer that matches exhaustively adds `Waiting`.

### Features

#### A build of one package waits for another

- `BuildRun.run` serialises builds of the same package on a lock under `.cache/effected/locks`, so a second build waits instead of cleaning `dist` under the first. A lock whose process is dead is reclaimed, and the lock is released on failure or interruption.

- `BuildLockHolder` describes the process holding the lock: its pid, working directory and start time

- `BuildLockOptions` sets how a build waits, and `BuildRunDeps.lock` carries it

- `BuildLockTimeoutError` is the failure when the lock is held for the whole wait

- `BuildProgress` gains a `Waiting` variant, sent to `onProgress` while the build waits, with the lock path and the holder as an `Option`

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/schemastore | dependency | updated | 0.32.0 | 0.32.0 |
| @effected/workspaces | dependency | updated | 0.45.0 | 0.46.0 |

## 0.16.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.2.1 | 0.3.0 |
| @effected/files | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/jsonc | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/jsonl | dependency | updated | 0.18.1 | 0.19.0 |
| @effected/kit | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/schemastore | dependency | updated | 0.31.1 | 0.32.0 |
| @effected/source | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/workspaces | dependency | updated | 0.44.2 | 0.45.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.15.1

### Bug Fixes

- `@effected/engine` now peers `typescript` (`7.1.0-beta || 7.1.1-rc || >=7.1.0 <8`) and `@types/node` (`^26.6.0`). It depends on `@effected/bundler`, which requires both, but did not declare them itself, so installing the engine on its own left both of the bundler's required peers unmet. The engine imports nothing from either. Installs of `@effected/plugin`, `@effected/cli` or `@effected/mcp` are unchanged, because each already declared these peers. [#1318][#1318]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.2.0 | 0.2.1 |
| @effected/jsonl | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/schemastore | dependency | updated | 0.31.0 | 0.31.1 |
| @effected/workspaces | dependency | updated | 0.44.1 | 0.44.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.15.0

### Breaking Changes

#### `[package.tsdoctor]` is `[package.bundle]`

- `effected package build` and the `package_build` MCP tool read the documentation-manifest table of `effected.toml` as `[package.bundle]`. The old `[package.tsdoctor]` table fails the build, and the error says it was renamed.

- The emitted sidecar and its source files are `bundle.json`, not `tsdoctor.json`

- A source file still named `tsdoctor.json` is not read, and the build warns `bundle-manifest-retired-source`

- Rename the table and `git mv` each `tsdoctor.json` to `bundle.json`

### Features

- `effected action init` and the `action_init` MCP tool scaffold a `tsconfig.json` that extends `@effected/plugin/tsconfig/action.json` [#1310][#1310]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/workspaces | dependency | updated | 0.44.0 | 0.44.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.14.0

### Features

#### Scaffold a GitHub Action

- `effected action init` and the `action_init` MCP tool scaffold a new GitHub Action in a package directory: the `[action]` table of `effected.toml`, `action.yml`, `src/main.ts`, `src/program.ts` and `tsconfig.json`, ready for `effected action build`.

- It refuses, writing nothing, when any of those files exists, unless `--force` is given. `--force` never overrides a conflict

- It always refuses a symbolic link, a case variant of a target name, or a write outside the package directory

- It edits no `package.json`: it reports the missing dependencies to add instead

- The command exits 0 on success, 2 on a refusal and 3 when the run cannot finish [#1295][#1295]

- Adds a `./build` subpath with `BuildRun` and `ActionRun`, the engine side of package and action builds, and their result classes `BuildRunResult` and `ActionRunResult`; it also re-exports the bundler's `ActionValidation`, whose `isCI` answers the CI question the way `@effected/env` does [#1249][#1249]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bundler | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/files | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/schemastore | dependency | updated | 0.30.0 | 0.31.0 |
| @effected/workspaces | dependency | updated | 0.43.0 | 0.44.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1249]: https://github.com/spencerbeggs/effected/pull/1249

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.13.0

### Features

- `effected schema build` writes schema documents and catalog files atomically (#1234). A reader sees the old file or the new one, though a build still writes several files in turn.

- `syncFile` now fails with `SchemaFileWriteError` naming the slice the user asked for, rather than a bare platform error naming a temp.

- The output directories need write permission. [#1237][#1237]

- New `@effected/engine/schema` subpath: the schema runner, report schemas, config loader, validators and version check that back `effected schema build|check|validate` and the matching MCP tools. [#1233][#1233]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/kit | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/schemastore | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/source | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/files | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

## 0.12.0

### Breaking Changes

- `@effected/engine` is now the `effected` tool's shared engine, not the kit's cross-front-end primitives library. That library moved to `@effected/kit` with the same exports; anything that imports or depends on `@effected/engine` for it must move to `@effected/kit`. Under `catalog:effected` the old name now resolves to this package, so the break shows as missing imports at build, not at install.

### Features

- `Identity.report` and the `IdentityReport` schema class: the identity the `effected` command and the `effected-mcp` server both report. [#1229][#1229]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.11.0 | 0.12.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229
