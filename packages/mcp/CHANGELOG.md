# @effected/mcp

## 0.22.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.30.1 | 0.30.2 |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/kit | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/mcp-kit | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/walker | dependency | updated | 0.41.1 | 0.41.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.22.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.30.0 | 0.30.1 |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/kit | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/mcp-kit | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/walker | dependency | updated | 0.41.0 | 0.41.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.22.0

### Breaking Changes

- The output schema of the `schema_check` and `schema_build` tools names the line diff definition `$defs.DocumentLineDiffEncoded`, in place of `DocumentDiffEncoded`. The result payloads are unchanged.

- **Migration:** only a client that looks the definition up by name, or generates types from it, needs to rename that reference. [#1833][#1833]

#### `schema check` under `warn` reports drift as stale

- Under `onDrift: "warn"`, the `schema_check` tool now reports a drifted document that a build would write with the outcome `would-write`, not `drift`. The run's verdict is then `stale`, and the stale count includes that document. The schema's own `verdict` stays `drift`, and `schema_build` is unchanged.

- **Migration:** a client that found drifted documents by their `outcome` under `warn` must read `verdict` instead. [#1829][#1829]

### Bug Fixes

- The debug line a `schema_*`, `package_build`, `action_build` or `action_init` tool logs when it refuses a call now carries the error as the log entry's cause, not as text in the message [#1839][#1839]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.29.2 | 0.30.0 |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/kit | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/mcp-kit | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/walker | dependency | updated | 0.40.0 | 0.41.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1833]: https://github.com/spencerbeggs/effected/pull/1833

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

## 0.21.24

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.29.1 | 0.29.2 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/mcp-kit | dependency | updated | 0.26.1 | 0.26.1 |

## 0.21.23

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | dependency | updated | 4.2.1 | 4.2.2 |
| @effected/engine | dependency | updated | 0.29.0 | 0.29.1 |
| @effected/mcp-kit | dependency | updated | 0.26.0 | 0.26.1 |
| effect | dependency | updated | 4.2.1 | 4.2.2 |

[#1802][#1802]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1802]: https://github.com/spencerbeggs/effected/pull/1802

## 0.21.22

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.28.6 | 0.29.0 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/mcp-kit | dependency | updated | 0.26.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.39.0 | 0.40.0 |

## 0.21.21

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.28.5 | 0.28.6 |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/mcp-kit | dependency | updated | 0.26.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.38.1 | 0.39.0 |

## 0.21.20

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.28.4 | 0.28.5 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/mcp-kit | dependency | updated | 0.26.0 | 0.26.0 |

## 0.21.19

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.28.3 | 0.28.4 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/mcp-kit | dependency | updated | 0.26.0 | 0.26.0 |

## 0.21.18

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.28.2 | 0.28.3 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/mcp-kit | dependency | updated | 0.26.0 | 0.26.0 |

## 0.21.17

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/kit | dependency | updated | 0.25.0 | 0.25.0 |
| @effected/mcp-kit | dependency | updated | 0.26.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.1 |

## 0.21.16

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/kit | dependency | updated | 0.24.1 | 0.25.0 |
| @effected/mcp-kit | dependency | updated | 0.25.2 | 0.26.0 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.0 |

## 0.21.15

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/kit | dependency | updated | 0.24.0 | 0.24.1 |
| @effected/mcp-kit | dependency | updated | 0.25.1 | 0.25.2 |

## 0.21.14

### Features

- The `action_build` refusal for an `[action] manifest` that leaves the workspace root names the key to fix and the workspace root it must stay inside [#1739][#1739]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.26.2 | 0.27.0 |
| @effected/kit | dependency | updated | 0.24.0 | 0.24.0 |
| @effected/mcp-kit | dependency | updated | 0.25.0 | 0.25.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1739]: https://github.com/spencerbeggs/effected/pull/1739

## 0.21.13

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/kit | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/mcp-kit | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/walker | dependency | updated | 0.37.1 | 0.38.0 |

## 0.21.12

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/kit | dependency | updated | 0.23.0 | 0.23.0 |
| @effected/mcp-kit | dependency | updated | 0.24.0 | 0.24.0 |
| @effected/walker | dependency | updated | 0.37.1 | 0.37.1 |

## 0.21.11

### Features

#### An action build reports a raw control byte in a bundle

- `effected action build` (and the `action_build` MCP tool) now reads each bundle it writes and reports a raw C0 control byte other than tab, newline and CR, or a DEL, as the warning `BUNDLE_CONTROL_BYTES`. The warning names the bundle file, gives the byte offset, line and column of each of the first ten such bytes, and quotes the text around the first three, with each control shown as an escape. A NUL makes git treat a committed bundle as binary and hide its diff, and a text lint refuses any control byte, so a bundler that prints an escape raw no longer goes unnoticed. `ActionValidation.checkBundleBytes` is the check on its own.

- It is a warning, not an error, like the bundle size check: the bundle still loads and runs, and the cause may be a dependency's source. In strict mode, which CI turns on, it fails the build as every warning does. `--no-validate`, or `validate: false` over MCP, skips it with the size check.

- No bundler option prevents it: rolldown's `output.charset: "ascii"` escapes only non-ASCII characters, and a control character is ASCII. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.25.5 | 0.26.0 |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/kit | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/mcp-kit | dependency | updated | 0.23.1 | 0.24.0 |
| @effected/walker | dependency | updated | 0.37.0 | 0.37.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.21.10

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.25.4 | 0.25.5 |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/mcp-kit | dependency | updated | 0.23.0 | 0.23.1 |

## 0.21.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.25.3 | 0.25.4 |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/mcp-kit | dependency | updated | 0.23.0 | 0.23.0 |

## 0.21.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.25.2 | 0.25.3 |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |
| @effected/mcp-kit | dependency | updated | 0.23.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.37.0 |

## 0.21.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.25.1 | 0.25.2 |
| @effected/kit | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/mcp-kit | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.36.0 |

## 0.21.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.25.0 | 0.25.1 |
| @effected/kit | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/mcp-kit | dependency | updated | 0.21.0 | 0.22.0 |

## 0.21.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.24.1 | 0.25.0 |
| @effected/kit | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/mcp-kit | dependency | updated | 0.20.0 | 0.21.0 |

## 0.21.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.24.0 | 0.24.1 |
| @effected/kit | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/mcp-kit | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/walker | dependency | updated | 0.35.0 | 0.36.0 |

## 0.21.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.23.1 | 0.24.0 |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/kit | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/mcp-kit | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/walker | dependency | updated | 0.34.0 | 0.35.0 |

## 0.21.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.23.0 | 0.23.1 |

## 0.21.1

### Bug Fixes

- The `action_build` tool description now states that a build appends one line to the workspace root's `.cache/effected/build.jsonl`, which its journal change added.
- Tool results gain only optional fields from the engine; existing fields are unchanged.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.22.0 | 0.23.0 |

## 0.21.0

### Breaking Changes

- Runs on Effect 4.2.0: its exact `effect` dependency (and any `@effect/*` one) moves from 4.1.7 to 4.2.0, so a workspace that installs it beside kit libraries needs `effect` 4.2 as well.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.21.3 | 0.22.0 |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/kit | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/mcp-kit | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.34.0 |

## 0.20.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.21.2 | 0.21.3 |
| @effected/kit | dependency | updated | 0.16.0 | 0.16.0 |
| @effected/mcp-kit | dependency | updated | 0.17.0 | 0.17.0 |

## 0.20.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.21.1 | 0.21.2 |
| @effected/glob | dependency | updated | 0.23.1 | 0.23.2 |
| @effected/kit | dependency | updated | 0.16.0 | 0.16.0 |
| @effected/mcp-kit | dependency | updated | 0.17.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |

## 0.20.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.21.0 | 0.21.1 |
| @effected/kit | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/mcp-kit | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |

## 0.20.0

### Breaking Changes

#### `drift` takes a preset

- The `drift` parameter of `schema_check` and `schema_build` is now `"open" | "semantic" | "strict"`, which replaces `"strict" | "semantic" | "allow"`. `force` means `drift: "open"`. Each schema in the result carries `rules` and `action` in place of `published` and `policy`, and the report's `override` replaces `policy`.

### Features

#### `allow` writes one kind of change

- The new `allow` parameter, an array of `"annotations"` and `"contract"`, writes every change of the named kinds for one call, whatever the rules say.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.20.8 | 0.21.0 |
| @effected/kit | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/mcp-kit | dependency | updated | 0.16.0 | 0.16.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |

## 0.19.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.20.7 | 0.20.8 |
| @effected/kit | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/mcp-kit | dependency | updated | 0.16.0 | 0.16.0 |
| @effected/walker | dependency | updated | 0.32.0 | 0.33.0 |

## 0.19.8

### Bug Fixes

- A tool refusal whose reason lacks terminal punctuation now ends it with a period before the remediation hint, instead of running the two together.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.20.6 | 0.20.7 |
| @effected/kit | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/mcp-kit | dependency | updated | 0.15.2 | 0.16.0 |

## 0.19.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.20.5 | 0.20.6 |

## 0.19.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/mcp-kit | dependency | updated | 0.15.1 | 0.15.2 |

## 0.19.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.20.4 | 0.20.5 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/walker | dependency | updated | 0.31.0 | 0.32.0 |

## 0.19.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.20.3 | 0.20.4 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/walker | dependency | updated | 0.30.0 | 0.31.0 |

## 0.19.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.20.2 | 0.20.3 |
| @effected/glob | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/walker | dependency | updated | 0.30.0 | 0.30.0 |

## 0.19.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.20.1 | 0.20.2 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.15.1 | 0.15.1 |

## 0.19.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.15.1 | 0.15.1 |

## 0.19.0

### Features

- `action_build` gains `check`: builds and compares against the committed output without writing, reporting drift. It ignores `persist`.
- `action_init` gains `local`, scaffolding a local-only action (workspace base, no package `dist`).
- The new bundler errors (`PersistPathError`, `CheckUnavailable`, `NoOutput`, and check drift) are refused with a message that names what to change.
- The tool descriptions name the configured persist directory.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.15.0 | 0.15.1 |

## 0.18.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.18.2 | 0.19.0 |

## 0.18.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/walker | dependency | updated | 0.29.0 | 0.30.0 |

## 0.18.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.15.0 | 0.15.0 |

## 0.18.3

### Bug Fixes

- Fixed the `schema_build` and `schema_check` tools splitting a reused `identifier` into `X`, `X_1` and `X_2` `$defs` when served by the `effected-mcp` bin of `@effected/plugin`. They now lower a config's schemas with the `effect` beside the config, as `effected schema build` does, so the two front ends agree.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.17.2 | 0.18.0 |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.29.0 |

## 0.18.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.17.1 | 0.17.2 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.28.0 |
| effect | dependency | updated | 4.1.3 | 4.1.4 |

## 0.18.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.17.0 | 0.17.1 |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.28.0 |

### Maintenance

- Pins every `@effected/*` dependency to the exact version the tool was built and tested with, so a newer kit patch never reaches an installed tool without a release of the tool. Each library's kit peers resolve from these pins, so a consumer's other kit versions no longer split the tool's graph.

## 0.18.0

### Features

#### `package_build` refuses when another build holds the lock

- A call that finds another build of the same package running for the whole wait is refused with a message to wait and call again, or to delete the named lock file if no build is running. `PackageToolOptions.lock` sets how the build waits; omitted, the engine's default applies.

#### Worker import checks in the tool descriptions

- The `action_build` description and the server instructions say a worker's own `[action.entries.workers.<name>]` table can set `importCheck = false` to skip that worker's load check alone.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.27.0 | 0.28.0 |

## 0.17.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/kit | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/mcp-kit | dependency | updated | 0.14.1 | 0.15.0 |
| @effected/walker | dependency | updated | 0.26.0 | 0.27.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.16.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/mcp-kit | dependency | updated | 0.14.0 | 0.14.1 |

## 0.16.0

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

## 0.15.0

### Breaking Changes

- `typescript` (`7.1.0-beta || 7.1.1-rc || >=7.1.0 <8`) and `@types/node` are now peer dependencies. A consumer without them installed gets a peer warning [#1249][#1249]

### Features

#### Scaffold a GitHub Action

- `effected action init` and the `action_init` MCP tool scaffold a new GitHub Action in a package directory: the `[action]` table of `effected.toml`, `action.yml`, `src/main.ts`, `src/program.ts` and `tsconfig.json`, ready for `effected action build`.

- It refuses, writing nothing, when any of those files exists, unless `--force` is given. `--force` never overrides a conflict

- It always refuses a symbolic link, a case variant of a target name, or a write outside the package directory

- It edits no `package.json`: it reports the missing dependencies to add instead

- The command exits 0 on success, 2 on a refusal and 3 when the run cannot finish [#1295][#1295]

- Adds the `package_build` tool, which builds one package into its `dist/prod`; a failed build arrives as a `failed` verdict with its issues, not as an error

- Adds the `action_build` tool, which builds one GitHub Action from its `effected.toml`. It writes only `dist` unless `persist` is set; `persist` defaults to false

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/walker | dependency | updated | 0.25.1 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1249]: https://github.com/spencerbeggs/effected/pull/1249

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.14.0

### Features

- New MCP tools `schema_build`, `schema_check` and `schema_validate` expose the schema pipeline to agents. [#1233][#1233]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/glob | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/kit | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/mcp-kit | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.25.0 | 0.25.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

## 0.13.0

### Breaking Changes

- `@effected/mcp` is now the `effected-mcp` server, not the kit's MCP boundary library. That library moved to `@effected/mcp-kit` with the same exports and subpaths (`./testing`, `./guard`, `./node`); anything that imports or depends on `@effected/mcp` for it must move to `@effected/mcp-kit`. Under `catalog:effected` the old name now resolves to this package, so the break shows as missing imports at build, not at install.

### Features

- The `effected-mcp` bin, an MCP server over stdio serving one read-only tool, `identity`: the tool name, the server version, the carrier distribution (`null` for a direct install) and the resolved `effect` version. `./main` exports `main(options?)` for a carrier's bin shim. [#1229][#1229]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/mcp-kit | dependency | updated | 0.12.0 | 0.13.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229
