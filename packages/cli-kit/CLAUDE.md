# @effected/cli-kit

The boundary layer of an `effect/cli` program: `CliLogger`,
`CliRuntime` (including `CliRuntime.main`), `CliExit`, `CliColor`,
`SchemaIssueRenderer`, `ConfigIssueRenderer` — plus a `./testing` subpath
exporting `CliTest` (with its `CliTestFailure`, raised by `expectExit`), for spawning a built bin hermetically in tests. Every
export but `CliTest` is presentation, and `CliTest` is test tooling behind
its own entrypoint so it never enters a CLI's runtime import graph.

It also owns how a program's output is written for whoever is reading it: the
document IR (`Doc`, plain frozen nodes), the pure renderers over a
`RenderContext` (`Render.plain`, `ansi`, `markdown`, `githubLog`, and
`Render.context(stream)` to build one from the services), `Doc.print`,
`GithubAnnotation`, editor-aware `CliLinks` (a `{ file, base }` target links a
file under a directory, confined to it by the layer's own `target` alone:
a custom `target` calls `CliLinks.fileOf`), `CliPath` (`shown`, `relative`,
`resolve`: string-pure path display, no `Path` in `R`, never throwing) and
`CliFailure`, which is how the default failure report is drawn. An agent is never written an escape of any
kind. Every string that enters a document is sanitised: escape sequences and
control characters are removed, a tab becomes a space, and line breaks are kept
as breaks. Characters a reader cannot see or that reorder a line (bidi
embeddings, overrides and isolates, zero-width, TAG, stray selectors) are
removed too: `Fmt.sanitize` is the ANSI strip, the tab rule, then
`@effected/kit`'s `UntrustedText.block`, the one implementation both packages
share. It keeps private-use glyphs, working joiners and selectors, a bidi mark
on a right-to-left line, and U+2800, the neutralizer's marker (sanitise first,
neutralize last; `Fmt.sanitize.classes.test.ts` pins that no single character
it changes re-arms a neutralized command). The treatment is a choice:
`InvisiblePolicy` is `"remove"` (the default), `"reveal"` (an ASCII marker
`<U+202E>` per character, bold `warning` in `ansi`) or `"keep"` (the
invisible and bidi classes as given; escapes and controls still removed). It
is chosen per node with `Doc.invisible(policy, ...content)` or the `invisible`
option of `Doc.diff`, `diffText`, `verbatim` and `codeBlock`, per render with
`RenderContext.invisible` (`Render.context`, `Render.contextOf`, `Doc.print`),
and per call with `Fmt.sanitize(text, { invisible })`; the node wins over the
context. **A diff reveals by default** (`Doc.diff`, `Doc.diffText`); prose
removes. A marker is one `Span` with `marker: true` (`internal/layout.ts`): one
cell, never cut or wrapped inside. Link targets, status glyphs, annotations
and widget rows (`lineText`) always remove. Bidi isolates are removed even as
a balanced pair on a right-to-left line; `Doc.invisibleChoice.test.ts` and
`Fmt.sanitize.property.test.ts` hold the treatments. Two more choices ride
with `invisible` on the same surfaces (`SanitizeOptions`; resolved per node by
`treatmentOf` in `internal/layout.ts`): `escapes: "reveal"` skips the ANSI
strip and marks every control (`<U+001B>[31m`), default remove even in a
diff; `spaces: "reveal"` marks the space look-alikes, default keep, and
reveal in a diff that reveals. **A carriage return is a line end only before
a line feed**: any other is a space (or `<U+000D>` revealed), so `a\rb` cannot
overwrite a line and raw-text blocks split at `/\r?\n/` alone
(`renderDoc.ts` `LINE_END`); a diff alone drops one carriage return at the
very end of its text, the rest of a CR LF line end (`diffInput`); a site that deletes line breaks (a link target,
`CliPath.shown`, a log indent) strips `[\r\n]` BEFORE sanitising.
`CliPath.shown(..., { strict: true })` adds the `UntrustedText.line`
treatment. `Doc.treatmentOptions.test.ts` holds these. A screen's own
components and an `aside` pane stay the caller's to sanitise. A status vocabulary's glyphs are sanitised too, at one source
(`Status.glyph`, which a theme's `status`, `CliMessage`, `CliLog.status` and
`Doc` all draw through), so a glyph built from data cannot inject an escape
on a trusted line; a theme's glyph set (separators, ellipsis) is configuration.
`CliFormat` pairs a shared `--format` flag with `Doc.print` (plus `json`, also alone as `CliFormat.printJson`);
`Fmt` carries the text helpers: `Fmt.describe`, `Fmt.causeMessage` (the kit's
guarded cause read, never throwing), `Fmt.errorText` and `Fmt.withOutput` are `@effected/kit`'s
`ErrorText` functions, delegated rather than copied, and `Fmt.suggest` is the
"did you mean" list with `effect/cli`'s own two-edit threshold (`@effected/source`'s `EditDistance.suggest`, delegated). `CliFormat.flag`
takes `aliases` and `custom` formats; a CLI that still accepts `--json` declares it itself. `CliRuntime.main` takes `exitCodes` (by
tag), `distribution` (the carrier: engine's `CurrentDistribution` plus the
`--version` suffix, wrapping whatever formatter is in effect) and
`env.displayPath` (a function or `{ relativeTo: root }`, the path display
every renderer, `Doc.print` and a live view's `final` follow).
`telemetry` is the application's tracer/exporter layer, built over the platform (sharing its one build) in a scope
of its own, outside `reportFailures` and inside the logger, so a failing program's spans end and its report is
written before the exporter flushes; a build failure is reported like a program failure, and a failing release
never changes the exit. `telemetry` also takes an effect answering the layer or `undefined` (none), run only where the
layer builds (`Layer.unwrap`), so a dynamic `import()` in it loads the exporter only for a run that asked (#1613).
The program runs under `effected.cli_kit.CliRuntime.main` (inside `env.trace`'s level, inside the platform), opened
with `Effect.useSpan` and provided as `Tracer.ParentSpan` alone, with no stack frame, so the failure report's span
trail never names it. A failure ends it with `error.type` (the `_tag`, else the class name, else `_OTHER`, a plain object's `Object` included); a bare
`--help` ends it as a success and fails after it, and `ExitRequested` is raised outside it. `env.trace` (`level`, `envVar`) is provided to the program as core's `Tracer.MinimumTraceLevel`
only when it resolves a level (it then beats an ambient one); unset leaves the ambient level, and it is read and
warned about as `spansEnvVar` is.
`renderUsageError: { command, render }` prints a document (a JSON envelope) on stdout
for a usage error, and its `setting(s)` reads a global setting's value (and `flag(f)` a
local flag's, on the failing command path) through core's own parser (a probe `Command.runWith` on the usage-error path only), never a
kit lexer: the "not a CLI framework" rule holds.
`okf/modules/cli-kit.md` has the rows.

**Design doc:** `@./okf/modules/cli-kit.md` — Load when:
changing the public surface, the logger's stream routing, the failure-reporting
combinator or the renderers. It carries the reasoning this file only
states. The consumer record behind it is
`@./okf/consumers/reposets.md` — Load when: weighing a
new request against what the first consumer actually reported.

## The rule that defines scope

**Not a CLI framework.** `effect/cli` owns parsing, flags, the command
tree and help. If a change here starts to look like parsing, it belongs upstream
or nowhere. Presentation and interactive UI are in scope —
`@./okf/decisions/cli-grows-presentation-layer.md` — Load when: deciding
whether a capability belongs in this package.

Tier: **boundary** for the root. No platform package, required or optional. The
moment `@effect/platform-node` appears here the package stops being usable from
Bun and Deno for no benefit. `./ui` is integrated, but only for a consumer who
installs its optional peers — `@./okf/decisions/ui-tier-is-integrated-on-opt-in.md`
— Load when: adding a dependency or a peer to this package.

**Nothing in the kit may depend on this but an application or a companion.**
The one kit package that does is `@effected/cli`, a tool package that carries no
tier and imports only the boundary root, so nothing inherits a tier from `./ui`.
Same posture as `app`: the two are siblings, not layers — `app` is the control
plane, `cli-kit` the presentation boundary, and neither imports the other.

**Five regular dependencies, no new peers:** `@effected/github-commands`,
`@effected/source` (`Fmt.suggest` delegates to its `EditDistance.suggest`; pure, no dependencies),
`@effected/telemetry` (`errorTypeOf` for the main span's `error.type`; pure),
`@effected/kit` (the root's `CliRuntime` imports `withDistribution` and
`withDistributionVersion` for `CliMainOptions.distribution`) and
`@effected/commands` (ONLY its `./node-sync` subpath, ONLY from
`ui/internal/inkChalk.ts`, ONLY by a dynamic `import()` when a screen
mounts). None of the five has an `@effected` peer, so the peer closure is unchanged.
`boundary.test.ts` pins that `.` and `./testing` reach no
`@effected/commands` module and that the Ink loader alone reaches
`./node-sync`. Why a regular dependency on engine →
`@./okf/decisions/cli-engine-edge.md` — Load when: adding an edge to engine
or commands, or touching `CliMainOptions.distribution`.

## The `./ui`, `./ui/testing` and `./ui/testing/serializer` subpaths

`./ui` holds the interactive screens: `CliUi` (`run`, `prompt`, `fallback`,
`lazy`, `map`, `live`, `liveDetached`, `routeStream`, `lazyView`, `context`), `DocView`, `UiProvider`, the widgets (`Select`, `TextInput`, `MultiSelect`, `Confirm`,
`Toggle`, `Tabs`, `Viewport`), the key layer (`UiKey`, `KeyTable`, `useKeys`,
`KeyHelp`) and the theme bridge (`Styled`, `inkProps`, `useTheme`,
`useGlyphs`, `useStyle`, `useTerminalSize`). `./ui/testing` holds `CliUiTest`: `render`
for one screen, `view` for a display-only element (no `result`), `session`
for a program that runs several (with a `transcript` and `written` of the terminal, and
`renderPath: "production"` to observe `clear`), `live` for a live view, and `chunk` on every handle to send keys in
one read. `./ui/testing/serializer` (`src/ui-testing-serializer.ts`)
default-exports `CliUiTest.serializer` for Vitest's `snapshotSerializers`; the root
`vitest.config.ts` registers it that way for this package's own project (#909), so a
snapshot test here uses `expect` for the snapshot alone. `okf/modules/cli-kit.md` has the rows.

- **Optional peers `ink` (^8.0.0) and `react` (^19.3.0).** The root never
  reaches them, and `./ui` imports them only when a screen mounts (`loadInk`),
  so importing `./ui` or running a non-interactive program loads neither,
  except that an owned live view without a `final` document loads them to
  print its final frame as a string. `CliUi.lazyView(load)` defers a live
  view's own module (and its React) to the first Ink draw, and a `final`
  document prints through the `Doc` renderers with no Ink at all; both are
  held by `ui/CliUi.live.reach.test.ts` (#908).
  `src/ui/**` may only `import type` from them: only `ui/internal/ink.ts`
  loads them as values (held by `boundary.test.ts`); a missing peer in an interactive run is a defect
  naming both, never a silent fallback.
- **The ui declarations name the root by its package name.** `src/ui/**`
  imports root types as `import type * as Cli from "@effected/cli-kit"`, and
  `effected.toml` keeps `@effected/cli-kit` and `@effected/cli-kit/ui` external
  (`dtsExternals`), so `ui.d.ts` imports the root instead of inlining a copy
  a consumer's root layers could not satisfy —
  `@./okf/decisions/ui-declarations-reference-the-root-by-name.md` — Load
  when: touching `effected.toml`, an entrypoint, or a root type a ui
  signature names. API Extractor's per-module pass cannot read those
  entries, so `declarations.test.ts` stands in for it: the built exports
  match the source and the pinned reviewed lists, every export carries a
  release tag, nothing is left unexported, and a consumer compiled against
  `dist/prod/npm/pkg` resolves `CliTheme` from the root. `tsdocLinks.test.ts` keeps
  `{@link}` targets resolvable. The two "could not harvest per-module source
  locations" build warnings are those entries and are accepted.
- **`CliUi.live` is a scoped live view over a `Stream`, not a screen.** It folds
  events into state in a fiber of the caller's scope and draws runs: a run begins
  at `isStart` (or where an optional `begins(event, before, after)` says, for a
  consumer that joins mid-run) and ends at `isTerminal`; an event outside a run
  that begins none is folded and not drawn, so post-run events never mount a
  second copy, where Ink's own unmount leaves its frame on the terminal; the next
  run mounts afresh below, and `clear()` is never called —
  `@./okf/decisions/live-view-runs-and-modes.md`, `live-never-clears.md` — Load
  when: changing how runs start, end or redraw. One controller fiber owns every
  transition (events, the run's `Schedule.spaced` tick in the run's scope, render
  failures, the stream ending or dying); a failed render degrades the run (unmount
  first, then one warning, the last good frame kept), never kills the view; a
  start during a degraded run ends it and mounts afresh. Clearing a run and
  closing its scope is one uninterruptible step (an interrupt between them
  orphans the mount permit).
  - **Modes** differ only when not interactive (`CliInteractive`: a pipe, a
    non-human audience, or `TERM=dumb`, which cannot move the cursor): `owned`
    prints each run's final frame once as a string at stdout's width, `hosted`
    prints nothing. Neither
    mounts input: Ctrl-C stays the platform's SIGINT and closes the scope.
  - **Subscription and the end:** `events` is a `PubSub.Subscription` (subscribe
    first: the surest) or a stream, whose first pull `live` makes before
    returning (`Stream.fromPubSub` is subscribed; a stream that forks its
    upstream is not). End a view with `handle.close`, which folds what is still
    queued, a subscription's included, and ends the run as the events ending
    would; then close the scope. `PubSub.end(pubsub, last)` is lossless too (the
    view folds the buffer and `last` once, though core repeats it to every take).
    `PubSub.shutdown` drops what the view has not taken, and a bare scope close
    stops the fold at once: both lose a tail. A subscription is taken from
    directly (never `Stream.fromSubscription`), yield-free from a take to the
    inbox, so `close` never drops a taken message.
  - **Height, not width:** the frame is clipped to `rows - 1` (its content keeps
    its height and is clipped, never squeezed); the root takes no width at all —
    `@./okf/decisions/live-height-clamp-not-width.md` — Load when: touching the
    clamp or a widget's width.
  - **Logging while drawn goes through `handle.logConsole`**, which writes every
    `Console` method through Ink's own writers so lines land above the frame, and
    straight to `UiStreams` otherwise; any other write tears the frame —
    `@./okf/decisions/live-logs-through-ink.md`. A host forwarding output it
    did not write calls `handle.printAbove(stream, line)`: `true` once the line
    went above a mounted frame, `false` and nothing written otherwise (check and
    write are one synchronous step; there is no separate "is mounted" query).
  - **An agent and the Actions runner:** an agent gets the colourless theme
    (`CliTheme.forAudience`, the same public rule `Render.context` and `CliLog.status` use) in every tree the
    kit mounts; under GitHub Actions `DocView` neutralizes workflow commands and a
    printed frame is neutralized whole.
  - **`DocView`** draws the `Doc` IR through `Render.ansi`/`Render.plain` as
    `truncate-end` rows, byte for byte the static output; **`UiProvider`** gives a
    tree the kit did not mount the same context (value from `CliUi.context`).
  - **`CliUiTest.live`** drives a view on the production render path under
    `it.effect` (`advance` moves the `TestClock`); `transcript` models the
    terminal, `written` is every raw byte, and `write(stream, bytes)` puts raw
    bytes under the frame: the control that shows a foreign line stranding the
    frame's top row at the next redraw.
- **Only three files may touch Node:** `ui/internal/processStreams.ts` (reads
  the process streams), `ui/CliUiRouteStream.ts` (imports `node:stream` for
  the `Writable` `CliUi.routeStream` returns) and the testing-only
  `ui/testing/fakeStreams.ts`. `inkChalk.ts` imports no `node:` module: it
  resolves Ink's own chalk through `@effected/commands/node-sync`'s
  `ModuleResolver`, loaded lazily by the Ink loader, so importing `./ui`
  loads none of it. `boundary.test.ts` holds the waiver list exact —
  `@./okf/decisions/ui-binds-process-streams.md`,
  `@./okf/decisions/ink-colour-via-inks-own-chalk.md` — Load when: a `./ui`
  file needs a `node:` import or `process`, or touching `inkChalk.ts`.
- **Non-Effect hosts:** `CliUi.liveDetached(options, env)` runs a live view on
  its own fiber for a reporter or plugin and returns `{ handle, printAbove,
  close, exit }`; shut a `PubSub` down only AFTER `close()` resolves, or the
  queued tail is lost. `CliUi.routeStream(original, printer, options)` routes a
  foreign writer's output line by line through `printAbove`, decoding UTF-8
  across writes and flushing the held line on `flush()` or `end()`.
- **Ink hands every key of one stdin read over before React re-renders.** A
  key handler must step from current state (a functional update, a reducer
  or a ref), never render-closure state; test it with `chunk` —
  `@./okf/gotchas/ink-delivers-a-chunk-of-keys-before-rerender.md` — Load
  when: writing or reviewing a key handler or a widget.

## Load-bearing decisions

**`CliLogger` reads `Console.Console` off the fiber.** Not a style choice:
`Logger.make` takes a *synchronous* callback and a `Sink` write is an `Effect`,
so `Stdio` is unreachable from a logger. Writing to `process.stdout` would work
and is what the consumer did first — it drags a platform assumption into a
library and makes the stream split untestable, because asserting it means
stubbing a global inside a runner that writes to those same streams.
`Console.Console` is a `Context.Reference`, so it carries a default, never
appears in `R`, and a test swaps it.

**Compare levels ordinally, never by string equality.**
`LogLevel.isGreaterThanOrEqualTo(logLevel, stderrFrom)` is the test; `logLevel
=== "Error" || logLevel === "Fatal"` hard-codes two names and silently misses
any level above them, including one added upstream. `stderrFrom` defaults to
`"All"` and the threshold is the option (#716; breaking on the 0.x line).

**`LogToStderr` is honoured in one direction only.** It can force everything to
stderr; it must never move an error onto stdout. That is the one guarantee this
logger makes and a reference should not be able to revoke it.

**`CliLogger` writes an entry's cause as `message: reason`** (`ErrorText.of`, sanitised, no stack), because the
kit's rule puts a failure in the cause slot and dropping it hides the reason. An empty or interrupt-only cause adds
nothing; `cause: false` turns it off. `CliLog`'s sinks print the cause their own way.

**`CliRuntime` is a combinator, not a `runMain`.** The failure it fixes is
*where the report happens*: a platform `runMain` composes its reporting
`tapCause` around the already-provided effect, so the report runs outside your
layers and prints through the default logger on stdout. The fix has to happen
inside the effect. Wrapping `runMain` itself would drag a platform choice into
this package.

**`Runtime.errorReported` has inverted polarity relative to its name.** `false`
is what suppresses the runtime's own report; the marker means "should this be
reported". The intuitive `errorReported: true` — "I have reported it, stay
quiet" — produces exactly the double report it was meant to prevent. The test
for this is written so that flipping the source value **fails**, not so that it
merely records the current one.

**`getErrorExitCode` cannot be used alone to decide a code.** It answers `1`
both for an error marked `1` and for an unmarked one, so an `exitCode` option
would silently override a deliberate `1`. Test for the marker with
`Runtime.errorExitCode in error` to keep "the error chose" distinct from
"nothing chose".

**`reportFailures` never renders `ShowHelp`.** `Command.runWith` already
printed the help text or the parse errors before a `ShowHelp` reaches
`reportFailures`, so rendering it again produces nothing but a stray "Help
requested" line. A `ShowHelp` carrying parse errors is instead remapped to
`usageExitCode` (default `64`, BSD `EX_USAGE`); a bare `--help` or root
invocation — `errors` empty — keeps exit `0`.

**`CliRuntime.main` uses a private `ExitRequested` sentinel, not
`process.exitCode`.** Node's `runMain` skips `process.exit(0)` on success, so
a handler that only sets `process.exitCode` on an otherwise-successful fiber
relies on Node's own process-exit machinery to eventually notice that field —
well after Effect's finalizers had their chance to run, and not at all on a
non-Node runtime. `CliExit.set(code)` records a findings code instead; after
the program succeeds, `main` reads the cell and, if non-zero, fails with the
internal `ExitRequested(code)` sentinel — marked with `Runtime.errorReported:
false` so it routes through core's `defaultTeardown` like any other error,
with finalizers intact, on any runtime. `reportFailures` never renders it:
there is nothing to say, only an exit code a successful program already
chose. Nothing outside this package constructs or matches `ExitRequested`.

**`CliExit.layer` is `Layer.fresh`.** Every provide mints a new cell —
without `Layer.fresh`, layers memoize by reference across `Effect.provide`
calls, so a second provide anywhere in the program (a nested
`CliRuntime.main`, a test helper) would silently share the first run's cell
and inherit its code. **A program run under `CliRuntime.main` must NOT
provide `CliExit.layer` itself** — `main` already provides a fresh cell, and
a second provide creates a second, unrelated cell: `CliExit.set` calls made
against that shadow cell never reach the one `main` reads, and a findings run
silently exits `0`.

**The kit never reads the host for stderr's terminal check.** `CliEnv.layer` takes it from core's `Stdio.stderrIsTerminal`, which the platform `Stdio` answers from the host (`process.stderr.isTTY` on Node), so a redirected stderr is unpainted with nothing passed. `env.stderrIsTerminal` is an override for a host whose `Stdio` cannot say (`Stdio.make` without the field answers `false`), never a default a bin must supply; reading `process.stderr.isTTY` inside the root would break the no-`process` rule ([ui-binds-process-streams](../../okf/decisions/ui-binds-process-streams.md)).

**`FailureDetails.isCancelled` / `isNotInteractive` are flags, `isDefect` is not redefined.** A fallback prompt's quit is a defect and a `CliUi.run` quit a typed failure, so `isDefect` cannot say "not a bug"; the flags test the squashed error's class and hold on either channel. `isDefect` stays `!Cause.hasFails(cause)` and no exit code depends on either.

**`CliColor` delegates to `@effected/env`, which reads the environment through `ConfigProvider`, never `process`.**
`enabled` is `TerminalEnv.colorLevel("stdout") !== "none"`, so it follows Node's
`getColorDepth` precedence: `FORCE_COLOR` first (and it beats `NO_COLOR`), then a
non-empty `NO_COLOR`, `NODE_DISABLE_COLORS` and `TERM=dumb`, then the TTY gate
([decision](../../okf/decisions/force-color-honoured-node-precedence.md)). A test
swaps the environment with `Effect.provideService(ConfigProvider.ConfigProvider, ...)`
instead of mutating `process.env`, or fixes the answer with `TerminalEnv.layerTest`.

**The `./testing` split has a reachability test.** `entrypoints.test.ts`
walks the import graph from `src/index.ts` and asserts nothing reachable from
it imports `CliTest` or `testing.ts`, with a positive control proving the
walker actually resolves imports (`./testing` DOES reach `CliTest`) and a
second control proving it resolves the main entry too (`index.ts` reaches
`CliRuntime`). A CLI that only imports `@effected/cli-kit` therefore never pulls
test-spawning machinery — `effect/process`'s `ChildProcessSpawner`
included — into its runtime bundle.

## Testing

The whole surface is testable without stubbing globals: provide a capturing
`Console`, run, and assert on what was written **and on which stream**.

The discriminating mutant for `CliLogger` is **route everything to stdout**. A
suite that still passes is asserting on content and not on stream, which is half
a test — `Warn` is the boundary that catches it.

**Drive levels with `References.MinimumLogLevel`, provided as a service.**
`Logger.withMinimumLogLevel` **does not exist on the v4 line** and is the
obvious first reach. `@effect/vitest`, `it.effect`, `assert.*` — never
`expect`.

**Testing an actual built bin — a real subprocess, not the program in-process
— uses `@effected/cli-kit/testing`'s `CliTest`.** `CliTest.sandbox({ path })`
mints a scoped temp directory with a fresh `HOME` and
`XDG_{CONFIG,DATA,STATE,CACHE}_HOME`, `NO_COLOR: "1"`, and the `path` you
pass as `PATH` — the host environment is never inherited. `CliTest.run(bin,
args, { sandbox, execPath, cwd?, env?, stdin? })` spawns `execPath` with
`[bin, ...args]` over core's `ChildProcess`/`ChildProcessSpawner` and returns
`{ exitCode, signal, stdout, stderr }` as data — a non-zero exit is never a
failure, and a signalled child is `exitCode: null` with its `signal`.
**When `stdin` is omitted, or passed as `""`, the child receives an
already-ended empty input (`Stream.empty`), never an open pipe** — core's
default `"pipe"` stdio stays open until something writes to and ends it, so a
stdin-reading bin would otherwise hang the test. `CliTest.spawn(bin, args, options)`
returns at once with `{ stdout, stderr, kill, exitCode, result }` for a
long-running bin: line streams replayed from the start and drained whether
read or not, so a chatty child never blocks; the child is killed when the
caller's scope closes, `SIGKILL` following `SIGTERM` after `forceKillAfter`
(`2 seconds` by default) so a child ignoring the signal is never left behind.

```bash
pnpm vitest run packages/cli-kit        # from the repo root
pnpm build --filter @effected/cli-kit   # cold
```
