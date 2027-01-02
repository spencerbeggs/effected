# @effected/cli

## 0.41.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.45.1 | 0.45.2 |
| @effected/engine | dependency | updated | 0.30.1 | 0.30.2 |
| @effected/env | dependency | updated | 0.16.1 | 0.16.2 |
| @effected/github-commands | dependency | updated | 0.11.2 | 0.11.3 |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/kit | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/walker | dependency | updated | 0.41.1 | 0.41.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.41.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.45.0 | 0.45.1 |
| @effected/engine | dependency | updated | 0.30.0 | 0.30.1 |
| @effected/env | dependency | updated | 0.16.0 | 0.16.1 |
| @effected/github-commands | dependency | updated | 0.11.1 | 0.11.2 |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/kit | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/walker | dependency | updated | 0.41.0 | 0.41.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.41.0

### Breaking Changes

#### The config load failure line has a new error name

- When a schemastore config fails to load, the line written to stderr now begins `✗ SchemastoreConfigLoadError:` where it began `✗ ConfigLoadError:`. The exit code is still `2`.

- **Migration:** update any script or CI step that matches the old text. [#1836][#1836]

#### `schema check` under `warn` reports drift as stale

- `effected schema check --on-drift=warn` now reports a drifted document that a build would write as `would-write`, not `drift`. The run is then `stale` and exits `1` where it could exit `0`, and the stale count includes that document. The schema's own `verdict` stays `drift`, and `effected schema build` is unchanged.

- **Migration:** run `effected schema build` and commit the result before the check. A script that read `outcome` for drift must read `verdict` instead. [#1829][#1829]

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Bug Fixes

- A warning whose failure is carried as the log entry's cause now prints that reason on stderr after the message. The entry itself no longer holds the error's text
- The debug line for a schemastore config that fails to load is now `the schemastore config failed to load`, with the error as its cause, not the error's stack as the message [#1839][#1839]
- A warning's reason on stderr now comes from `CliLogger` itself. An interrupt-only cause no longer adds `: interrupted`, and an entry with no message prints its reason without a leading colon [#1839][#1839]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.44.1 | 0.45.0 |
| @effected/engine | dependency | updated | 0.29.2 | 0.30.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/github-commands | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/kit | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1836]: https://github.com/spencerbeggs/effected/pull/1836

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.40.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.44.0 | 0.44.1 |
| @effected/engine | dependency | updated | 0.29.1 | 0.29.2 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |

## 0.40.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | dependency | updated | 4.2.1 | 4.2.2 |
| @effected/engine | dependency | updated | 0.29.0 | 0.29.1 |
| effect | dependency | updated | 4.2.1 | 4.2.2 |

[#1802][#1802]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1802]: https://github.com/spencerbeggs/effected/pull/1802

## 0.40.0

### Breaking Changes

#### Schema command failures have their own errors and exit codes

- A schema that cannot become a document (it does not convert, carries an undeclared annotation key, or generates something that is not JSON or nests too deeply) now exits `2` with `SchemaConfigError`. It exited `3` before.

- A file or validation-engine failure still exits `3`, now as `SchemaRunError`

- `SchemaExecuteError` and `SchemaValidateError` no longer include the `@effected/schemastore` errors or `PlatformError`

- A package build whose build journal refuses a line now fails with `PackageRunError`, still exit `3`, and `PackageCommandError` no longer includes the journal errors or `NotAnActionError`

- **Migration:** scripts that read exit `3` as any schema failure must also handle `2`. Code that matched the removed error tags should match `SchemaConfigError`, `SchemaRunError` or `PackageRunError`.

### Features

- An unchanged schema has its own mark in reports, no longer the one for a skipped step
- Times, file counts and sizes are right-aligned, and a repeat count reads `9 ×` where the output supports Unicode, `9 x` elsewhere
- Row names line up when the marks differ in width, as they do without Unicode
- Rows in the live frame are links on a terminal that supports hyperlinks [#1793][#1793]

### Bug Fixes

- A failed schema command prints the cause after the failure's message [#1793][#1793]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.43.0 | 0.44.0 |
| @effected/engine | dependency | updated | 0.28.6 | 0.29.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/walker | dependency | updated | 0.39.0 | 0.40.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1793]: https://github.com/spencerbeggs/effected/pull/1793

## 0.39.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.42.3 | 0.43.0 |
| @effected/engine | dependency | updated | 0.28.5 | 0.28.6 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/walker | dependency | updated | 0.38.1 | 0.39.0 |

## 0.39.0

### Features

- The action build report prints an allowed warning with the reason `[action.validation.allow]` gives for it, in the form `<message> (allowed: <reason>)`, so a warning that does not fail a strict build is still visible and explained. [#1766][#1766] [#1767][#1767]

[#1766]: https://github.com/spencerbeggs/effected/issues/1766

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.42.3 | 0.42.3 |
| @effected/engine | dependency | updated | 0.28.4 | 0.28.5 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1767]: https://github.com/spencerbeggs/effected/pull/1767

## 0.38.14

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.42.3 | 0.42.3 |
| @effected/engine | dependency | updated | 0.28.3 | 0.28.4 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |

## 0.38.13

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.42.3 | 0.42.3 |
| @effected/engine | dependency | updated | 0.28.2 | 0.28.3 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |

## 0.38.12

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.42.2 | 0.42.3 |
| @effected/engine | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.1 |

## 0.38.11

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.42.1 | 0.42.2 |
| @effected/engine | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.24.1 | 0.25.0 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.0 |

## 0.38.10

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.42.0 | 0.42.1 |
| @effected/engine | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.24.0 | 0.24.1 |

## 0.38.9

### Features

- `effected action build` reports a bad `[action] manifest` path as a config error and exits 2, like any other `effected.toml` that will not load [#1739][#1739]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.42.0 | 0.42.0 |
| @effected/engine | dependency | updated | 0.26.2 | 0.27.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.24.0 | 0.24.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1739]: https://github.com/spencerbeggs/effected/pull/1739

## 0.38.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.41.3 | 0.42.0 |
| @effected/engine | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/kit | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/walker | dependency | updated | 0.37.1 | 0.38.0 |

## 0.38.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.41.3 | 0.41.3 |
| @effected/engine | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.23.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.37.1 | 0.37.1 |

## 0.38.6

### Features

#### An action build reports a raw control byte in a bundle

- `effected action build` (and the `action_build` MCP tool) now reads each bundle it writes and reports a raw C0 control byte other than tab, newline and CR, or a DEL, as the warning `BUNDLE_CONTROL_BYTES`. The warning names the bundle file, gives the byte offset, line and column of each of the first ten such bytes, and quotes the text around the first three, with each control shown as an escape. A NUL makes git treat a committed bundle as binary and hide its diff, and a text lint refuses any control byte, so a bundler that prints an escape raw no longer goes unnoticed. `ActionValidation.checkBundleBytes` is the check on its own.

- It is a warning, not an error, like the bundle size check: the bundle still loads and runs, and the cause may be a dependency's source. In strict mode, which CI turns on, it fails the build as every warning does. `--no-validate`, or `validate: false` over MCP, skips it with the size check.

- No bundler option prevents it: rolldown's `output.charset: "ascii"` escapes only non-ASCII characters, and a control character is ASCII. [#1682][#1682]

### Bug Fixes

- `effected package build` prints the tail of a child's output beneath the `Failed:` line when the build crashed. A `BundlerError`'s message no longer carries a hook replay's output, so the command now shows `failureOutput` from the build result where the message used to. The output is never in the step summary. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.41.2 | 0.41.3 |
| @effected/engine | dependency | updated | 0.25.5 | 0.26.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/kit | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.37.0 | 0.37.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.38.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/engine | dependency | updated | 0.25.4 | 0.25.5 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |

## 0.38.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/engine | dependency | updated | 0.25.3 | 0.25.4 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/github-commands | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |

## 0.38.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/engine | dependency | updated | 0.25.2 | 0.25.3 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.37.0 |

## 0.38.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.39.1 | 0.40.0 |
| @effected/engine | dependency | updated | 0.25.1 | 0.25.2 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/kit | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.36.0 |

## 0.38.1

### Features

- `effected action build` shows an `import check` row after the entries, summing each entry's load check: how many load, how many do not, how many stopped at a missing external and how many were skipped, or `off` when the check was off for every entry.
- `--verbose` adds a `config` block (minify, source maps, the load check, strictness, externals and ignored modules) and a `files` block listing every file the build wrote.
- Whether validation ran is read from the build's answer, so `--format json` and the report agree. [#1598][#1598]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.39.0 | 0.39.1 |
| @effected/engine | dependency | updated | 0.25.0 | 0.25.1 |
| @effected/kit | dependency | updated | 0.20.0 | 0.21.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1598]: https://github.com/spencerbeggs/effected/pull/1598

## 0.38.0

### Features

- `makeRootCommand` now has its real published type, `Command.Command<"effected", AudienceFlagInput, AudienceFlagInput, CommandError, CommandServices>`, where it was `any`
- The entry exports the error and service types a front end needs: `CommandError`, `CommandServices`, `ActionCommandError`, `PackageCommandError`, `SchemaCommandError`, `SchemaExecuteError` and `SchemaValidateError`, with the `ConflictingLevelError` and `WatchUnderCiError` classes
- Ten commands carry the kit's command annotations, so they describe themselves to a front end [#1591][#1591]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.38.0 | 0.39.0 |
| @effected/engine | dependency | updated | 0.24.1 | 0.25.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/kit | dependency | updated | 0.19.0 | 0.20.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.37.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.37.0 | 0.38.0 |
| @effected/engine | dependency | updated | 0.24.0 | 0.24.1 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/kit | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/walker | dependency | updated | 0.35.0 | 0.36.0 |

## 0.37.0

### Breaking Changes

#### Span names carry the `effected.cli` prefix

- The `effected` tool's command spans are renamed to the kit-wide `effected.<package>.<Module>.<operation>` form:

| Old name | New name |
| :-- | :-- |
| `effected.action.init` | `effected.cli.ActionExecuteInit.executeInit` |
| `effected.action.execute` | `effected.cli.ActionExecute.execute` |
| `effected.action.runOnce` | `effected.cli.ActionExecute.runOnce` |
| `effected.package.execute` | `effected.cli.PackageExecute.execute` |
| `effected.package.runOnce` | `effected.cli.PackageExecute.runOnce` |
| `effected.schema.execute` | `effected.cli.SchemaExecute.execute` |
| `effected.schema.validate` | `effected.cli.SchemaValidate.runValidate` |

- The two `runOnce` spans now declare the `Debug` level, so a trace level of `Info` or above leaves them unsampled.

- **Migration:** update any dashboard, alert or test that matches the old names. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/engine | dependency | updated | 0.23.1 | 0.24.0 |
| @effected/env | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/kit | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/walker | dependency | updated | 0.34.0 | 0.35.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.36.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/engine | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/env | dependency | updated | 0.13.0 | 0.14.0 |

## 0.36.0

### Breaking Changes

#### One report shape for every command

- `effected package build`, `effected action build`, `effected action init` and `effected schema build|check|validate` now print one report shape that ends in a verdict line. Anything that read the old human text of these commands must read the new one, or switch to `--format json`: the exit codes and the JSON documents are unchanged.

- Schema report lines changed shape.

- With `--on-drift=warn`, drift is a warning inside the report on stdout, no longer a line on stderr.

- Paths print relative to the working directory.

#### `--verbose` on `package build` changes meaning

- It no longer measures gzip sizes (they are always measured). It now adds the emitted files, the resolved config, suppressed diagnostics and whole diffs.

### Features

#### `--quiet` and `--verbose`

- Every build, init and schema command takes `--quiet` and `--verbose`. Passing both exits 64.

#### Four settings

- The output adapts to where it runs:

- A terminal gets a live frame that follows each pass as it starts and ends.

- Piped output gets the plain report.

- CI gets groups, annotations and the step summary.

- An agent running with `--format json` keeps stdout one JSON document.

#### Size deltas

- Builds show each group's size against the previous build's, read from the build journal.

- Closes #1485.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.22.0 | 0.23.0 |

## 0.35.0

### Breaking Changes

- Runs on Effect 4.2.0: its exact `effect` dependency (and any `@effect/*` one) moves from 4.1.7 to 4.2.0, so a workspace that installs it beside kit libraries needs `effect` 4.2 as well.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.34.1 | 0.35.0 |
| @effected/engine | dependency | updated | 0.21.3 | 0.22.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/kit | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.34.0 |

## 0.34.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.34.1 | 0.34.1 |
| @effected/engine | dependency | updated | 0.21.2 | 0.21.3 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.16.0 | 0.16.0 |

## 0.34.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.34.1 | 0.34.1 |
| @effected/engine | dependency | updated | 0.21.1 | 0.21.2 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.23.1 | 0.23.2 |
| @effected/kit | dependency | updated | 0.16.0 | 0.16.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |

## 0.34.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.34.0 | 0.34.1 |
| @effected/engine | dependency | updated | 0.21.0 | 0.21.1 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |

## 0.34.0

### Breaking Changes

#### `--drift` takes a preset

- `effected schema build` and `check` take `--drift=open|semantic|strict`, which replaces `strict|semantic|allow`. `--force` is now shorthand for `--drift=open`, and combining it with any other `--drift` is still a usage error (exit `64`).

- `DriftError` now words each refused schema by what its rules call for: `needs a version bump → suggest 1.1`, or `is refused by its rules`. It lists the ways out: bump the marked versions, change the rules, or use `--allow` / `--force`. Its `drifted` entries gain `action`.

- Exit codes are unchanged. However, a config that states no `drift` now gets exit `1` for a contract change to an unversioned or prerelease schema, which used to write. Add `drift: "open"` to such a schema to keep the old behaviour.

### Features

#### `--allow` writes one kind of change

- `--allow=annotations` and `--allow=contract` (repeatable) write every change of that kind for one run, over `--drift` or each schema's own rules.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.34.0 | 0.34.0 |
| @effected/engine | dependency | updated | 0.20.8 | 0.21.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |

## 0.33.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.33.1 | 0.34.0 |
| @effected/engine | dependency | updated | 0.20.7 | 0.20.8 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/walker | dependency | updated | 0.32.0 | 0.33.0 |

## 0.33.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.33.0 | 0.33.1 |
| @effected/engine | dependency | updated | 0.20.6 | 0.20.7 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.15.0 |

## 0.33.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.32.0 | 0.33.0 |
| @effected/engine | dependency | updated | 0.20.5 | 0.20.6 |

## 0.33.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/engine | dependency | updated | 0.20.4 | 0.20.5 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.31.0 | 0.32.0 |

## 0.33.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.30.1 | 0.31.0 |
| @effected/engine | dependency | updated | 0.20.3 | 0.20.4 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.30.0 | 0.31.0 |

## 0.33.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.30.1 | 0.30.1 |
| @effected/engine | dependency | updated | 0.20.2 | 0.20.3 |
| @effected/glob | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/walker | dependency | updated | 0.30.0 | 0.30.0 |

## 0.33.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.30.1 | 0.30.1 |
| @effected/engine | dependency | updated | 0.20.1 | 0.20.2 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |

## 0.33.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.30.1 | 0.30.1 |
| @effected/engine | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |

## 0.33.0

### Breaking Changes

- `ActionBuildFailedError` gained a required `drift` field. Code that constructs it directly must supply the field (`drift: 0` when there is no drift); code that only catches it is unaffected.

- A `[action.persistLocal] path` that `effected action build` used to accept now exits 2 when it resolves outside the workspace, is or contains the package, lands in the package's `dist/` or `.action-staging/`, or is or lies inside another package.

### Features

#### `effected action build --check`

- `--check` builds the action and compares the result with the committed `dist/` and the persisted action directory, writing nothing. A mismatch exits non-zero and lists each drifting file as `changed`, `missing` or `extra`, in the human report, the GitHub step summary and the JSON output. It is meant for CI to prove committed bundles are current.

- These combinations are usage errors (exit 64): `--check --watch`, `--check --no-persist`, `--check` when persisting is disabled in config, and `--no-persist` when `dist = false`. A persist path the bundler refuses (`PersistPathError`) exits 2.

#### `effected action init --local`

- Scaffolds a local-only action: persisted at the workspace root with `base = "workspace"`, `dist = false`, and a `.gitignore` for the staging directory.

```sh
effected action build --check
effected action init --local
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.30.0 | 0.30.1 |
| @effected/engine | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |

## 0.32.0

### Features

#### `--watch` on build commands

- `effected package build` and `effected action build` take `--watch`: the build reruns whenever a source file or `effected.toml` changes, until interrupted.

```sh
effected package build --watch
effected action build --watch
```

- A failed rebuild is reported and the watch keeps running.
- Under `--format json` each build reports as JSON Lines.
- A line on stderr names the changed paths before each rebuild.
- Exit codes: `2` for a wrong directory at startup, `3` when the watcher stops, `130` on interrupt, and `64` under CI, where a watch would never end.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.18.2 | 0.19.0 |

## 0.31.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.29.1 | 0.30.0 |
| @effected/engine | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.29.0 | 0.30.0 |

## 0.31.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.29.0 | 0.29.1 |
| @effected/engine | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |

## 0.31.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.28.2 | 0.29.0 |
| @effected/engine | dependency | updated | 0.17.2 | 0.18.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.29.0 |

## 0.31.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.28.2 | 0.28.2 |
| @effected/engine | dependency | updated | 0.17.1 | 0.17.2 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.28.0 |
| effect | dependency | updated | 4.1.3 | 4.1.4 |

## 0.31.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/engine | dependency | updated | 0.17.0 | 0.17.1 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.28.0 |

### Maintenance

- Takes `ink` from the `effected:build` catalog instead of silk's. The published range is unchanged.
- Pins every `@effected/*` dependency to the exact version the tool was built and tested with, so a newer kit patch never reaches an installed tool without a release of the tool. Each library's kit peers resolve from these pins, so a consumer's other kit versions no longer split the tool's graph.

## 0.31.0

### Features

#### `effected package build` waits for a concurrent build

- When another build of the same package holds its lock, the command prints one line on stderr naming the holder and the lock path, so `--format json` keeps a single document on stdout. If the lock is held for the whole wait, the command exits `3`, the infrastructure tier, instead of racing the other build.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/engine | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.27.0 | 0.28.0 |

## 0.30.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/engine | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/env | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/kit | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.26.0 | 0.27.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.29.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/engine | dependency | updated | 0.15.0 | 0.15.1 |

## 0.29.0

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
| @effected/engine | dependency | updated | 0.14.0 | 0.15.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.28.0

### Breaking Changes

- `typescript` (`7.1.0-beta || 7.1.1-rc || >=7.1.0 <8`) and `@types/node` are now peer dependencies, because the build runs the TypeScript compiler. A consumer without them installed gets a peer warning [#1249][#1249]

### Features

#### Scaffold a GitHub Action

- `effected action init` and the `action_init` MCP tool scaffold a new GitHub Action in a package directory: the `[action]` table of `effected.toml`, `action.yml`, `src/main.ts`, `src/program.ts` and `tsconfig.json`, ready for `effected action build`.

- It refuses, writing nothing, when any of those files exists, unless `--force` is given. `--force` never overrides a conflict

- It always refuses a symbolic link, a case variant of a target name, or a write outside the package directory

- It edits no `package.json`: it reports the missing dependencies to add instead

- The command exits 0 on success, 2 on a refusal and 3 when the run cannot finish [#1295][#1295]

- Adds `effected package build`, which builds the current package from its `effected.toml`; `--no-exe` skips the single-executable compile and `--verbose` measures gzip sizes for the report

- Adds `effected action build`, which builds a GitHub Action; `--no-validate` skips validation and `--no-persist` skips copying the build to the local action directory

- `effected action build` persists to the local action directory by default (`--no-persist` turns it off), while the MCP `action_build` tool persists only with `persist: true`

- Both commands take `--format` like `effected schema`, and report through the exit code: 0 the build succeeded, 1 the build or its validation failed, 2 the config, a plugin or the directory is at fault (not a package, or not an action), 3 the run could not finish, 64 a usage error

- Both commands decide CI the way `@effected/env` does: a provider marker, or a truthy `CI` or `CONTINUOUS_INTEGRATION` (`false`, `0`, `off`, `no` and empty read as unset), so `CI=false` never makes warnings fatal

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/engine | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/walker | dependency | updated | 0.25.1 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1249]: https://github.com/spencerbeggs/effected/pull/1249

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.27.0

### Breaking Changes

- `rootCommand` is replaced by `makeRootCommand`. Call `makeRootCommand` to build the root command instead of importing the constant. [#1233][#1233]

### Features

#### effected schema

- `effected schema build`, `check` and `validate` run the SchemaStore pipeline from the `effected` tool, with a coloured diff and a live progress view. This replaces the standalone `@effected/schemastore-cli` package; its last published version remains on npm.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/engine | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/env | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/glob | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/kit | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/walker | dependency | updated | 0.25.0 | 0.25.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

## 0.26.0

### Breaking Changes

- `@effected/cli` is now the `effected` command, not the kit's CLI presentation library. That library moved to `@effected/cli-kit` with the same exports and subpaths; anything that imports or depends on `@effected/cli` for it must move to `@effected/cli-kit`. Under `catalog:effected` the old name now resolves to this package, so the break shows as missing imports at build, not at install.

### Features

- The `effected` bin, answering `--version` and `--help`. `./main` exports `main(options?)`, which a carrier calls with its own `distribution` so `--version` reports `via <carrier> <version>`. [#1229][#1229]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli-kit | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/env | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/glob | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/kit | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/walker | dependency | updated | 0.24.0 | 0.25.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229
