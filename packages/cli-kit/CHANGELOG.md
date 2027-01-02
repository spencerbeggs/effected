# @effected/cli

## 0.45.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.31.1 | 0.31.2 |
| @effected/env | dependency | updated | 0.16.1 | 0.16.2 |
| @effected/github-commands | dependency | updated | 0.11.2 | 0.11.3 |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/kit | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/walker | dependency | updated | 0.41.1 | 0.41.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.45.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.31.0 | 0.31.1 |
| @effected/env | dependency | updated | 0.16.0 | 0.16.1 |
| @effected/github-commands | dependency | updated | 0.11.1 | 0.11.2 |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/kit | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/walker | dependency | updated | 0.41.0 | 0.41.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.45.0

### Breaking Changes

#### Three types have new names

- Each old name was also exported by another kit package. There are no aliases for the old names, and no runtime export changes.

| Before | After | Entry point |
| :-- | :-- | :-- |
| `AnnotationLevel` | `GithubAnnotationLevel` | `@effected/cli-kit` |
| `MainOptions` | `CliMainOptions` | `@effected/cli-kit` |
| `RunOptions` | `CliTestRunOptions` | `@effected/cli-kit/testing` |

- **Migration:** rename the type imports.

#### `DurationWordsOptions` and `DurationWordsUnit` are no longer re-exported

- Both types belong to `@effected/kit`. `Fmt.durationWords` accepts the same options as before.

