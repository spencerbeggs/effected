# @effected/kit

Platform-free primitives shared by every front end of an Effect v4 tool:
distribution identity, remediation, launch context, a one-permit lane for
process-global work with its scoped restores, transport-neutral process
crash guards (`./guard`) with a shared telemetry build for their flush, the
trace level from an environment variable, and process-wide stdout diversion
(`./node`).

**Design doc:** `@./okf/modules/kit.md` — Load when: changing the public
surface, adding a new cross-front-end primitive, or deciding whether a
capability belongs here versus in `@effected/cli-kit` or a consumer's own
`engine` package.

## No IO, with one licensed exception behind `./node`

`effect` is the only peer, and there are two regular dependencies, both pure:
`@effected/source` (`UntrustedText`'s terminal character classes) and
`@effected/telemetry` (`CauseMessage.fromUnknown`, which `ErrorText.causeMessage` is). `purity.test.ts` waives
each in that file alone. No
`process`, no `node:` import, no platform package — not even as a
devDependency edge into `src/`. There is no IO here and nothing to provide
at the edge.

The one licence: `src/StdoutDivert.ts`, exported only from `./node`
(`src/node.ts`), imports `node:buffer` (a string chunk's encoding).
`__test__/purity.test.ts` waives that import in exactly that file,
and `__test__/entrypoints.test.ts` pins that neither `.` nor `./guard`
reaches it and that `./node` (source and built) reaches only `effect` and
`node:buffer`. It still reads no `process`: the host is passed in.

**Kit dependents are `@effected/mcp-kit` (peer) and `@effected/cli-kit` (a regular
dependency, for `CliRuntime.main`'s `distribution` option).** Why a regular
dependency → `@./okf/decisions/cli-engine-edge.md`. Adding any other
dependent is a new Decision, not a drive-by import.

## Public surface

One module per concept. `src/index.ts` is the only re-exporting module.

- `src/Distribution.ts` — `Distribution` (`Schema.Struct` + type),
  `DistributionField` (`Schema.NullOr(Distribution)`), `CurrentDistribution`
  (a `Context.Reference`, not a `Context.Service` — reading it adds nothing
  to `R`), `distributionSuffix`.
- `src/Remediation.ts` — `Remediation` (`Schema.Struct` + type): what a
  caller, usually an agent, should do after a failure.
- `src/ErrorText.ts` — `ErrorText` (`describe`, `causeMessage`, `of`,
  `withOutput`): any value as error text, never throwing. `withOutput`
  duck-types `messageWithOutput()` (git, commands, lsp errors) and otherwise
  is `describe`; the kit names none of those packages. A defect needs no caller handling:
  an `Error` defect is its message, a message-less tagged error its `_tag`,
  and an Effect `Cause` its reasons in order (failure and defect read with
  `of`, interruption `interrupted`, joined `;`), because a `Cause`'s JSON
  drops an `Error` defect's message. An `Exit` failure reads exactly as its
  `Cause`; a success reads `succeeded` or `succeeded: <value text>`, so it is
  never mistaken for a failure's message. `@effected/cli-kit`'s `Fmt.describe`,
  `Fmt.causeMessage` and `Fmt.errorText` ARE these functions (delegation
  pinned by identity in cli's `Fmt.test.ts`), so a CLI and an MCP server
  describe a failure alike. `ErrorText.causeMessage` is `CauseMessage.fromUnknown`
  from `@effected/telemetry`, the same function.
- `src/DurationWords.ts` — `DurationWords` (`format`), `DurationWordsUnit`,
  `DurationWordsOptions`: a duration in words for a sentence (`2 hours 30
  minutes`). `@effected/cli-kit`'s `Fmt.durationWords` IS `format` (identity
  pinned in cli's `Fmt.durationWords.test.ts`); the behaviour suite lives
  here in `__test__/DurationWords.test.ts`.
- `src/Distribution.ts` also carries `withDistributionVersion(d)(formatVersion)`
  (decorates a `--version` formatter shaped like
  `CliOutput.Formatter["formatVersion"]` with `distributionSuffix`; it WRAPS
  the formatter in effect, coloured or custom, never replaces it) and
  `withDistribution` (provides `CurrentDistribution` from a nullable value).
  `@effected/cli-kit`'s `CliMainOptions.distribution` is built on both.
- `src/UntrustedText.ts` — `UntrustedText` (`line`, `block`, `verbatim`, `LINE_LIMIT`,
  the code-point predicates) and `UntrustedTextLineOptions`: another party's
  text made safe for an agent or a JSON consumer, with no terminal assumed.
  `line` is prose as one capped line; `verbatim` is a path or an id and
  removes only controls, line breaks, bidi controls and TAGs. The removal
  class of `line` is built from Unicode properties (`Cf`,
  `Default_Ignorable_Code_Point`, `Co`, `Noncharacter_Code_Point`) with
  three carve-outs, and **the pass order is load-bearing for idempotence**:
  invisibles go first, controls and fillers become spaces before the
  selector and joiner passes (a Hangul filler is a letter to Unicode and
  would otherwise keep a joiner beside it), and white space collapses last.
  Every pattern is a one-character class or a one-character lookaround; the
  cut strips its tail with a backward scan, never a pattern anchored at the
  end. `whitespace: "preserve"` swaps only the last pass (each non-U+0020
  white-space character to one space, no trim) and keeps the spaces before
  a cut's ellipsis. Tests spell every character as a code point number.
  `mcp-kit`'s `ToolFailure.line` is `line` with the echo cap.
  `block` is the multi-line form and what `@effected/cli-kit`'s `Fmt.sanitize`
  applies after its ANSI strip: same tables, no collapse, no cap. It keeps
  private-use code points and U+2800 (the workflow-command neutralizer's
  marker: turning it to a space would re-arm a neutralized line), replaces a
  noncharacter with U+FFFD rather than removing it, and keeps a bidi mark only
  on a line with a right-to-left letter. Controls are REMOVED there, not
  spaced, so its joiner pass runs after them; the bidi-mark pass is last and
  per line.
  `block(text, { invisible })` takes `"remove"` (default), `"reveal"` or
  `"keep"`; `line` takes `"remove"` or `"reveal"`. Reveal runs the SAME passes
  with a marker (`UntrustedText.marker(cp)`, `<U+202E>`) as the replacement,
  so it marks what the default removes or replaces (space and U+FFFD cases
  included); `keep` is the control rule alone. `revealed(text)` returns the
  pieces (`UntrustedTextSpan`, a marker has `codePoint`), which is how
  `cli-kit` paints markers and tells one from a typed `<U+202E>`: it brackets
  each marker with U+FDD0/U+FDD1, which the first pass has already marked in
  the text itself. `line`'s cut moves back to a marker's start, AFTER the
  grapheme step (a combining mark after `>` pulls the cut into the marker).
  Bidi isolates are never kept by the default, balanced or not.
  **A carriage return is a line end only directly before a line feed.** Any
  other one is a space (remove, keep) or `<U+000D>` (reveal): the pass runs
  AFTER the removals, so CR and LF with only removed characters between them
  are a line end, and before the per-line bidi pass. `PLAIN`, the fast path,
  admits `\r` only as `\r\n`. `escapes: "reveal"` marks every control under
  any `invisible` (a pre-pass; this module strips no sequence as a unit, so a
  sequence reads `<U+001B>[31m`), and `spaces: "reveal"` marks the `Zs` code
  points other than U+0020. Under `keep`, `revealed` scans for markers
  directly instead of bracketing: kept text can hold U+FDD0/U+FDD1.
  `hazards(text)` locates what `line` changes, in the text as given
  (`UntrustedTextHazard`: `offset`, `length`, `codePoint`, `kind`,
  `verbatim`). **`line` and `hazards` run the one `LINE_PASSES` list**, so add
  or reorder a pass there and nowhere else; `hazards` carries each kept code
  unit's original offset through the passes. A pattern in the list matches
  one code point and replaces it with nothing or one code unit.
  `marked(text, select?)` writes the selected hazards as markers, and
  `cutAt(text, limit)` is the cut that splits no surrogate pair and no marker
  (it shares `markerStart` with `line`'s cut; `mcp-kit`'s
  `ToolFailure.truncate` is built on it).
  `__test__/UntrustedText.hazards.property.test.ts` pins the agreement with
  `line` and `verbatim`.
- `src/LaunchContext.ts` — `LaunchContext` (`usable`, `resolve`,
  `projectDir`, `isUnsubstituted`), `ProjectDirInput` and `ResolveInput`:
  resolves launch-supplied locations from caller-supplied `argv`/`env`/`cwd`
  rather than reading `process` itself. `usable` (trim, reject empty and
  `${VAR}`) is the one guard; `resolve` returns `Option`; `projectDir` is
  `resolve` with the `cwd` fallback. No host constant (`CLAUDE_PLUGIN_DATA`)
  is baked in: callers pass `keys`.
- `src/Exclusive.ts` — `Exclusive` (`make`, `promise`, instance `run`),
  `ExclusivePromiseOptions`, `ExclusiveRunOptions`, `ExclusiveTimeout`: a one-permit lane. Queue wait
  is interruptible; once the permit is held the caller's interrupt is
  masked; the REQUIRED timeout interrupts only the body; the body's scope
  closes, then the permit is released, then the caller sees the outcome.
  `Exclusive.promise` aborts its signal on interrupt and then WAITS for the
  promise to settle (core's `Effect.promise` abandons it). That wait hangs
  forever on a promise that ignores its signal; `abandon: true` aborts and
  resumes at once instead. The body's scope still closes before the permit
  is released either way.
- `src/ProcessScope.ts` — `ProcessScope` (`chdir`, `env`), `ProcessCwdHost`,
  `ProcessScopeError`: scoped restores of the working directory and an env
  record. The state is passed in (structural host, plain record), so the
  module reads no `process`. No temp-dir helper: it would be IO, which this
  package does not do.
- `src/ProcessGuard.ts` — `ProcessGuard` (`run`, `parseInjectCrash`) plus the
  `ProcessGuardHost`, `ProcessGuardPolicy`, `ProcessGuardControl`,
  `ProcessGuardOptions` and `ProcessGuardInjection` types: transport-neutral
  crash guards. Exported **only** from the `./guard` subpath
  (`src/guard.ts`), never from `src/index.ts`.
- `src/ProcessTelemetry.ts` — `ProcessTelemetry` (`make`, instance `layer`
  and `beforeExit`) and `ProcessTelemetryOptions`: one build of an
  application's telemetry layer shared by a stdio server's program and
  `ProcessGuard`'s `useBeforeExit` flush, built on its own `ManagedRuntime`
  with `LogToStderr`. Its `loggers` option installs the server's own loggers
  beneath the layer while it builds (`Layer.provide(layer, Logger.layer(loggers))`):
  without it core's OTLP logger merges with that runtime's Effect defaults and the
  set replaces the server's logger (#1614). Carrier-neutral: `@effected/mcp-kit`'s `McpTelemetry`
  delegates to it, and a Language Server uses it directly. Its failed-flush
  `Effect.logError` is an `ALLOWED` entry in `__test__/library-log-levels.test.ts`.
  The full behaviour suite is mcp-kit's `McpTelemetry.test.ts`; kit's own
  test covers the core contract and the `ProcessGuard` crash flush.
- `src/TraceLevel.ts` — `TraceLevel` (`parse`, `spellings`, `read`,
  `layerFromEnv`) and `TraceLevelReading`: the trace level from an
  environment variable, one meaning for every entry point. `cli-kit`'s
  `internal/levels.ts` and `internal/traceLevel.ts` delegate here.
  `layerFromEnv` sets `Tracer.MinimumTraceLevel`, which the root
  `__test__/telemetry-imports.test.ts` allows in this one file
  (`TRACER_OWNERS`).
- `src/TelemetryRedaction.ts` — `TelemetryRedaction` (`layer`, `tracer`, `nameOnly`, and `current`, `cause`,
  `exportAs` for a carrier whose failure report is a log message, which cli-kit's `CliRuntime` uses) and the
  `TelemetryFailure`, `TelemetryFailureReplacement`, `TelemetryRedactor` and `TelemetryRedactionOptions` types: an
  application's telemetry layer with its tracer and the loggers it adds rewriting each error of a failure before
  export (#1611), and each success emptied. `withoutValues` is the same rewriting with a redactor that keeps each error's
  text, so only the live value and the live error go (#1818): `ProcessTelemetry.make` and cli-kit's `CliRuntime.main`
  apply it to whatever layer they are handed, and `github-actions` has a copy (`src/internal/spanResults.ts`), having
  no edge to this package. The root `__test__/span-results-copies.test.ts` fails when the two differ. `layer` and
  `tracer` mark their tracer with a registered symbol both copies read, so an application's redactor is never handed a
  stand-in. `TelemetryRedaction.results.test.ts` holds it, the Language Server wiring and OTLP fidelity included.
  The module replaces only each span's `end`, on the inner span, never the span object. The loggers it wraps
  are those in the layer's output that were not installed where it was built, plus core's `Logger.tracerLogger` by
  identity in the layer's own set (its span events carry the printed cause; PR #1620 review). A layer that adds no
  logger provides none; its tracer rewrites the `effect.cause` attribute of any event a wrapped logger did not
  write. Like `TraceLevel.ts` it is a
  `TRACER_OWNERS` entry in the root `__test__/telemetry-imports.test.ts`. Its export assertions read
  `@effected/testing`'s `OtlpCapture`; cli-kit's `CliRuntime.redaction.test.ts` and mcp-kit's
  `McpTelemetry.redaction.test.ts` prove the two carrier paths.
- `src/StdoutDivert.ts` — `StdoutDivert` (`install`, `scoped`, `buffer`),
  `StdoutBuffer`, plus the `StdoutSink`, `StdoutDivertHost`,
  `StdoutDivertOptions`, `StdoutDivertScopedOptions` and `StdoutDiversion`
  types. Exported **only** from `./node`. Process-wide, not
  async-context-scoped (that is `@effected/mcp-kit/node`'s `StdioCapture`):
  `install` replaces the stream's `write` once per stream, behind a
  `globalThis` `Symbol.for("@effected/kit/StdoutDivert")` registry keyed by
  the stream, with a stack of sinks (newest catches, restore in any order,
  idempotent; every `original` is the pre-first-install `write`). A write
  made while a sink is serving goes to the sink below it, or is dropped,
  never to the real stream. The last restore puts the original back only
  when `write` is still the patch; otherwise the patch stays as a
  pass-through so a later wrapper keeps working. **A diverted write always
  returns `true`**, never the sink's answer: `false` sends a caller to wait
  for a `drain` on stdout, which is not backed up and never emits one, so a
  `pipeline(…, process.stdout)` stalled behind a busy stderr (PR #1536
  review); a stream sink buffers instead. `original.write` and the
  no-sink pass-through keep the real return value. **Callbacks are called with
  `null`**: Node's `Console` reads any other first argument, `undefined`
  included, as a write error and throws reading `_writableState`
  (`StdoutDivert.test.ts` pins it with a real `Console`). `scoped` restores
  THEN logs the drained text once, so its log line goes wherever the logger
  writes (an outer `install` diverts it). `__test__/StdoutDivert.process.test.ts`
  spawns `fixtures/hook.mts` through `@effected/testing`'s `SourceProcess`
  (tsx over the sources) with a `--no-divert` control.

## `./guard` has no runtime import at all

`src/guard.ts` and `src/ProcessGuard.ts` import nothing, not even `effect`
or a type: the guards must be listening before anything a server's
`main.ts` loads evaluates. `__test__/entrypoints.test.ts` pins the source
graph AND the built `dist/prod/npm/pkg/guard.js` graph to `guard` +
`ProcessGuard` with zero packages; `@effected/mcp-kit`'s own entrypoint test
re-checks the installed copy, because `McpGuard.ts` statically imports it.
The host is structural (`on`/`emit`/`stderr`/`exit`), so the purity rule
holds: `process` is passed in by the caller. `setTimeout` and
`clearTimeout` (for `injectCrash`, and the 2 second `useBeforeExit` bound
when the host passes no `setTimer`) are the only globals used.

`injectCrash` takes `at: "load" | "connected" | "signal"`. `"signal"` installs a
`SIGUSR2` listener through `host.on` (the host's third `on` overload, which
`McpGuardHost` in mcp-kit repeats) beside the two crash listeners and emits the
injected crash synchronously on each signal: the one way a test chooses when a
post-connect crash lands, so a guard exit's `useBeforeExit` flush is provable
end to end for a serving process (mcp-kit's `McpGuard.test.ts` ships a tool
call's span to an `OtlpCollector` this way, with a `SIGKILL` control). No other
`at` listens for a signal.

`ProcessGuard.run` launches nothing. The caller's `load(guard)` starts the
server and calls `guard.markConnected()` once it is serving (a plain
callback, so a non-Effect LSP and `McpGuard`'s `McpStdio.launch` `onReady`
use the same shape) and `guard.useFormat(fn)` to upgrade the fallback
formatter. `guard.useBeforeExit(fn)` sets a plain `() => Promise<void>`
(last call wins) that every guard-made exit awaits, bounded by 2 seconds,
before `exit(1)`; a second crash while it is pending exits at once.
`__test__/ProcessGuard.beforeExit.clock.test.ts` drives the bound with
`TestClock` through a `setTimer` that sleeps on the test's clock: a hook
that settles after the bound exits once and reports once, and a
`useBeforeExit` made while a hook runs neither restarts it nor runs. Report
wording is `McpGuard`'s, unchanged, because `McpGuard.run` is now this
guard plus an MCP launch.

## Test and build

Tests live in `__test__/`, use `@effect/vitest`, assert with `assert.*` —
never `expect`.

```bash
pnpm vitest run --project @effected/kit   # this package's tests, from the repo root
pnpm build --filter @effected/kit   # from the repo root
```