- **Migration:** import them from `@effected/kit`, and add that package to your own manifest. It is a regular dependency of `@effected/cli-kit`, not a peer, so your project does not get it by installing `cli-kit`. [#1836][#1836]

```typescript
import type { DurationWordsOptions, DurationWordsUnit } from "@effected/kit";
```

- `CliLogger` now prints a log entry's cause after its message, as `message: reason`, on the stream the message already goes to. It used to drop the cause, so a warning logged with its failure in the cause slot showed no reason. The reason is the error's text with no stack trace; an empty or interrupt-only cause adds nothing, and an entry with no message prints the reason alone
- A test that asserts an exact stderr line for an entry logged with a cause must add the reason. A call that repeats the error's text in the message now prints it twice: drop it from the message. A custom `render` whose lines a program parses needs `cause: false`

#### `CliRuntime.main` no longer hands its tracer live values

- The tracer of the `telemetry` layer passed to `CliRuntime.main` now receives a stripped exit for every span. A success carries no value. A failure carries, in place of each error, a plain record of its name, message, stack trace and `reason` tag. An exit that is only an interruption is unchanged.

- **Migration:** a tracer wired this way can no longer use `instanceof`, `_tag` or custom fields on a span's error, or read a success value. Read the name, message or `reason` tag instead. A test that passes `SpanCapture.layer` as `telemetry` sees the stripped exits. To redact the remaining text too, wrap the layer in `TelemetryRedaction.layer` from `@effected/kit`. [#1829][#1829]

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Features

- `CliLoggerOptions.cause` (default `true`) turns the reason off, and passes through `CliLog`'s `logger` options [#1839][#1839]

### Refactoring

- The JSON escaping of invisible characters uses `TerminalText.jsonEscape` from `@effected/source`, with no change in output [#1841][#1841]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.30.1 | 0.31.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/github-commands | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/kit | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/source | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/walker | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1836]: https://github.com/spencerbeggs/effected/pull/1836

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.44.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.30.0 | 0.30.1 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |

## 0.44.0

### Breaking Changes

#### `GlyphSet` has two new required fields

- `GlyphSet` now requires `count` (the times sign, as in `9 × rule`) and `unchanged` (the mark of a row that did not change). `Glyphs.unicode` uses `×` and `·`; `Glyphs.ascii` uses `x` and `-`.

- **Migration:** a custom glyph set written out in full must add both fields. One spread from a built-in set needs no change. [#1793][#1793]

```ts
import { type GlyphSet, Glyphs } from "@effected/cli-kit";

const glyphs: GlyphSet = { ...Glyphs.unicode, count: "*", unchanged: "=" };
```

### Features

- `DocView` draws OSC 8 hyperlinks in a live frame, a screen and a `UiProvider` tree wherever `Doc.print` would write them: `CliLinks` and the terminal and audience services are in the environment (`CliEnv.layer` provides them), stdout supports hyperlinks and the audience is not an agent. It adds no requirement.
- `UiContextValue` has a new optional `link` field, which `CliUi.context` sets for the `DocView`s under it [#1793][#1793]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/walker | dependency | updated | 0.39.0 | 0.40.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1793]: https://github.com/spencerbeggs/effected/pull/1793

## 0.43.0

### Features

- `CliFormat.print` and `CliFormat.printJson` take `escape: "invisible"`, which writes bidi controls, zero-width and tag characters, the byte order mark and U+2028/U+2029 as `\uXXXX` in JSON keys and values. Any JSON parser reads back the identical data [#1787][#1787]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/walker | dependency | updated | 0.38.1 | 0.39.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.42.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.1 |

## 0.42.2

### Bug Fixes

- The default failure report indents each line of a defect's message after the first by two spaces and does not wrap it. A line break in a value the message quotes can no longer start a line that looks like the program's own output. A typed failure's message prints as written, as before. [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.24.1 | 0.25.0 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.42.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/kit | dependency | updated | 0.24.0 | 0.24.1 |

## 0.42.0

### Features

- `Fmt.withOutput` is `@effected/kit`'s `ErrorText.withOutput`: a failure as text with the output its error keeps off `message` (`messageWithOutput()`), otherwise `Fmt.describe`

### Refactoring

- The `error.type` computation behind a run's trace attribute moved to an internal file shared byte for byte with `@effected/lsp`; the recorded value does not change [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/env | dependency | updated | 0.15.1 | 0.15.1 |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/kit | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/walker | dependency | updated | 0.37.1 | 0.38.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.41.3

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/kit | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.37.0 | 0.37.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.41.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |

## 0.41.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/github-commands | dependency | updated | 0.10.0 | 0.11.0 |

## 0.41.0

### Breaking Changes

- Requires `@effected/glob` 0.26.0 (`peerDependencies`: `^0.26.0`), a breaking release from 0.25.0. A consumer still on 0.25.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.26.0 in the same install as this release. [#1650][#1650]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.37.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.40.0

### Features

#### A run span with `error.type`

- `CliRuntime.main` now runs the program under one span, `effected.cli_kit.CliRuntime.main`, the parent of every span the program opens. A failed run ends it failed with `error.type` set to the failure's `_tag`, else its class name, else `_OTHER`; a plain object, whose class name `Object` names no type, is `_OTHER`. The message is never recorded. A bare `--help` and a `CliExit.set` code end the span as a success, and an interrupt sets no `error.type`. The span is left out of the failure report's span trail, which still names the program's own spans.

- A trace therefore has one root per run, and a query that grouped on the program's own first span as the root must group on this one instead.

#### Lazy telemetry

- `MainOptions.telemetry` also accepts an effect that yields the layer, or `undefined` for none. It runs only when the layer is built, over the platform, so it reads `Config` from the run's provider and a dynamic `import()` inside it loads the exporter only for a run that asked for one. Its failure is reported as a failed layer build is.

```ts
import { CliRuntime } from "@effected/cli-kit"
import { Config, Effect, Option } from "effect"
import type { Layer } from "effect"

declare const program: Effect.Effect<void>
declare const platform: Layer.Layer<never>

// Loaded only when an endpoint is set:
const telemetry = Effect.gen(function* () {
  const endpoint = yield* Config.option(Config.String("OTEL_EXPORTER_OTLP_ENDPOINT"))
  if (Option.isNone(endpoint)) return undefined
  const { Telemetry } = yield* Effect.promise(() => import("./telemetry.js"))
  return Telemetry
})
CliRuntime.main(program, { platform, telemetry })
```

#### Redacted failure report

- `CliRuntime.main` exports its failure report rebuilt from the redacted cause when its `telemetry` option is a `TelemetryRedaction.layer` from `@effected/kit`. The report is one line with no span trail, and the loggers the layer added get it instead of the error's own message. The CLI's own output keeps the full report, and every other logger gets it whole [#1620][#1620]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/kit | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/source | dependency | updated | 0.5.0 | 0.5.1 |
| @effected/walker | dependency | updated | 0.36.0 | 0.36.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.39.1

### Bug Fixes

- `CliUiTest.live`'s `publish` waits until the view has folded and drawn the event before it waits for quiet, and the harness loads Ink before it returns. On a loaded machine a frame read straight after `publish` could be empty, because the stream, the view's controller and React had not caught up within the quiet window

### Refactoring

- `CliRuntime.main`'s `env.trace.envVar` and `CliLog`'s level spellings now read through `@effected/kit`'s `TraceLevel`, so a CLI and a server of one application give a level variable the same meaning. Spellings, precedence and the one warning are unchanged [#1598][#1598]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.20.0 | 0.21.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1598]: https://github.com/spencerbeggs/effected/pull/1598

## 0.39.0

### Breaking Changes

#### `GlyphSet` gains `checked` and `unchecked`

- `GlyphSet` now requires `checked` and `unchecked` glyphs, which `MultiSelect` draws for a ticked and an unticked row. A hand-written `GlyphSet` no longer type-checks.

- **Migration:** add the two glyphs to your set, or start from a built-in set and override the rest.

#### `Fmt.sanitize` removes invisible characters and takes options

- `Fmt.sanitize` now removes invisible, bidirectional-control and TAG characters by default, and turns a lone carriage return and the odd line and paragraph separators into a space. It takes an options parameter (`invisible`, `escapes`, `spaces`), so `.map(Fmt.sanitize)` no longer type-checks: the array index would be passed as the options.

- **Migration:** write `.map((text) => Fmt.sanitize(text))`. For one line handed to an agent or a JSON consumer, use `UntrustedText.line` from `@effected/kit`.

#### `Doc.diff` and `Doc.diffText` reveal what they used to hide

- Both now write an invisible, bidirectional-control or TAG character as a `<U+XXXX>` marker by default, and a non-ASCII space the same way, so a diff shows a change a reader could not see. The new `invisible`, `escapes` and `spaces` options choose another treatment.

### Features

#### `CliPath`

- A new `CliPath` turns a path into the text a command prints: `relative` against a base, `shown` for a path that may be long or outside the base (with `strict` and `limit`), and `resolve`.

#### File links with a base

- A file `LinkTarget` takes a `base`, so a report links the paths it shows relative to a directory. A file outside the base gets no link, and `CliLinks.fileOf` gives a custom `target` the same confinement.

#### `MultiSelect`

- `footer` and `aside` content around the list, with `onFooterDrawn` and `MultiSelect.footerFit`
- section `group` and `id`, so rows fall under a named heading
- `height: "fill"` takes the room the terminal has

#### `Confirm`

- `Confirm` takes a `detail` under the question, with `onDetailDrawn` and `Confirm.detailFit`.

- `requireDetail: true` scrolls a detail that does not fit and refuses yes until every line has been drawn

- `PinnedFit` gains an optional `first`, the first line of a scrolled detail

#### Rendering one block

- `Render.plain`, `ansi`, `markdown`, `githubLog` and `Doc.print` take one block as well as a document, so `Render.plain(Doc.diffText(patch), context)` needs no array.

#### A diff's last carriage return

- `Doc.diff` and `Doc.diffText` drop one carriage return at the very end of their text, as what is left of a CR LF line end. Any other lone carriage return is still marked `<U+000D>`.

#### Treating untrusted text in documents

- `Doc.invisible` marks the characters a document reveals
- `codeBlock`, `diff`, `diffText` and `verbatim` take `invisible`, `escapes` and `spaces` options, and the render context and `Doc.print` take the same three

#### `Viewport`

- `Viewport.window` answers how many lines a view draws, and a header `depth` nests headers, so a scrolled-off header is drawn again on top, under each header that encloses it.

### Bug Fixes

- `MultiSelect` and `Select` page by drawn lines, so a row that wraps no longer pushes the list past the terminal
- A section header with no items is now drawn [#1591][#1591]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/kit | dependency | updated | 0.19.0 | 0.20.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.38.0

### Breaking Changes

- Requires `@effected/walker` 0.36.0 (`peerDependencies`: `^0.36.0`), a breaking release from 0.35.0. A consumer still on 0.35.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.36.0 in the same install as this release. [#1579][#1579]

### Documentation

- The `Fmt.sanitize` TSDoc points at `UntrustedText` from `@effected/kit`; behaviour is unchanged [#1579][#1579]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/env | dependency | updated | 0.15.0 | 0.15.0 |
| @effected/kit | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/walker | dependency | updated | 0.35.0 | 0.36.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.37.0

### Features

#### `CliRuntime.main` takes a `telemetry` layer

- `MainOptions` has a new optional `telemetry` field: the application's tracer and any exporter behind it, such as an `Otlp` layer from `effect/observability` or an `@effect/opentelemetry` SDK layer. It is the one place a program on `main` installs its tracer; the kit's libraries emit spans through the ambient tracer and pick no exporter.

- The layer is built once per run over `platform`, before the program, and shares the platform's single build

- It is released after the program has finished and its failure has been reported, so the exporter's final flush runs before the process ends and every span the program opened has ended

- A failure building it is reported as a program failure is, through the same rendering and exit codes, and the program does not run

- A failure releasing it is logged at `Debug` and never changes the run's output or exit code

- A telemetry layer that adds a logger must merge with the CLI's own (`Logger.layer(loggers, { mergeWithExisting: true })`)

#### `CliEnv` takes a `trace` level

- `CliEnv` has a new optional `trace: { level?, envVar? }`. When set, `main` provides the level to the program as core's `Tracer.MinimumTraceLevel`, so spans below it (the kit's `Debug` detail spans, for example) are unsampled. `envVar` names an environment variable that sets the level at run time with the same spellings as `log.envVar`; `level` beats it. With neither set, the ambient level stays in force. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/env | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/kit | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/walker | dependency | updated | 0.34.0 | 0.35.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.36.0

### Breaking Changes

- Requires `@effected/env` 0.14.0 (`peerDependencies`: `^0.14.0`), a breaking release from 0.13.0. A consumer still on 0.13.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/env` to 0.14.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.13.0 | 0.14.0 |

## 0.35.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/kit | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.34.0 |

## 0.34.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |

## 0.34.0

### Features

- `CliExit.get` reads the highest exit code recorded so far (`0` until one is set), for a gate whose choice depends on what earlier gates recorded. Read it under `CliRuntime.main`, not under a `CliExit.layer` of your own.
- `Doc.concat(...parts)` builds a document from blocks, documents and left-out parts: `false`, `null` and `undefined` are dropped, so a part present only sometimes is written inline (`failed && Doc.paragraph(...)`). The new `DocumentPart` type names what it accepts.

### Bug Fixes

- A `CliFormat.flag` `default` that names an alias no longer widens the parsed type to the alias name. `{ aliases: { text: "auto" }, default: "text" }` is typed as the canonical formats alone; the run-time value was already canonical. This is a type-only fix.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/walker | dependency | updated | 0.32.0 | 0.33.0 |

## 0.33.1

### Refactoring

- `Fmt.durationWords` is now `@effected/kit`'s `DurationWords.format`. Its output and options are unchanged; the `RangeError` for a malformed option now starts with `DurationWords.format:` instead of `Fmt.durationWords:`.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/kit | dependency | updated | 0.14.0 | 0.15.0 |

## 0.33.0

### Features

- `Fmt.durationWords(input, { parts?, smallest? })` writes a duration in words for a sentence: `5 minutes`, `1 minute`, `2 hours 30 minutes`. Core's `Duration.format` and `Fmt.duration` only write the compact form (`5m`). The units run from days to milliseconds. Units that are zero are skipped, and the first two of the rest are written by default. The remainder is dropped and never rounded up. Zero is `0 milliseconds` and infinity is `infinity`. A negative or unreadable input counts as zero. The new `DurationWordsOptions` and `DurationWordsUnit` types describe the options.

## 0.32.0

### Features

- `UsageErrorDetails.flag(f)`, available in `CliRuntime.main`'s `renderUsageError`, reads a local flag's value on the failing command path through the same core-parser probe that `setting` uses. Use it for a subcommand whose `--format` accepts different choices than the shared setting, since two settings cannot share a flag name on one command tree. Closes #1435.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/walker | dependency | updated | 0.31.0 | 0.32.0 |

## 0.31.0

### Features

#### A program can render a usage error as its own document

- `CliRuntime.main` takes `renderUsageError: { command, render }`. When the parser rejects an invocation, `render({ errors, commandPath, setting })` may return a document (a JSON envelope under `--format json`, say): it is printed alone on stdout, the help and errors go to stderr, and the exit code stays `usageExitCode`. Returning `undefined` keeps the default output byte for byte. It is never called for `--help`, `--version` or a bare invocation.

- `setting(flag)` reads a global `Setting` flag's value as core would provide it on the failing command path, through core's own parser: `Option.none()` when the setting is not in scope for that subcommand, its value is rejected, a local flag shares its name, or its parse is asynchronous.

```ts
CliRuntime.main(program, {
  platform,
  renderUsageError: {
    command: cli,
    render: ({ errors, setting }) =>
      Option.contains(setting(Format), "json")
        ? JSON.stringify({ ok: false, usage: errors.map(String) })
        : undefined,
  },
});
```

### Documentation

- `CliUi.live` no longer lists `Stream.merge` among the streams that subscribe too late for an event published at once: `merge` starts both sides immediately, so a merged `Stream.fromPubSub` is subscribed in time; `buffer` and a concurrent `flatMap` still subscribe late

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/walker | dependency | updated | 0.30.0 | 0.31.0 |

## 0.30.1

### Refactoring

- File and OSC 8 link encoding replaces unpaired UTF-16 surrogates with core's `String.toWellFormed` instead of a hand-rolled regular expression; the encoded output is unchanged

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |

## 0.30.0

### Breaking Changes

- Requires `@effected/glob` 0.23.0 (`peerDependencies`: `^0.23.0`), a breaking release from 0.22.0. A consumer still on 0.22.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.23.0 in the same install as this release.

### Bug Fixes

- Display width counts a spacing prepended concatenation mark, such as ARABIC NUMBER SIGN (U+0600), as one visible column instead of zero, unless the grapheme after it is wide and takes the mark into its own cell. Columns, truncation and padding that contain these marks now line up with what a terminal draws, and agree with `string-width` 9 across every assigned code point.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.29.0 | 0.30.0 |

## 0.29.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |

## 0.29.0

### Breaking Changes

- Requires `@effected/glob` 0.22.0 (`peerDependencies`: `^0.22.0`), a breaking release from 0.21.0. A consumer still on 0.21.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.22.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.29.0 |

## 0.28.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.28.0 |

### Maintenance

- Takes `ink` from the `effected:build` catalog instead of silk's. The published range is unchanged.

## 0.28.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.12.0 | 0.12.0 |
| @effected/walker | dependency | updated | 0.27.0 | 0.28.0 |

## 0.28.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/env | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/github-commands | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/kit | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/source | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/walker | dependency | updated | 0.26.0 | 0.27.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.27.2

### Documentation

- Examples import `@effect/platform-node` by subpath, such as `import * as NodeServices from "@effect/platform-node/NodeServices"`, instead of from the package root. The root re-exports `NodeRedis`, so copying a root import fails wherever the `redis` peer is not installed. [#1318][#1318]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/env | dependency | updated | 0.11.0 | 0.11.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.27.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.11.0 | 0.11.0 |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/walker | dependency | updated | 0.25.1 | 0.26.0 |

## 0.27.0

### Breaking Changes

#### `@effected/config-file` is no longer a peer

- `ConfigIssueRenderer.render` now takes the structural `ConfigIssueSource` (`{ readonly issue?: unknown }`) instead of `ConfigValidationError`, so the optional `@effected/config-file` peer is dropped (#1183). A `ConfigValidationError` is still assignable, so calls compile unchanged; remove the peer from your manifest if nothing else needs it.

#### `CliUi.prompt` overloads

- With a real `otherwise` (any value but `undefined`) the error type is `Cancelled` alone, since a non-interactive run answers and cannot fail (#1199). A `catchTag("NotInteractive")` after such a prompt is now a type error: delete it. Without `otherwise`, or with `{ otherwise: undefined }`, `NotInteractive` stays in the error type.

### Features

- `CliExit.report(code, line)` writes one stderr line, records the exit code and succeeds, for hook-style commands that must say why they exit non-zero without failing (#1178).
- `CliExit.reportCause(cause, codeOf)` reports a failure cause as one sanitized stderr line, `<code> <tag>: <message>`, and records the code you choose for it. An interrupt-only cause re-interrupts and writes nothing.
- `Fmt.suggest` delegates to `@effected/source`'s `EditDistance`, a new dependency. [#1237][#1237]
- `CliEnvOptions.helpFlags` and the `CliHelpFlags` type let a program choose which flags request help.
- `useStyle` gives Ink views access to the active style.
- `TestTerminal.make({ forbidInput })` builds a test terminal that fails if the program reads input.
- `CliTest.run` accepts `expectExit`, and failures surface as `CliTestFailure` so tests can assert on the exit code.

### Bug Fixes

- Help printed after a usage error on stderr now follows stderr's own terminal check, so colour and styling no longer depend on whether stdout is a terminal. [#1233][#1233]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | peerDependency | removed | workspace:^ | — |
| @effected/env | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/glob | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/kit | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/walker | dependency | updated | 0.25.0 | 0.25.1 |
| @effected/source | dependency | added | — | 0.4.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

## 0.26.0

### Breaking Changes

- The three carrier libraries are renamed so the `@effected/cli`, `@effected/mcp` and `@effected/engine` names are free for the `effected` tool's own packages. Rename every import and dependency; there is no compatibility shim, and every subpath (`./ui`, `./testing`, `./guard`, `./node`) carries over unchanged.

| Old name | New name |
| :-- | :-- |
| `@effected/engine` | `@effected/kit` |
| `@effected/cli` | `@effected/cli-kit` |
| `@effected/mcp` | `@effected/mcp-kit` |

### Refactoring

- Dependents rename their imports and dependency declarations to the new package names. The `effected` catalog lists the renamed packages under their new names. [#1229][#1229]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/config-file | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/env | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/github-commands | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/glob | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/kit | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/walker | dependency | updated | 0.24.0 | 0.25.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.25.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### Inherited flags in subcommand help

- Subcommand help now lists ancestor flags, including `CliAudience.flags()` (`--agent`, `--human`, `--ci`, `--audience`), under an `INHERITED FLAGS` section between `FLAGS` and `GLOBAL FLAGS` instead of under `FLAGS`. Snapshot tests of subcommand help change. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/config-file | dependency | updated | 0.22.1 | 0.23.0 |
| @effected/engine | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/env | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/github-commands | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/glob | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.23.0 | 0.24.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.24.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.22.0 | 0.22.1 |
| @effected/env | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/walker | dependency | updated | 0.22.0 | 0.23.0 |

## 0.24.0

### Breaking Changes

- `CliTest`'s `RunResult.exitCode` is now `number | null`, and `RunResult` gains `signal`. A child killed by a signal reports `exitCode: null` with the signal named. `SpawnedBin.exitCode` is `Effect<number | null>` and no longer fails after the default kill. Narrow on `null` where you read it.
- `Fmt.describe` and `Fmt.causeMessage` now delegate to `@effected/engine`'s `ErrorText`; their output is unchanged, but a custom copy should move to `ErrorText`.

### Features

#### CliFormat

- `CliFormat.flag` takes aliases (map your names onto built-in formats, such as `human` to `auto`) and custom formats that are offered and yielded as themselves for the caller to render.
- `CliFormat.printJson` is the JSON half of `CliFormat.print` on its own, an `Effect<void>` with no requirement, so a CLI that keeps its own `--json` flag prints JSON the kit's way (#1128).
- `CliFormat.flag` offers `--format` only. A retired `--json` is not supported: a CLI that still accepts it keeps its own hidden `Flag.Boolean("json")` and maps it to the `json` format.

#### Testing and suggestions

- `CliTest.spawn` starts a bin and returns at once with stdout and stderr line streams, `kill`, `exitCode` and `result`. Both streams replay to every reader and the child is killed when the scope closes (#1120).
- `RunOptions.forceKillAfter` (default 2 seconds) escalates to SIGKILL for a child that ignores SIGTERM.
- `Fmt.suggest` gives a did-you-mean list with `effect/cli`'s threshold (#1134), and `ConfigIssueRenderer` appends it to unknown-key lines (#1114).

### Bug Fixes

- `CliTest.spawn`'s `kill()` returns normally for a child that has already exited, on its own or at the same moment, instead of failing with `PlatformError`. A kill that fails on a child still running still fails, and `exitCode` and `result` still report how the child ended. [#1151][#1151]
- `CliPrompt.fallback` and `CliUi.fallback` answer with `otherwise` again in a run that is not interactive, such as a piped agent or CI run. Core skips a `withFallbackPrompt` fallback entirely when its `TerminalCapabilities.canPrompt` is `false`, which lost the default and exited `64`. `CliInteractive.layer` and `CliInteractive.layerTest` now hold core's `canPrompt` open, so the kit's own interactivity decision governs. A `TerminalCapabilities` with `canPrompt: false` provided inside the program bypasses the kit's fallbacks.
- `CliEnv.layer` and `CliEnv.layerTest` install core's `TerminalCapabilities` from the kit's `TerminalEnv`, so core's built-in help colour follows the kit's colour rule, where `FORCE_COLOR` wins over `NO_COLOR`. [#1145][#1145]
- `CliRuntime.main` with `helpOnUsageError: "stderr"` now routes a usage error's help through core's `CliOutput.Presenter`. A `CliOutput.Formatter` or `Console` provided inside the program is honoured: its help goes to stderr beside the errors instead of staying on stdout. A `CliOutput.Presenter` provided inside the program replaces the routing. [#1145][#1145]
- `CliRuntime.main` and `CliRuntime.reportFailures` report a handler failure that carries a `CliError.userMessage` once. `Command.runWith` renders any such failure itself and re-fails with it, and the kit printed a second `[FAIL] <Tag>` line after it. The failure keeps the exit code a handler failure gets: its `exitCodes` entry by tag, then `exitCode`, then `1`. [#1145][#1145]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/config-file | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/engine | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/env | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/github-commands | dependency | updated | 0.6.2 | 0.7.0 |
| @effected/glob | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/walker | dependency | updated | 0.21.0 | 0.22.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.23.0

### Breaking Changes

- `FailureDetails` gains a required `exitCode`, a type break for code that builds the literal itself. A `render` hook reads the tag from the `error` argument it already receives.
- `env.displayPath` now reaches `Doc.print`, live-view frames, a live view's `final` document and `CliUi.context`, not only the failure report. Paths in normal output change if you set it.
- cli now depends on `@effected/engine` and `@effected/commands` as regular dependencies. `MainOptions.distribution` provides engine's `CurrentDistribution` and appends the carrier to `--version`.

### Features

- `Fmt` gains `pad`, `stripAnsi`, `isEscapeOnly`, `ranges`, `describe` and `causeMessage`.
- `CliUi.routeStream` routes a foreign stream line by line above a live view, and `CliUi.liveDetached` hosts a live view from code not built on Effect, with `render` allowed to be an Effect resolved under the same env layer.
- `CliLog.parseLevel(text)` returns an `Option<LogLevel>`.
- `CliRuntime.main` accepts `exitCodes` and `displayPath: { relativeTo }`.
- `CliFormat` provides a shared `--format` flag paired with `Doc.print`.

### Bug Fixes

- `CliFailure.toDoc` never throws: an error whose `stack`, `message`, `cause`, `issue` or `_tag` getter throws renders with that part missing.
- `Fmt.width`, `Fmt.truncate` and `Fmt.sanitize` recognize two-byte escapes and DCS/SOS/PM/APC strings.
- `CliLog.parseLevel` rejects inherited keys such as `constructor`. [#1111][#1111]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/config-file | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/engine | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/env | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/glob | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/walker | dependency | updated | 0.20.1 | 0.21.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.22.2

### Refactoring

- Exports that carry statics now declare real signatures instead of `typeof` the local value, so the published declarations and API docs show them. There is no runtime or call-shape change. [#1101][#1101]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/env | dependency | updated | 0.5.0 | 0.5.0 |
| @effected/walker | dependency | updated | 0.20.0 | 0.20.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.22.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.19.1 | 0.20.0 |
| @effected/env | dependency | updated | 0.5.0 | 0.5.0 |
| @effected/walker | dependency | updated | 0.19.0 | 0.20.0 |

## 0.22.0

### Breaking Changes

- `Render.githubLog` and `Doc.print` now render a top-level collapsible as plain text (title plus indented body) when `groupDepth > 0`, that is, inside an `ActionLogger.group`. Previously they emitted a second `::group::` that GitHub does not nest. Output at depth zero is unchanged. [#1091][#1091]

### Features

- `RenderContext` and `RenderContextOfOptions` gain an optional `groupDepth`. `Render.context` reads the shared group-depth fiber-local (keyed by `WorkflowCommand.groupDepthKey` from `@effected/github-commands`) and sets `groupDepth` when it is above zero; `Render.contextOf` forwards it.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.19.0 | 0.19.1 |
| @effected/env | dependency | updated | 0.5.0 | 0.5.0 |
| @effected/github-commands | dependency | updated | 0.6.1 | 0.6.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.21.0

### Features

- `Fmt.duration` accepts any `Duration.Input`. A number is still milliseconds and is used as given; a `bigint` is nanoseconds, as in core. An invalid, negative or infinite input formats as `0ms` instead of throwing.

### Documentation

- Fixes API Extractor link and code-span warnings in the `ui` TSDoc. [#1066][#1066]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/env | dependency | updated | 0.5.0 | 0.5.0 |
| @effected/github-commands | dependency | updated | 0.6.0 | 0.6.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.20.0

### Bug Fixes

- `CliUi.run` no longer reports a cancel when a screen crashed in the same tick as the cancel and a finalizer also failed. The run fails with the crash and the finalizer's defect only, as it does when no finalizer fails. [#1039][#1039]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/env | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/github-commands | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/glob | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.18.0 | 0.19.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.19.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/env | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/github-commands | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/glob | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/walker | dependency | updated | 0.17.0 | 0.18.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.18.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/env | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/github-commands | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/glob | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/walker | dependency | updated | 0.16.0 | 0.17.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.17.0

### Features

- `CliTheme.promptTheme` sets core `Prompt.Theme` `colors` from the kit's own colour decision, so prompts and the wizard are byte-clean at colour level `none` and never re-read `process`.

### Documentation

- `CliEnv` and `CliRuntime` TSDoc no longer tell bins to pass `process.stderr.isTTY`; the option is an override.

### Tests

- New tests prove core's deferred terminal-input acquisition. `gateTerminal` and `gateWizard` are kept. [#1000][#1000]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.14.3 | 0.15.0 |
| @effected/env | dependency | updated | 0.1.2 | 0.2.0 |
| @effected/github-commands | dependency | updated | 0.2.2 | 0.3.0 |
| @effected/glob | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/walker | dependency | updated | 0.15.1 | 0.16.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.16.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.14.2 | 0.14.3 |
| @effected/env | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/github-commands | dependency | updated | 0.2.1 | 0.2.2 |
| @effected/glob | dependency | updated | 0.10.0 | 0.10.1 |
| @effected/walker | dependency | updated | 0.15.0 | 0.15.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.16.1

### Bug Fixes

- `Render.githubLog` now neutralizes legacy `##[` workflow commands inside `Doc.annotation` messages, titles and file names, and inside collapsible group titles, the same way it already did for plain lines. Text a bundle author or pull request controls can no longer inject `##[group]`, `##[endgroup]` or similar into an annotation line. Closes #980.
- `@effected/cli/ui/testing` no longer leaks a cursor-show escape (`ESC[?25h`) to the test runner's real stderr when a test mounts an Ink view on the fake streams. Closes #983. [#986][#986]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/env | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/github-commands | dependency | updated | 0.2.0 | 0.2.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#986]: https://github.com/spencerbeggs/effected/pull/986

## 0.16.0

### Features

- `LiveHandle` gains `printAbove(stream, line)`, for a host that forwards output it did not write itself (a child process's stderr, a test runner's captured streams) and must know where it went. It prints `line` and a line break above the mounted live frame, through Ink's writer for `"stdout"` or `"stderr"`, and returns `true`; when no frame is mounted (between runs, after `close`, or a view that never mounts because the run is not interactive) it writes nothing and returns `false`, so the caller can send the line elsewhere. The check and the write are one synchronous step, so a frame cannot unmount between them (Ink still drops the line while a render has suspended the terminal). Unlike `logConsole`, it leaves the no-frame case to the caller.
- `CliUiTestLive` in `@effected/cli/ui/testing` gains `write(stream, bytes)`, which writes bytes straight to the fake terminal's stdout or stderr past Ink and the view, reproducing a child process or another library tearing a mounted frame. It also gains `stdoutWritten` and `stderrWritten`, the bytes written to each stream alone, to assert which stream a line landed on. [#981][#981]

```ts
const routed = handle.printAbove("stderr", "build: compiling");
if (!routed) {
	// no frame is mounted; write it somewhere else
}
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#981]: https://github.com/spencerbeggs/effected/pull/981

## 0.15.0

### Breaking Changes

#### `LiveOptions.drainPerformance` is removed

- The option cleared React's development-build user-timing entries after every render. Ink 8, which the `ink` peer requires, brings `react-reconciler` 0.34, and that reconciler clears each measure as it records it, so the drain no longer did anything. It was also harmful: its `performance.clearMeasures()` was process-wide and wiped a program's own measures along with React's. `CliUi.live` now clears nothing.

- Migration: delete `drainPerformance` from any `CliUi.live` or `CliUiTest.live` options. Nothing replaces it, and nothing is needed.

### Features

#### Truncate and wrap options on `Doc.lines`

- `Doc.lines(lines, options?)` now takes `{ truncate?, wrap? }`, applied to every entry exactly as `Doc.line` applies them. `wrap: false` keeps each entry whole, `truncate` cuts to the width with an ellipsis (and wins over `wrap`), and markdown output keeps entries whole. The `Lines` block gains optional `truncate` and `wrap` fields.

### Bug Fixes

- `useTerminalSize` now shares a single stdout `resize` listener per stream, however many components follow the size. This covers `DocView`, `Viewport`, `Tabs`, `Select`, `MultiSelect`, `Confirm`, `TextInput`, `Toggle`, `KeyHelp` and `CliUi.live`. Previously each component added its own listener, so a screen mounting 10 or more `DocView` rows printed Node's `MaxListenersExceededWarning` into the Ink frame. There is no API change.

### Documentation

- `CliUiTest.session` now documents that each run of a `CliUi.live` view counts as a mount for `next` and `mounts`. [#960][#960]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#960]: https://github.com/spencerbeggs/effected/pull/960

## 0.14.0

### Breaking Changes

- `@effected/cli` now targets Ink 8. The `ink` peer is `^8.0.0`, and the `react` and `@types/react` peers are `^19.3.0`. A consumer on Ink 7, or on React older than 19.3, must upgrade both before updating.

### Bug Fixes

- Under GitHub Actions, text the CLI prints (plain, ANSI and markdown renders, failure reports, and an Ink screen's `DocView` output) now carries the new `CommandNeutralizer` marker, U+2800, in place of the zero-width space. The runner skips zero-width characters, so the old marker did not stop workflow-command injection. See the `@effected/github-commands` release for the security detail. Neutralized text is one blank column wider per marker.
- `useTerminalSize` no longer relies on Ink's stdout typing exposing `columns` and `rows`; it reads them from the TTY stream and falls back for non-TTY streams.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github-commands | dependency | updated | 0.1.0 | 0.2.0 |
| @types/react | peerDependency | updated | ^19.2.0 | ^19.3.0 |
| ink | peerDependency | updated | ^7.1.1 | ^8.0.0 |
| react | peerDependency | updated | ^19.2.0 | ^19.3.0 |

[#959][#959]

### Maintenance

- The `CliUiTest` harness and its terminal model are adapted to Ink 8.
- The `drainPerformance` option is now a no-op under Ink 8 and is kept only for API stability. [#959][#959]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#959]: https://github.com/spencerbeggs/effected/pull/959

## 0.13.0

### Features

- `FailureDetails` gains the required `isCancelled` and `isNotInteractive` flags, so a render can skip the issue-report footer for a cancelled prompt. Code that builds a `FailureDetails` by hand must now supply both fields.

### Documentation

- The `helpOnUsageError` TSDoc names `env.formatter` as the formatter it uses. [#944][#944]

### Refactoring

- Code-span pipe escaping in table cells is reworked with no change in behaviour.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.14.2 | 0.14.2 |
| @effected/env | dependency | updated | 0.1.0 | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944

## 0.12.0

### Breaking Changes

- Several behaviours change in ways a consumer can observe. Check each against your own output and tests.

- A human whose output is piped now gets unbounded width: output is no longer wrapped at 80 columns. Use `Doc.line` with `{ wrap: false }` to opt a single line out of wrapping elsewhere

- The span trail on a failure now defaults to `"app"`, so spans from kit packages are hidden. Set the spans option to `"all"` to restore the full trail, or `"off"` to drop it

- `Counter.label` is now a union (a plain string or `{ one, other }`), so code that reads it must narrow it first

- A share headline that read `1/2 change` now reads `1/2 changes`; update any snapshot that pinned the old text

- `TextInput.step` now moves the cursor and deletes by grapheme rather than by code point

- A status vocabulary's glyph is sanitised wherever it is drawn, so control sequences in a glyph no longer reach the terminal

- Inside a `CliUiTest` session, live views never render in Ink debug mode. stdout and stderr stay two streams (`stdoutWritten` / `stderrWritten`), merged in write order by `written` and `transcript`, and `CliUiTest.live` no longer aliases stderr to stdout. The harness mounts at `maxFps` 1000

- The internal `themeForAudience` helper was removed; use `CliTheme.forAudience`

### Features

#### Screens and live views

- `CliUi.map` maps a screen's answer to another value (#907)
- `CliUi.lazyView` loads a live view on demand and accepts either the view itself or a `{ default }` module. `LiveOptions.final` prints a final document for non-interactive runs, where `render` is never called (#908)

#### Text and prompts

- `TextInput` takes a `mask` option: `true`, a replacement string, or a predicate over the value. A predicate mask latches on until the value is emptied, and masks and cursor movement work per grapheme (#916)
- `Doc.line` accepts `{ wrap: false }` to keep a line on one row (#911)
- `Doc.counter` labels can be `{ one, other }`, and a share headline reads its plural form by the total (#919)

#### Audience-aware output

- `CliTheme.forAudience` applies the audience rule to a theme, so an agent never gets an escape sequence. `CliLog.status` logs a status line on the diagnostics channel with its glyph painted through that rule and its text sanitised, with an optional `indent` (#918)
- The failure span trail is configurable with `"app" | "all" | "off"`, `env.appModule` names the application's own module, `env.spansEnvVar` lets an environment variable choose the mode, and `FailureDetails.lines` exposes the rendered lines. An `Effect.fn` call and its `X (definition)` frame now show as one `X` entry (#920)

#### Testing

- `CliUiTestSession` exposes `transcript`, `written`, `stdoutWritten`, `stderrWritten`, `stdoutTranscript` and `stderrTranscript`, plus `renderPath` (#917)
- The new `@effected/cli/ui/testing/serializer` subpath ships a snapshot serializer for Vitest's `snapshotSerializers` (#909)

### Bug Fixes

- A `lazyView` whose module has no view fails with a clear error, latches per view and warns once
- A `CliLog.status` numeric indent is clamped to 64 spaces
- `appModule` matches Windows span paths, and a kit companion's own spans are kept
- Ink's frame throttle no longer races the test harness's settle step [#933][#933]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.14.0 | 0.14.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#933]: https://github.com/spencerbeggs/effected/pull/933

## 0.11.0

### Breaking Changes

- On the `0.x` line breaking changes ship as `minor`; the changes below can need action on upgrade.

#### New peers and dependencies

- `@effected/env`, `@effected/walker` and `@effected/glob` are new **required** peers. Declare them beside `@effected/cli`: as regular dependencies in a bin or tool, as peers in a library.
- `@effected/github-commands` is a new regular dependency; nothing to declare unless you import it yourself.
- `ink`, `react` and `@types/react` are **optional** peers, needed only for the new `@effected/cli/ui` entrypoint. The package root and `./testing` never load them.

#### `CliColor` follows Node's colour precedence

- `CliColor.enabled` now decides through `@effected/env`, using Node's `getColorDepth` rules:

- `FORCE_COLOR` is honoured and beats `NO_COLOR`; it forces colour even without a terminal, and `FORCE_COLOR=0` forces it off.

- `NODE_DISABLE_COLORS` and `TERM=dumb` turn colour off, as a non-empty `NO_COLOR` already did.

- On Windows (`OS=Windows_NT`), a terminal gets truecolor, as Node gives on Windows 10 build 14931 and later.

- Elsewhere, a terminal Node's table does not recognise (no `TERM`, `COLORTERM` or known `TERM_PROGRAM`) gets no colour, as in Node.

- A harness that checks for escape-free output without a terminal should pin `FORCE_COLOR=0`, since a `FORCE_COLOR` inherited from CI now colours the output.

#### The default failure report is a document

- Without a `render` option, `CliRuntime.reportFailures` and `CliRuntime.main` no longer print `String(error)`. They print `CliFailure.toDoc(cause)`, rendered for the audience:

- a status line (`✗ Error: boom`, or `[FAIL] Error: boom` when no environment services are provided);

- for a defect, a cleaned stack of file links, with `node_modules` and runtime frames hidden and counted (`env.stackFrames: "all"` keeps every frame);

- a schema failure as a tree.

- The report is still written through the logger, and exit codes are unchanged. Tests asserting the exact line `Error: boom` need updating.

- `FailureDetails` gains two required members, `defaultLines` and `lines({ status? })`: the report the kit would write, with the run's colour, links and `displayPath`. A hand-built `FailureDetails` literal (typically in a test of your `render`) must supply them.

- `CliRuntime.defaultRender(error, details, { status? })` is now exported and returns plain lines.

#### Log text is sanitised

- `CliLogger` now removes escape sequences and control characters from what a program logs: a line break stays one and a tab becomes a space. A custom `render` receives the string parts already sanitised. This changes bytes in plain output, agent output included, for any log message that carried a tab or an escape. Under GitHub Actions, a line the runner would read as a workflow command is also neutralized.

#### `CliRuntime.main` builds the platform under the logger

- The platform layer is now built under `CliLogger`, so log lines it writes while building go to stderr rather than stdout. Lines returned by a consumer `render` are neutralized under GitHub Actions and stripped of escapes for an agent or CI audience.
- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Features

- `@effected/cli` grows from a failure-reporting boundary into the presentation layer of an `effect/cli` program. It decides the **audience** (a person, an agent or a CI job), what the terminal can do, the theme, how a document and a failure are drawn for that audience, and when a run may prompt. It still adds no parser and no command model: `effect/cli` owns those.

#### The one wiring

```ts
import { CliAudience, CliRuntime } from "@effected/cli";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Command } from "effect/cli";

const root = Command.make("tool").pipe(
  Command.withSharedFlags(CliAudience.flags()),
  Command.withSubcommands([init, verify]),
);

NodeRuntime.runMain(
  CliRuntime.main(CliAudience.run(root, { version: "1.0.0" }), {
    platform: NodeServices.layer,
    env: { audienceEnvVar: "TOOL_AUDIENCE", log: { envVar: "TOOL_LOG_LEVEL" } },
  }),
);
```

- `CliRuntime.main`'s new `env` option builds the `@effected/env` services, the theme, editor links and interactivity once, inside failure reporting. It also accepts `formatter`, `displayPath`, `stackFrames`, `editorLinks` and `stderrIsTerminal`.

#### Audience and interactivity

- `CliAudience.flags()` adds `--audience`, `--human`, `--agent` and `--ci` as shared root flags; a repeated or conflicting flag exits `64`. `--audience` lists its choices once in help. `CliAudience.run` resolves the audience before core parses, so parse-time fallback prompts see it. A root without the flags is a compile error.
- `CliEnv.layer` builds the environment outside `main`; `CliEnv.layerTest({ tty, term, audience, columns, color })` fixes it in a test.
- `CliInteractive` says whether a run may prompt. It defaults to `false`, so a forgotten wiring never prompts. A pipe, an agent, CI and `TERM=dumb` are not interactive.
- `CliPrompt.fallback` makes a core `Prompt` the fallback for a missing flag or argument, only when interactive, with an `otherwise` value. `Cancelled` (exit `130`) and `NotInteractive` (exit `64`) report themselves in one fixed line. Non-interactive runs never attach to the terminal, so piped stdin stays readable.

#### Theme

- `CliTheme` paints by token: `success`, `failure`, `warning`, `info`, `error`, `muted`, `accent`, `emphasis`. `Token.hex`, `Token.named` and `Token.style` build styles; `NamedColor` uses chalk and Ink spelling (`redBright`, `blackBright`, `gray`), and a name outside it paints nothing.
- `Status.core` is the shared status vocabulary (`success`, `skip`, `pending`, `info`, `warning`, `failure`), and `Status.extend` adds your own with typed names and severity folding. `Glyphs` switches to ASCII under `TERM=dumb`.
- `CliMessage.success`, `info`, `warning`, `failure` and `status` write one themed outcome line that no log level silences.

#### Documents and renderers

- `Doc` is a plain-data document model: headings, paragraphs, lists, tables, counts and counts tables, trees, collapsibles, code and diff blocks, strong and emphasis text, and links.
- `Doc.print` picks the renderer by audience: ANSI for a person, plain for an agent, a GitHub Actions log under Actions, and plain for other CI. `Render.plain`, `Render.ansi`, `Render.markdown` (for a step summary or a file) and `Render.githubLog` are pure functions of a document and a `RenderContext`, built with `Render.context` or `Render.contextOf`.
- A table with no header text and no rows draws nothing in every renderer, or only its overflow line when a cap hid rows, so an empty `Doc.countsTable([])` is safe to print.
- `CliLinks` turns file targets into OSC 8 links for people only: `vscode://file/…` when a `.vscode/` directory sits at the workspace or git root, `file://` otherwise.
- `CliFailure.toDoc` draws a failure as a document, and the `CliDoc` protocol lets your own error class supply its document.
- `Fmt` adds width-aware `truncate`, `width`, `duration`, `percent`, `plural` and `sanitize`. `GithubAnnotation` writes `::error file=…,line=…::` annotation lines.

```ts
import { CliExit, CliMessage, Doc } from "@effected/cli";
import { Effect } from "effect";

const report = Effect.gen(function* () {
  yield* CliMessage.info("syncing 2 repositories");
  yield* Doc.print([
    Doc.table(
      [{ header: "Repository" }, { header: "Files", align: "right" }],
      [
        ["acme/widgets", "12"],
        ["acme/gadgets", "3"],
      ],
    ),
  ]);
  yield* CliMessage.warning("acme/gadgets has no default branch");
  yield* CliExit.set(1);
});
```

#### Output safety

- An agent audience never receives an escape sequence of any kind, even from an explicit `format: "ansi"` or a live view's own colours.
- Under GitHub Actions, every kit path that writes text it did not author neutralizes workflow commands: `Doc.print`, `Render.*` through a context, `CliMessage`, the failure report (a consumer `render` included), `CliLogger`, `CliLog`, and every frame of a live view. In `CliLog`'s NDJSON, a `##[` inside a record is written as the JSON escape `##[`, which decodes to the same text.

#### Logging

- `CliLog.layer` is opt-in diagnostics that owns the logger set: a level variable (`envVar`) or fixed `level`, `format: "auto" | "json" | "pretty"`, an optional file sink, `CliLog.component` prefixes and `extraLoggers`. With `format: "auto"` the audience decides: NDJSON for an agent or CI, plain text for a person. `plainLogger: false` keeps diagnostics only. Use it instead of `CliLogger.layer`, never beside it; `CliRuntime.main` builds it from `env.log`.

#### Interactive screens: `@effected/cli/ui`

- `CliUi.run` runs an Ink screen as a scoped Effect; `CliUi.prompt` asks from a handler with an `otherwise` value, and `CliUi.fallback` asks for a missing flag.
- Widgets: `Select`, `MultiSelect`, `Confirm` with `Toggle` rows, `TextInput`, `Tabs`, `Viewport` and `KeyHelp`. Your own screens use `KeyTable` and `useKeys` for keys, and `Styled`, `useTheme`, `useGlyphs` and `useTerminalSize` for the theme.
- Raw mode, the cursor and bracketed paste are restored on every exit, including a crash or an interrupt.
- `CliUi.live` folds a `Stream` or a `PubSub` subscription of events into state and draws each run in place while it goes. Log lines go above the frame through `handle.logConsole`, and `handle.close` folds everything still queued. When nobody is watching (a pipe, an agent, CI, `TERM=dumb`), each run's final frame prints once instead.
- `DocView` draws a `Doc` inside Ink exactly as `Doc.print` would, and `UiProvider` with `CliUi.context` gives an Ink tree you mount yourself the same theme.

```tsx
import { CliUi, Select } from "@effected/cli/ui";

const pickProfile = Select.screen({
  message: "Profile",
  choices: [
    { label: "library", value: "library" },
    { label: "application", value: "application" },
  ],
});

const profile = CliUi.prompt(pickProfile, { otherwise: "library" });
```

#### Testing

- `@effected/cli/testing` adds `TestTerminal`, which drives core prompts with keys in a test.
- `@effected/cli/ui/testing` adds `CliUiTest`: `render` mounts a screen on in-memory streams (`press`, `type`, `chunk`, `frame`, `result`), `view` mounts a display-only element, `session` drives a whole command's screens, and `live` runs a live view on the production render path with a `TestClock` tick. `CliUiTest.serializer` is a Vitest snapshot serializer for styled frames. [#905][#905]

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.13.1 | 0.14.0 |
| @effected/env | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/glob | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/walker | dependency | updated | 0.14.1 | 0.15.0 |
| @effected/github-commands | dependency | added | — | 0.1.0 |
| @effected/env | peerDependency | added | — | 0.1.0 |
| @effected/glob | peerDependency | added | — | 0.9.0 |
| @effected/walker | peerDependency | added | — | 0.14.1 |
| @types/react | peerDependency | added | — | ^19.2.0 |
| ink | peerDependency | added | — | ^7.1.1 |
| react | peerDependency | added | — | ^19.2.0 |

[#905][#905]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#905]: https://github.com/spencerbeggs/effected/pull/905

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.10.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.12.0 | 0.13.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.9.0

### Features

- `CliRuntime.main`'s new `helpOnUsageError` option reroutes a usage error's
  help document to stderr, beside the error itself, instead of core's
  default of printing it to stdout. `"stdout"` keeps core's behaviour (the
  default); `"stderr"` keeps stdout clean for a caller that parses it, such
  as a hook piping JSON through `jq` — an unknown flag, a bad value or an
  unknown subcommand then writes nothing to stdout. An explicit `--help` and
  a bare invocation of a command group still print to stdout: neither is an
  error.

- `ReportFailuresOptions.render` now receives a second argument,
  `FailureDetails`, carrying the whole `Cause` the program failed with and
  `isDefect` — whether the reported error is a defect (a `die`, a thrown
  exception, a bug) rather than a typed failure from the error channel. A
  renderer can use it to render a typed failure as one line and a defect as
  a full report, without guessing from the error's shape. A renderer that
  takes only `error` still fits. [#840][#840]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.12.0 | 0.12.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#840]: https://github.com/spencerbeggs/effected/pull/840

## 0.8.0

### Breaking Changes

- On the `0.x` line breaking changes ship as `minor`; the changes below need action on upgrade.

#### `CliLogger`'s default `stderrFrom` is now `"All"`

- Every log level now goes to stderr by default, closing #716. Previously `stderrFrom` defaulted to `"Error"`, so `Info`/`Warning` went to stdout as program output — fine for a tool whose output *is* its log lines, but wrong the moment stdout is a machine-readable document, since a `--format=json` command would interleave its warnings into the JSON stream.

- Write program output with `Console.log`, never `Effect.log`. Pass the old default explicitly if your CLI relies on it:

```ts
import { CliLogger } from "@effected/cli";

CliLogger.layer({ stderrFrom: "Error" }); // restores the previous default
```

#### `reportFailures` no longer double-renders a `UserError`, and `ShowHelp` exit codes changed

- `Command.runWith` already renders a `CliError.UserError` itself, through its `CliOutput` formatter, before re-failing with it — `CliRuntime.reportFailures` and `CliRuntime.main` now detect that (the mark `runWith` flips) and skip printing it a second time, exiting with the usage code (`64` by default) instead of the generic fallback.

- A `UserError` marked with an explicit exit code keeps it: `CliRuntime.reported(userError, 3)` exits `3`, not the usage code. Such an error is treated as already printed and is not rendered, so use a different error type if the program has not printed it.

- A bare `ShowHelp` — `--help`, or a root invocation with no parse errors — still exits `0` silently. A `ShowHelp` carrying parse errors now exits `usageExitCode` (default `64`, BSD `EX_USAGE`) instead of the previous fallback of `1`.

### Features

#### `CliRuntime.main` and `MainOptions`

- Assembles a whole program in the one order that reports every failure well: a fresh `CliExit` cell, then your platform layer (inside failure reporting, so a layer-build failure renders as one line instead of escaping to a stack trace), then failure reporting, then the logger outermost.

```ts
import { CliRuntime } from "@effected/cli";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Command } from "effect/unstable/cli";

NodeRuntime.runMain(CliRuntime.main(Command.run(root, { version }), { platform: NodeServices.layer }));
```

#### `CliExit` and findings exit codes

- A findings command — a linter that found problems, say — can now exit non-zero on a *successful* run, with finalizers intact on any runtime:

```ts
import { CliExit } from "@effected/cli";

yield* CliExit.set(2); // highest code set during the run wins; must be an integer 0..255
```

- `CliExit` is a `Context.Service`, not a reference, so forgetting to provide it is a type error. A program run under `CliRuntime.main` must not provide `CliExit.layer` itself — `main` already provides a fresh one.

#### `CliColor`

- The no-color.org colour decision, shared by every renderer:

```ts
import { CliColor } from "@effected/cli";

CliColor.enabled; // Effect<boolean, never, Stdio> — off when stdout isn't a terminal, or NO_COLOR is a non-empty value
CliColor.formatterLayer(); // wires effect/unstable/cli's CliOutput.Formatter to the same decision
```

#### `ReportFailuresOptions.usageExitCode`

- A new option controlling the exit code for a usage error (a `ShowHelp` carrying parse errors, or an already-rendered `UserError`), separate from the general failure fallback. Defaults to `64`.

#### `@effected/cli/testing`

- A new subpath, never reachable from the main entrypoint, for spawning a **built** CLI bin hermetically in tests: [#821][#821]

```ts
import { CliTest } from "@effected/cli/testing";

const sandbox = yield* CliTest.sandbox({ path: process.env.PATH ?? "" });
const result = yield* CliTest.run("dist/bin.js", ["--help"], { sandbox, execPath: process.execPath });
// { exitCode, stdout, stderr } — a non-zero exit is data, never a failure
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#821]: https://github.com/spencerbeggs/effected/pull/821

## 0.7.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.11.1 | 0.12.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.6.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.10.1 | 0.11.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.5.2

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.10.0 | 0.10.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.9.0 | 0.10.0 |

## 0.5.0

### Features

- `CliRuntime.reported` now preserves the error's type: a new `<E extends Error>(error: E, exitCode?: number): E` overload returns the very instance a typed caller passed (the marks are added in place), so a program can `Effect.fail(CliRuntime.reported(typedError, code))` and keep `catchTags` narrowing downstream without an `as typeof error` cast. The `unknown -> Error` fallback is unchanged: a non-`Error` value is still wrapped in a plain marked `Error`, and the exit code still defaults to `1`. `schemastore-cli` drops its three casts and its local re-typing wrapper. [#726][#726]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#726]: https://github.com/spencerbeggs/effected/pull/726

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.8.0 | 0.9.0 |

## 0.4.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.7.1 | 0.8.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.3.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.6.0 | 0.7.0 |

## 0.3.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.5.2 | 0.6.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.2.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.4.2 | 0.5.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.1.0

### Features

- ### New package: `@effected/cli`
  The boundary layer of a command-line program built on `effect/unstable/cli` — how output reaches a human, how a failure is reported, and how a schema issue becomes a sentence. It is **not** a CLI framework: core owns parsing, flags, the command tree and help, and this package must never grow a second one.

  Everything here shares one property: a consumer only discovers the need by shipping bad output to a person. None of it fails a type-check, a test, or a review of the code in isolation.
  ```ts
  import { CliLogger, CliRuntime } from "@effected/cli";
  import { NodeRuntime } from "@effect/platform-node";
  import { Effect, Layer } from "effect";

  const MainLive = Layer.mergeAll(AppLive, CliLogger.layer());

  NodeRuntime.runMain(program.pipe(CliRuntime.reportFailures(), Effect.provide(MainLive)));
  ```
  **`CliLogger`** renders a log record as a plain line and routes `Error`/`Fatal` to stderr. Effect's default logger emits `[00:33:56.619] INFO (#2): message`, which is right for a service being scraped and wrong for a tool someone is watching. It reads the `Console` off the fiber rather than writing to `process.stdout`: `Logger.make` takes a synchronous callback and a `Sink` write is an `Effect`, so `Stdio` is unreachable from a logger — and the reference approach keeps the package platform-free while making the stream split assertable, which a `process.stdout` write is not. `References.LogToStderr` is honoured as a one-way override: it can force everything to stderr, never move an error onto stdout.

  **`CliRuntime.reportFailures`** fixes *where* a failure is reported. A platform `runMain` composes its reporting `tapCause` around the already-provided effect, so an unhandled failure prints through Effect's **default** logger — outside your layers, in the format `CliLogger` exists to replace, on **stdout**. This catches inside the program, renders through your logger, and re-fails carrying `Runtime.errorExitCode` and `Runtime.errorReported`, so the exit code is right and the runtime does not report it twice. No platform import. An error that already carries its own exit code keeps it; an interrupt is left alone.

  **`SchemaIssueRenderer`** and **`ConfigIssueRenderer`** flatten an issue tree to `unknown key at groups.g.cleanup.rulesetz`. Core ships the formatters this wraps, and they are effectively undiscoverable — they live on `SchemaIssue` rather than `SchemaError` or `Schema`, are named `makeFormatter*`, and `SchemaError.message` does not use them, so printing the error hints at nothing. One phrasing is overridden: core's `"Expected no excess property"` describes the schema's rule rather than the user's mistake. Lines are deduplicated, because a union otherwise repeats the same unknown-key line once per branch, burying the lines that say which shapes were allowed.

  `@effected/config-file` is an **optional** peer, consumed only by `ConfigIssueRenderer`, which is a module nothing else imports — so a consumer who does not install it never reaches for it at runtime. [#352][#352]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/config-file | dependency | updated | 0.3.1 | 0.4.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#352]: https://github.com/spencerbeggs/effected/pull/352
