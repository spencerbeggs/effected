---
type: Module
title: "@effected/kit"
description: The platform-free primitives a carrier-pattern tool's own engine package shares across its front ends — distribution stamping, remediation shape, never-throwing error text, durations in words, launch-context resolution, a one-permit lane for process-global work with scoped restores, a path-containment check that fails closed, transport-neutral crash guards, and process-wide stdout diversion on a ./node subpath.
status: stable
x-okfit-kind: package
resource: ../../packages/kit
x-okfit-layer: pure
tags: [architecture, bundle]
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T04:40:19Z
x-okfit-integrity:
  generated:
    body: af291b546a1e3855
---

# @effected/kit

`@effected/kit` is where the primitives every front end of a
carrier-pattern tool shares live, once, fixed. A consumer such as okfit or
vitest-agent ships its own `engine` package that composes its `core` and
its vocabulary into shared programs; this kit package sits *below* that
consumer engine, not beside it — the consumer's engine is the thing that
**stamps `distribution` into envelopes**, and stamping requires reading
`CurrentDistribution`, so the primitive that carries it has to live
somewhere a consumer's engine can depend on without also depending on a
front end.

That is the whole reason this package exists rather than living inside
`@effected/cli-kit` or `@effected/mcp-kit`: **a consumer's engine may not
import `@effected/cli-kit`**, whose own rule is that only applications depend
on it (see [`cli-kit.md`](cli-kit.md)). If `Distribution` lived in `cli-kit`, every
consumer engine that wanted to stamp its own distribution would have to
take a `cli-kit` dependency it structurally cannot carry. Putting `Distribution`,
`Remediation` and `LaunchContext` in a package whose only kit dependents
are the two front ends, `@effected/mcp-kit` and `@effected/cli-kit`, breaks that
knot. See
[D1](../decisions/engine-holds-cross-front-end-primitives.md) for the full
reasoning and the rejected alternatives.

## Public surface

One module per concept, static classes with a private constructor where a
concept groups more than one operation — never an `as const` namespace
object, which loses TSDoc on its members in the built `.d.ts`.

| Export | Kind | Contract |
| --- | --- | --- |
| `Distribution` | `Schema.Struct` and type | `{ name: string; version: string }` — the carrier package a bin was installed through. |
| `DistributionField` | schema | `Schema.NullOr(Distribution)`, for envelopes. `null` means installed directly, not "not yet known." |
| `CurrentDistribution` | `Context.Reference<Option<Distribution>>` | `defaultValue: () => Option.none()`. A front end's `main` provides it once. A `Reference`, not a `Service`, so reading it adds nothing to `R`. |
| `distributionSuffix(d)` | free function | `(d: Option<Distribution>) => string`, giving `" via <name> <version>"` or `""`. A free function, not `Distribution.suffix` — a `Schema.Struct` value carries no statics to hang it from. |
| `withDistribution(d)` | free function | `(d: Distribution \| null \| undefined) => <A, E, R>(self: Effect<A, E, R>) => Effect<A, E, R>`. Provides `CurrentDistribution` to `self`: `Option.some` of a carrier, `Option.none()` for `null` or `undefined`. The one-line form of what a front end's `main` does once; data-last. |
| `withDistributionVersion(d)` | free function | `(d: Option<Distribution>) => (formatVersion: (name, version) => string) => (name, version) => string`. Decorates a `--version` formatter shaped like `effect/cli`'s `CliOutput.Formatter["formatVersion"]`, appending `distributionSuffix(d)`. It **wraps** whatever formatter is in effect (a coloured default, a custom one) rather than replacing it; the suffix is computed once, when applied. `CliRuntime.main`'s `distribution` option is built on it. |
| `Remediation` | `Schema.Struct` and type | `{ hint: string; suggestedTool?: string; suggestedArgs?: Record<string, unknown> }`. The shape okfit and Silk both already use, plus vitest-agent's `suggestedArgs`; vitest-agent's `humanHint` maps onto `hint`. |
| `ErrorText.describe(value)` | static function | `(value: unknown) => string`, never throwing: a string as itself, a value with a string `message` as that message (an `Error`, one from another realm, a plain `{ message }`, even an empty one, except that an empty message beside a string `_tag` — a `Data.TaggedError` or `Schema.TaggedError` declared with no message — is the tag), an Effect `Cause` as its reasons in order joined with `;` (a failure or a defect read with `of`, so a wrapped defect keeps its chain, an interruption as `interrupted`, no reasons as `"[empty cause]"`), an Effect `Exit` as its `Cause` when it failed and as `succeeded` (or `succeeded:` and the value's text, unless the value is `undefined`) when it succeeded, the prefix keeping a success from reading as a failure's message, else its JSON, else `String(value)`, else `"[unprintable value]"`. A throwing getter is a value without a message. Not sanitised. The defect rendering is documented so a caller drops its own `instanceof Error` branch (#1493): an `Error` defect is its message, never its name or stack, and a `Cause`'s JSON, which drops an `Error` defect's message, is never what it returns. Moved here from `@effected/cli-kit`'s `Fmt.describe`, which now delegates (#1141): an MCP front end may not depend on `cli-kit`, and both front ends of one tool must describe a failure with the same words. |
| `ErrorText.causeMessage(value)` | static function | `(value: unknown) => string \| undefined`: the [error-standards](../conventions/error-standards.md) guarded cause read, published. Every distinct non-empty message along the `cause` chain, nearest first, joined with a colon and a space, eight nodes at most, never throwing. It is [`@effected/telemetry`](telemetry.md)'s `causeMessage`, the same function, and `@effected/cli-kit`'s `Fmt.causeMessage` is this one. |
| `ErrorText.of(value)` | static function | `(value: unknown) => string`: exactly `causeMessage(value) ?? describe(value)`, the fallback every I/O site would otherwise spell by hand (#1134); `@effected/cli-kit`'s `Fmt.errorText` is this function. The replacement for a per-site `error instanceof Error ? error.message : String(error)`, which misses a cross-realm error and the cause chain and throws on a prototype-less value. |
| `ErrorText.withOutput(value)` | static function | `(value: unknown) => string`, never throwing: the value's own `messageWithOutput()` when it is a function answering a string (`@effected/git`'s `GitCommandError` and `SigningFailedError`, `@effected/commands`' `CommandFailedError`, `@effected/lsp`'s `LspTestFailure`), otherwise `describe(value)`; a `Cause` or `Exit` reads as `describe` reads it with each failure and defect read through its own `messageWithOutput()` first. Duck-typed: the kit depends on none of those packages (#1689). `causeMessage` and `of` take no such option on purpose: they join one-line messages along a chain, and multi-line output inside that join buries the chain. |
| `DurationWords.format(input, options?)` | static function | `(input: Duration.Input, options?: DurationWordsOptions) => string`: a duration in words for a sentence, `5 minutes`, `1 minute`, `2 hours 30 minutes`, `1 day 4 hours`. Units days to milliseconds, never weeks or longer; balanced as core's `Duration.parts` balances, zero units skipped, the first `parts` (2) of the rest written, singular at exactly one, joined by spaces; never rounded, the remainder below the last unit written or below `smallest` dropped, and below a millisecond always; zero or under one `smallest` unit is `0 <smallest>`, infinity `infinity`, and a negative, negative-infinite or unreadable input zero. A `parts` that is not a positive integer or `Infinity`, or an unknown `smallest`, throws a `RangeError` naming `DurationWords.format`. Moved here from `@effected/cli-kit`'s `Fmt.durationWords`, which is now this function (#1456 item 5): okfit's core writes its tolerance text with it and may not depend on a CLI presentation package. A static class, not a free function, like `ErrorText`, so a later sibling has a home. |
| `type DurationWordsUnit`, `type DurationWordsOptions` | type, interface | `"days" \| "hours" \| "minutes" \| "seconds" \| "milliseconds"`, and `{ parts?: number; smallest?: DurationWordsUnit }`. `@effected/cli-kit`'s `Fmt.durationWords` takes them and exports neither: import them from here. |
| `LaunchContext.usable(value)` | static function | `(value: string \| undefined) => Option<string>`: the value trimmed, or `None` for `undefined`, an empty or whitespace-only string, or a string still carrying a literal `${VAR}`. The one guard every resolver applies; `??` would accept an empty string or a placeholder. |
| `LaunchContext.resolve(input)` | static function | `({ argv?, env, keys }) => Option<string>`: the first usable `argv` value, then the first usable env value in `keys` order. For any launch-supplied location (a host's plugin data directory, an app override) with the caller's own fallback after it. `argv` must be parsed positionals, never raw `process.argv`: every non-empty value is a candidate. |
| `LaunchContext.projectDir(input)` | static function | `({ argv?, env, keys, cwd }): string`: `resolve` with `cwd` as the fallback. Values are trimmed. Pure — `env` and `cwd` are passed in, never read from `process`. |
| `LaunchContext.isUnsubstituted(value)` | static function | `(value: string): boolean`. Detects a literal `${VAR}` that a host such as Claude Code left unsubstituted: a `${` with any `}` after it, found with two linear scans. |
| `type ResolveInput`, `type ProjectDirInput` | interfaces | The parameter shapes `LaunchContext.resolve` and `LaunchContext.projectDir` take; `ProjectDirInput` extends `ResolveInput` with `cwd`. |
| `Exclusive.make` | `Effect<Exclusive>` | A new one-permit lane. Bind it once (module level or layer-built); every call shares it. |
| `lane.run(body, { timeout })` | instance method | `Effect<A, E \| ExclusiveTimeout, Exclude<R, Scope>>`. Runs `body` holding the permit, under the ordering contract below. `timeout` is required. |
| `Exclusive.promise({ try, catch, abandon? })` | static function | `Effect<A, E>`. A promise whose interruption aborts `signal` and then **waits** for it to settle, where `Effect.promise` and `Effect.tryPromise` abandon it. A rejection or a synchronous throw from `try` fails through `catch`; a `catch` that throws dies with what it threw. `abandon: true` aborts and resumes at once, for a promise that ignores its signal. |
| `ExclusiveTimeout` | tagged error | `{ timeout, message }`, `timeout` the formatted duration. By the time a caller sees it, the body's finalizers have run and the permit is released. |
| `ExclusiveRunOptions`, `ExclusivePromiseOptions<A, E>` | interfaces | The option shapes of `run` and `promise`. |
| `PathContainment.isWithinLexical(path, root, candidate)` | static function | `(Path.Path, string, string) => boolean`: whether `candidate` is `root` or under it, comparing resolved spellings only (`..` and trailing separators normalised, links not followed). A sibling sharing a prefix is outside. Pure. |
| `PathContainment.isWithin(root, candidate)` | static function | `Effect<boolean, never, FileSystem \| Path>`: the same question answered from real paths (#1201). The candidate's nearest existing ancestor is resolved with `realPath` and the missing tail appended; a component that is a dangling link is followed to its target (forty hops at most, a loop is outside), so a link out of the root is outside even when its target is absent. Fails closed: only `NotFound` counts as absent, any other failure on a candidate component answers `false`, and the lexical answer stands in only when the root's own real path is `NotFound`. A relative candidate resolves against `root`, in both forms. A point-in-time check. Requires core's `FileSystem` in `R`; the kit owns no backend. Tests use `@effected/memfs` (a devDependency). |
| `UntrustedText.line(text, options?)` | static function | `(text: string, options?: UntrustedTextLineOptions) => string` (#1566): text another party wrote as one plain line of prose for an agent or a JSON consumer. Pure, synchronous, never throwing, linear in the text, assuming no terminal. Lone surrogates become U+FFFD; every format, default-ignorable, private-use and noncharacter code point and U+FFFC is removed (bidi controls, the whole TAG block, zero-width space, word joiner, U+FEFF, soft hyphen, the interlinear annotation controls, every variation selector but the two presentation selectors), keeping the format characters that draw a glyph (the Arabic number and verse signs); C0 and C1 controls and the blank fillers (U+2800, U+3164, U+115F, U+1160, U+FFA0) become a space; U+FE0F and U+FE0E survive only directly after a character with an emoji form; a joiner (U+200C, U+200D) survives only as a single one between non-ASCII letters, marks or pictographs; white space collapses to one space and the ends are trimmed. `whitespace: "preserve"` (#1583, default `"collapse"`) changes that last rule alone, for a row padded into columns: every U+0020 is kept, neither end is trimmed, and each other white-space character (`[^\S ]`, run after the controls and fillers are spaces already) becomes one space, one for one, so the two modes differ in white space only and collapsing a preserved line gives the collapsed line. The result is cut to `limit` UTF-16 code units (`LINE_LIMIT`, 500, by default; below 1 is 1, `NaN` the default, `Infinity` no cut) with `…` as its last unit, counted in the limit, never splitting a surrogate pair, backing off to a grapheme start through `Intl.Segmenter` over a 64-unit window where the runtime has one, and never leaving a space or a joiner before the ellipsis (under `"preserve"` the spaces before the ellipsis stay and only a joiner is stripped: a kept joiner never stands beside a space, so the scan stops after it). Idempotent at any limit, in both modes. A subdivision flag loses its TAGs on purpose: a well-formed tag sequence cannot be told from one carrying a payload. Unassigned code points are kept, so the result does not depend on how new the runtime's Unicode tables are. |
| `UntrustedText.block(text, options?)` | static function | `(text: string, options?: UntrustedTextBlockOptions) => string`, `options.invisible` one of `"remove"` (default), `"reveal"`, `"keep"`. Two class options work under every `invisible`: `escapes: "reveal"` writes every control character as a marker, so an escape sequence, which this module never removes as a unit, reads `<U+001B>[31m`; `spaces: "reveal"` writes each space look-alike (U+00A0, U+3000, U+1680, U+2000 to U+200A, U+202F, U+205F) as a marker, where the default keeps them as visible layout. Reveal writes every character the default removes or replaces as `UntrustedText.marker` (`<U+202E>`), the space and U+FFFD cases included, and marks nothing the default keeps; keep applies the control rule alone and returns bidi controls, invisible characters, TAGs and lone surrogates as given, for text the caller vouches for. Each treatment is idempotent and none re-arms a neutralized workflow command. Bidi isolates are removed by the default even as a balanced pair on a right-to-left line (a pair still draws Latin words and numbers in an order they are not stored in), so a caller that needs them uses `"keep"`. The default: text shown as several lines, with its layout kept and nothing in it that a reader cannot see or that reorders what a reader sees. The one implementation of that rule: `@effected/cli-kit`'s `Fmt.sanitize` is its ANSI strip and tab rule followed by this, so both packages share the code-point tables in this module. Nothing is collapsed, trimmed or cut; tab and line feed are kept, and a carriage return only directly before a line feed (a CR LF line end); any other carriage return is a space under remove and keep and the marker `<U+000D>` under reveal, because a terminal that meets one draws what follows over the start of the line. Removed: bidi embeddings, overrides and isolates (U+202A to U+202E, U+2066 to U+2069), the TAG block, every format and default-ignorable code point that draws nothing (zero-width space, word joiner, U+FEFF, soft hyphen), every variation selector but U+FE0F or U+FE0E directly after a character with an emoji form, and every C0 and C1 control but tab, line feed, a carriage return (judged as above) and the three below. A space each: vertical tab, form feed, U+0085, U+2028, U+2029 (a space and not a line feed, which would start a line the caller did not write) and the Hangul fillers (terminals disagree on their width). U+FFFD each: a lone surrogate and a noncharacter. Judged where they stand: a joiner by `line`'s rule, and a bidi mark (U+200E, U+200F, U+061C), kept one per run on a line that has a right-to-left letter and removed from any other line, the line being what stands between line ends. Kept: private-use code points (glyphs a program writes on purpose), unassigned code points, U+FFFC, and the braille blank U+2800 (one visible blank cell, and `CommandNeutralizer`'s marker). Text that is printable ASCII with tabs and line breaks returns without a pass. Idempotent and linear. It differs from `line` on purpose: `line` also removes private-use code points and noncharacters, turns U+2800 and every line break to a space, removes every bidi mark, collapses white space and caps. No single character `block` removes or replaces turns text `CommandNeutralizer` passed into a workflow command (what it removes outright is inside the neutralizer's ignored class; the rest becomes a space or U+FFFD); an escape sequence is the exception, which is why sanitising comes before neutralizing. |
| `UntrustedText.revealed(text, options?)` | static function | `(text: string, options?: UntrustedTextBlockOptions) => ReadonlyArray<UntrustedTextSpan>`: `block` in pieces for the same options (`invisible` is `"reveal"` when not given; under `"keep"` the markers are found in one scan, since kept text may hold the two noncharacters the other treatments bracket a marker with), kept text and each marker apart (`{ text, codePoint? }`; a marker has `codePoint`). Joining the texts gives what `block` returns. It is how a caller paints markers and tells one from a `<U+202E>` typed into the text. |
| `UntrustedText.marker(codePoint)` | static function | `(codePoint: number) => string`: `<U+` and the number in upper-case hexadecimal, at least four digits, `>`. ASCII, ten code units at most, as wide as it is long, and holds nothing a second pass would mark. Not escaped against the text around it. |
| `UntrustedTextBlockOptions`, `UntrustedTextSpan` | interfaces | The options of `block` and one piece of `revealed`. `UntrustedTextLineOptions` takes `escapes` and `spaces` too, and its `invisible` is `"remove"` or `"reveal"`: `line` marks what it removes (private-use code points and the braille blank included), still folds line breaks and tabs to a space, counts markers in `limit` and never cuts inside one. |
| `UntrustedText.verbatim(text)` | static function | `(text: string) => string`: a path, a name or an id that is passed back. Removes only C0 and C1 controls, U+2028, U+2029, the bidi controls (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069) and the TAG block, to nothing. No collapsing, trimming or cut, and joiners, selectors, fillers, private-use code points and lone surrogates stay, so an unusual real file name still matches the file. Idempotent. |
| `UntrustedText.hazards(text)` | static function | `(text: string) => ReadonlyArray<UntrustedTextHazard>`, each `{ offset, length, codePoint, kind, verbatim }`: every code point `line` with its default options removes or replaces, in order, located in the text as given by UTF-16 offset. `kind` (`UntrustedTextHazardKind`) is one of `control`, `line-break`, `bidi`, `bidi-mark`, `tag`, `joiner`, `variation-selector`, `filler`, `private-use`, `noncharacter`, `lone-surrogate`, `invisible`, so a consumer allows the orthographic kinds (`bidi-mark`, `joiner`, `variation-selector`) by filtering. `verbatim` is whether `verbatim` removes it too. It runs the same pass list as `line`, so the two cannot disagree, and a joiner or selector `line` keeps is no entry. White space `line` only folds and text its `limit` cuts are not reported. Linear. |
| `UntrustedText.marked(text, select?)` | static function | `(text: string, select?: (hazard: UntrustedTextHazard) => boolean) => string`: the text with each selected hazard (all by default) written as a marker and the rest as given, nothing folded or cut. `(hazard) => hazard.verbatim` marks exactly what `verbatim` removes. A function of the hazards and not an option of `verbatim`, because a second parameter on `verbatim` breaks `names.map(UntrustedText.verbatim)` at compile time. |
| `UntrustedText.cutAt(text, limit)` | static function | `(text: string, limit: number) => number`: the offset to cut at so that at most `limit` code units are kept and no surrogate pair or marker is split. `@effected/mcp-kit`'s `ToolFailure.truncate` is built on it. |
| `UntrustedText.isControl` / `isLineBreak` / `isBidiControl` / `isTag` / `isInvisible` / `isBlankFiller` / `isJoiner` / `isPresentationSelector` | static predicates | `(codePoint: number) => boolean`: the classes the forms are built from. `isInvisible` is what `line` removes wherever it stands, read from the runtime's Unicode tables; the rest are range checks. `UntrustedText.test.ts` pins the predicates to both forms over every code point, and `@effected/cli-kit`'s `Fmt.sanitize.classes.test.ts` pins what `Fmt.sanitize` gives every code point to these predicates. |
| `ProcessScope.chdir(host, directory)` | static function | `Effect<void, ProcessScopeError, Scope>`. Enters `directory` and returns to the previous working directory when the scope closes. When the previous one cannot be read (deleted, so `cwd()` throws), the change still happens and nothing is restored; a restore that throws is ignored for the same reason. |
| `ProcessScope.env(env, patch)` | static function | `Effect<void, never, Scope>`. Applies `patch` to an env record and restores every patched key on close. An `undefined` value deletes the key, and a key absent before is deleted again on restore: nothing ever assigns `undefined`, which Node's `process.env` would store as the string `"undefined"`. |
| `ProcessCwdHost`, `ProcessScopeError` | interface, tagged error | `ProcessCwdHost` is `{ cwd(), chdir(directory) }`, which Node's `process` satisfies. `ProcessScopeError` is `reason: "ChdirFailed"`, `path`, `message`, `cause`; nothing was changed, so nothing is restored. |
| `ProcessTelemetry.make({ layer, flush })` | static function | `<ROut, E>(options: ProcessTelemetryOptions<ROut, E>) => ProcessTelemetry<ROut, E>`. The layer passes through `TelemetryRedaction.withoutValues`. One build of an application's telemetry layer shared by a stdio server's program (`.layer`) and the crash guard's flush (`.beforeExit`, a `() => Promise<void>` for `guard.useBeforeExit`). Builds on a `ManagedRuntime` of its own with `LogToStderr`, so the exporter's logs never reach the wire; a second build of `.layer` dies naming `make`; `beforeExit` never builds, never releases, never rejects, and shares an in-flight flush. Moved here from `@effected/mcp-kit`, whose `McpTelemetry.make` now delegates to it (okfit-engine loop, round 1). `options.loggers` installs the server's own loggers beneath the layer while it builds (`Layer.provide(layer, Logger.layer(loggers))`): the build runs on that runtime, so without it a logger the layer merges with the installed ones (core's OTLP logger does) merges with Effect's defaults and the tracer logger, and that set then replaces the server's logger (#1614). A build that fails or dies (core's `Otlp.layerFromConfig` dies on an unparsable `OTEL_*` value) stops the server; recover inside the layer with `Layer.catchCause` to serve without export. Its failed-flush `Effect.logError` is an `ALLOWED` entry in the root log-level test. |
| `TraceLevel.parse(text)`, `TraceLevel.spellings` | static function, static map | `(text: string) => Option<LogLevel>`: `all`, `trace`, `debug`, `info`, `warn`/`warning`, `error`, `fatal`, `none`, any case. `@effected/cli-kit`'s level parsing delegates here, so a log level and a trace level are spelled alike everywhere. |
| `TraceLevel.read(envVar)` | static function | `Effect<TraceLevelReading>`, never failing: `{ level: Option<LogLevel>, invalid: Option<string> }` from the variable through `Config`. Unset or empty is none of either; a non-level carries one warning naming the variable, the value and the spellings. `CliRuntime.main`'s `env.trace.envVar` reads through it. |
| `TraceLevel.layerFromEnv(envVar)` | static function | `Layer<never>`: `Tracer.MinimumTraceLevel` from the variable, or nothing; a bad value warns once on stderr at build. The one kit file the root telemetry-imports test lets set a trace level outside the carriers: the application still decides, by providing it. |
| `TelemetryRedaction.layer(telemetry, options?)` | static function | `<ROut, E, RIn>(telemetry: Layer<ROut, E, RIn>, options?: TelemetryRedactionOptions) => Layer<ROut, E, RIn>`. The application's telemetry layer with its tracer, and every logger it adds, rewriting each `Fail`/`Die` error of a failure through `options.failure` (default `nameOnly`) before the exporter reads it: core's OTLP tracer exports a failed span's message as `status.message` and an `exception` event with message and stack, its logger the same for a logged cause (#1611). Wraps only each span's `end`, on the inner span, so identity, parents, sampling and the tracer's `context` hook are the inner tracer's; a success ends with `Exit.void`, as `withoutValues` does, and an interrupt-only exit passes through; a redactor that throws exports the name alone. Loggers already installed where the layer is built keep the full cause, except core's `Logger.tracerLogger`, which writes a line logged in a span onto it as an event with the printed cause (`effect.cause`): in the layer's own set it is swapped by identity for a redacting copy, and a layer that adds no logger provides none: its tracer rewrites the `effect.cause` attribute of any event a wrapped logger did not write, so the loggers where the layer is used stay in force. A custom logger that writes the cause under another attribute is not recognised. A log line's own message is not rewritten; `CliRuntime.main`'s failure report is handled by cli-kit through `current` and `exportAs`. The second kit file the root telemetry-imports test lets touch `Tracer.Tracer` (`TRACER_OWNERS`). Composes unchanged with `CliRuntime.main({ telemetry })`, `McpTelemetry.make` and `ProcessTelemetry.make`, each proven in its package's tests over `@effected/testing`'s `OtlpCapture`. |
| `TelemetryRedaction.withoutValues(telemetry)` | static function | `<ROut, E, RIn>(telemetry: Layer<ROut, E, RIn>) => Layer<ROut, E, RIn>`. The layer with its tracer handed no live value in the exit a span ends with: a success is `Exit.void`, and a failure holds each error's name, message, stack and `reason` tag as a plain object, through the same rewriting as `layer` with a redactor that keeps the text (#1818). Core's OTLP exporter sends the same bytes as without it, pinned over a table of errors. An interrupt-only exit and a layer with no tracer are unchanged. The carriers apply it with no opt-out: `ProcessTelemetry.make` (so `McpTelemetry.make` and a Language Server) and `CliRuntime.main`; `github-actions` has a copy of the rule in its own `internal/spanResults.ts`, having no edge to this package, and the root `span-results-copies` test holds the two together. A tracer `layer` or `tracer` already wrapped carries a registered symbol and is left alone, so an application's redactor is handed the live error (`original`) and runs once. |
| `TelemetryRedaction.nameOnly`, `TelemetryRedaction.tracer(inner, redact?)` | static value, static function | The default redactor (message is the error's name or tag, stack the one line `<name>: <message>`), and the tracer-level transform `layer` is built on. |
| `TelemetryRedaction.current`, `TelemetryRedaction.cause(cause, redact)`, `TelemetryRedaction.exportAs(message)` | static effect, static functions | For a carrier that logs a report rendered from a failure. `current` is `Effect<Option<TelemetryRedactor>>`, the redactor of the layer in force (a private `Context.Reference` the layer provides). `cause` is the redacted cause the layer exports. `exportAs(Option<unknown>)` makes the loggers the layer wrapped log that message instead of each line's own, or drop the line for `none` (a second private Reference their wrapper reads from the fiber); loggers installed before the layer see the line unchanged. `CliRuntime.reportFailures` exports its report this way: the plain report of the redacted cause, no span trail, as one line. |
| `ProcessGuard.parseInjectCrash(value)` (`./guard`) | static function | `(value: string \| undefined) => ProcessGuardInjection \| undefined`: the shared `<at>:<kind>` grammar (`at` one of `load`, `connected` or `signal`) for a launcher's test-only crash-injection variable; anything else, or no value, is `undefined`. Import-free like the rest of `./guard`. |
| `ProcessGuard.run(options)` (`./guard`) | static function | `(options: ProcessGuardOptions) => Promise<void>`. Installs `uncaughtException`/`unhandledRejection` listeners on a structural `ProcessGuardHost` (`on`, with a `SIGUSR2` overload, `emit`, `stderr`, `exit`; Node's `process` satisfies it, pinned by a compile-time test), then awaits `options.load(guard)`. Launches nothing: `load` starts the server on any transport and calls `guard.markConnected()` once serving and `guard.useFormat(fn)` to upgrade the dependency-free formatter. `guard.useBeforeExit(next)` registers a plain `() => Promise<void>` (a telemetry flush) that runs before every exit the guard itself makes — a crash the policy exits on, or `startup failed` — bounded by 2 seconds; a hook that throws, rejects or times out still exits, reported as one stderr line; a second crash while it runs exits at once; the last call wins. Exits the guard does not make (stdin close, a signal) close the server's scope instead and run nothing: the guard listens for no signal, with one exception, `SIGUSR2` under `injectCrash` at `"signal"`. The optional `ProcessGuardHost.setTimer` lets a test drive the bound. `ProcessGuardPolicy`, a `startup failed` exit 1 on a rejected `load`, and `injectCrash: ProcessGuardInjection` (`at: "load" \| "connected" \| "signal"`, the `"connected"` report raised a tick after `markConnected`; `"signal"` raises the crash synchronously in a `SIGUSR2` listener each time the process receives one, so a test picks the moment with `process.kill(pid, "SIGUSR2")`, and whichever policy half holds then applies: a crash the policy exits on after connect runs the `useBeforeExit` flush end to end, and one it only logs leaves the server serving for the next signal; POSIX only) are exactly `McpGuard`'s, which is now this guard plus an MCP launch. |
| `StdoutDivert.install(host, { to })` (`./node`) | static function | `(host: StdoutDivertHost, options: StdoutDivertOptions) => StdoutDiversion`. Replaces `host.stdout.write` for the whole process, so every write (module top level, a late timer, `console.log`/`info`/`debug`/`dir`/`table`) goes to `to`, until `restore`. The diversion carries `original` (the stream's `write` from before the first install, bound) for the protocol payload, `active`, and an idempotent `restore`. Throws `RangeError` when `to` is the stream itself. |
| `StdoutDivert.scoped(host, { logLevel? })` (`./node`) | static function | `Effect<StdoutDiversion, never, Scope>`. Diverts into a `StdoutBuffer` for the scope; on close, on every exit path, restores and then logs the caught text once at `logLevel` (default `Info`), annotated `stream: "stdout"`, trailing line breaks removed; nothing caught logs nothing. The `stream` key and the caller-chosen level are the two documented exceptions to the kit's telemetry rules: a `span-index-allow` exemption and an `ALLOWED` entry in the root log-level test. |
| `StdoutDivert.buffer()`, `StdoutBuffer` (`./node`) | static function, class | A sink keeping the bytes a real stream would write: a string chunk encoded with its encoding, a `Uint8Array` copied; `text()`, `drain()`, `byteLength`. An unknown encoding or a non-text, non-bytes chunk throws `TypeError`, as a stream does. Callbacks are called on a microtask with `null`. |
| `StdoutSink`, `StdoutDivertHost`, `StdoutDivertOptions`, `StdoutDivertScopedOptions`, `StdoutDiversion` (`./node`) | interfaces | A Node-shaped `write`; `{ stdout }` (Node's `process` satisfies it); `{ to }`; `{ logLevel? }`; the installed diversion. |

### `Exclusive`: the ordering contract

`Exclusive` exists for work that mutates process-global state (the working
directory, the environment, a patched stream) inside a server that takes
concurrent requests, such as an MCP tool that runs a test runner in-process.
Its contract holds on every exit path:

1. Waiting for the permit is interruptible: a request cancelled while
   queued leaves the queue and never runs.
2. Once the permit is held, the caller's interruption is masked until the
   body ends. A transport that maps a client cancel to an interrupt (an MCP
   server does) only drops the response; the next request still waits for
   the real work to finish.
3. The required timeout interrupts the body, and only the body.
4. The body runs in its own `Scope`: its finalizers (a `ProcessScope`
   restore, a temp-directory removal) run, then the permit is released, then
   the caller sees the result, an `ExclusiveTimeout`, or its own deferred
   interruption.

`run` is built on core's `Effect.timeoutOrElse` over
`Effect.interruptible(Effect.scoped(body))`, inside
`Effect.uninterruptible` under `Semaphore.withPermit`. It relies on core's
race returning only after the loser has been interrupted and has exited: a
timed-out body's finalizers have run, and a body that won has stopped the
timer, before the permit is released. A hand-rolled timer forked with
`Effect.forkChild` would be scoped to the *caller's* fiber, not the helper's,
so the helper would have to interrupt it explicitly before returning;
building on `timeoutOrElse` removes that obligation.

A body that ignores interruption (a bare `Effect.promise`, an
uninterruptible region) delays both the timeout and the release until it
settles. That is deliberate: releasing the permit while process state is
still changing is the bug the lane exists to prevent. Run promise work
through `Exclusive.promise`, and give a promise that never observes its
signal `abandon: true`, which still closes the body's scope and runs its
finalizers before the release but no longer proves the promise stopped.

**Not reentrant.** A `run` on the same lane from inside a body waits for the
permit its own caller holds; it gets it only when the outer timeout
interrupts the body, so the outer `run` fails with `ExclusiveTimeout`. Call
the inner work directly.

### Why there is no temp-directory helper

A scoped temporary directory is IO, and this package does none. Use core's
`FileSystem.makeTempDirectory` in an `Effect.acquireRelease` whose release
ignores a failed removal (`remove(..., { recursive: true }).pipe(Effect.ignore)`).
Core's `makeTempDirectoryScoped` is not the answer: its release is
`orDie`, so a body that already removed the directory turns a success into
a defect. `ProcessScope`'s TSDoc carries the same recipe.

### Why the guard lives here, on its own subpath

The crash guard was born as `McpGuard.run` in `@effected/mcp-kit/guard`, but
its guard half (listeners, policy, startup failure, `injectCrash`, the
formatter) has nothing to do with MCP, and okfit's LSP front end
(`vscode-languageserver` over stdio) hand-rolled a copy because
`McpGuard.run` also launches through `McpStdio`. The guard therefore
belongs where every front end can reach it without a front-end dependency:
here. It is a subpath, `./guard`, with **no runtime import at all**, so a
`main.ts` imports it statically and its listeners exist before `effect` or
the server graph evaluates — the main entry imports `effect`, so it could
not serve that role. The connected signal is a plain `markConnected()`
callback rather than an Effect or a `start()` return value: an LSP calls it
from its own listening path, and `McpGuard` passes it to
`McpStdio.launch`'s `onReady`, which fires after `load` resolved — a
`start()`-shaped contract could not express that later moment. `kit`
stays pure: the host is structural and `setTimeout` is the only global
touched.

### Why the stdout diverter lives here, on `./node`

A process whose stdout is a protocol channel (a hook's one JSON answer, an
MCP or LSP server's frames) must keep every other write off it, for the
life of the process: a `console.log` in a module's top-level code, a timer
that fires after the handler returned, a dependency that prints (#1509).
`StdioCapture` in `@effected/mcp-kit/node` diverts only inside one async
context and brings mcp-kit with it, which a small bundled hook does not
want. `StdoutDivert` is the standalone, process-wide shape. It is on
`./node` because it imports `node:buffer` to keep a string chunk's bytes
under its encoding; the root and `./guard` never reach it (pinned in
`entrypoints.test.ts`), and it still reads no `process`: the host is
passed in, as `ProcessScope` and `ProcessGuard` take theirs.

Its contract:

- **One patch per stream, a stack of sinks.** The patch and the stack live
  behind a `globalThis` `Symbol.for("@effected/kit/StdoutDivert")` registry
  keyed by the stream, so two hosts over one stream or two installed copies
  of this package never stack patches. Installing twice pushes a second
  sink; the newest catches; restoring any diversion, in any order, removes
  only its own sink. Every diversion's `original` is the `write` from
  before the first install.
- **A sink that writes to stdout never loops and never leaks.** A write
  made while a sink is serving goes to the sink below it; with none below
  it is dropped, its callback still called.
- **The last restore never clobbers a later wrapper.** It puts the
  original back only while `write` is still the patch; otherwise the patch
  stays and passes every write through.
- **A diverted write always returns `true`.** Returning the sink's
  `false` sent a caller following the stream contract to wait for a
  `drain` on stdout, which is not the backed-up stream and never emits
  one: `pipeline(…, process.stdout)` stalled behind a busy stderr (PR
  #1536 review). A stream sink buffers what it cannot write yet; its
  backpressure is not propagated. `original.write` and a write with no
  sink installed keep the real stream's return value.
- **Callbacks are called with `null`.** Node's `Console` passes an error
  handler as the write callback and reads any first argument other than
  `null`, `undefined` included, as a write error; on a stream double with
  no `_writableState` that throws an unhandled error. The test caught it.
- **`scoped` restores, then logs.** Its one log line goes wherever the
  program's logger writes; core's default logger writes through
  `console.log`, so inside a process-wide `install` that line is diverted
  too, and without one the program sets `References.LogToStderr`.
- **Not serialized.** Two concurrent `scoped` scopes share one stack and
  the newest catches both; run such work under one `Exclusive` lane. The
  lane is not built in: `install` and `restore` are synchronous, so there
  is nothing to interleave inside them, and a lane would force a timeout
  on a process-lifetime diversion.
- **What it cannot divert:** a child process inheriting file descriptor 1,
  `fs.writeSync(1, …)`, native code.

## Not exported, and why

- **Version constants** (an `ENGINE_VERSION` and the like). The bundler
  substitutes `__PACKAGE_VERSION__` in the *consuming* package at build
  time, so a helper shipped from this kit package would report this kit's
  own version, not the consumer's — the one value this primitive must
  never produce. The rule that an engine stamps its own version is taught
  as doctrine, with the build-time constant as a skill recipe, not
  packaged.
- **The platform layer.** Building a platform layer is a decision that
  belongs to the front end's `main`, not to a pure package with no IO at
  all.
- **`Now`.** An injectable clock has exactly one adopter today and stays a
  recipe rather than becoming kit surface it would have to carry forever.
- **`ProcessGuard`'s own formatter stays its own.** `./guard` imports
  nothing, so its fallback report text (`stack ?? message`, else
  `String(value)` inside a guard) cannot use `ErrorText`, which imports
  `effect`. A launcher that wants the shared words passes
  `guard.useFormat(ErrorText.of)` once its graph has loaded.

## Tier and dependency rules

[Pure tier](../glossary/library-tier.md): `effect` is the only peer, and there are two regular dependencies:
[`@effected/source`](source.md), the terminal character classes
`UntrustedText` shares with `github-commands` and `git`, from a package that
depends on nothing, and [`@effected/telemetry`](telemetry.md), the
`causeMessage` read behind `ErrorText`, from a package on `effect` alone. No `process`, no `node:` import, no
platform package. `ProcessScope`, `ProcessGuard` and `StdoutDivert` take the
process state they touch as structural hosts or plain records, so the
purity holds by construction. The one licensed exception is
`StdoutDivert.ts`'s `node:buffer` import, behind `./node`;
`purity.test.ts` waives exactly that import in exactly that file, `@effected/source` in `UntrustedText.ts` alone and `@effected/telemetry` in
`ErrorText.ts` alone; `./guard` still loads no
package at all.

Two kit packages depend on `@effected/kit`: `@effected/mcp-kit`
(see [`mcp-kit.md`](mcp-kit.md)) as a peer, and `@effected/cli-kit`
(see [`cli-kit.md`](cli-kit.md)) as a regular dependency, for `CliRuntime.main`'s
`distribution` option ([decision](../decisions/cli-engine-edge.md)). No
other package may add an edge to it without a new Decision.

## Consumers

[`consumers/okfit`](../consumers/okfit.md) is the register entry that first
named this gap: its own `engine` package is exactly the shape a kit
`Distribution` primitive sits under, and its `Remediation`/`ToolFailure`
copies are one of the near-identical duplicates this package (together with
the phase-2 `@effected/mcp-kit`) exists to collapse.
[`consumers/vitest-agent`](../consumers/vitest-agent.md) is the second: its
`process.exit` handlers and `spawnSync` e2e are `@effected/cli-kit` concerns
(see [D3](../decisions/cli-logger-defaults-all-to-stderr.md) and
[D9](../decisions/cli-testing-uses-core-child-process.md)), but its two
independent ports of `registerToolkit` are the `Remediation`-shaped
duplication this package's `CurrentDistribution` and `Remediation` exports
target directly.

## Testing

- Schema round-trips for `Distribution` and `Remediation`.
- `CurrentDistribution`'s default read with nothing provided, and an
  override.
- `distributionSuffix`'s full truth table (`None`, `Some` with and without
  a version worth naming).
- `LaunchContext.projectDir`: an empty-string env value, a
  `${CLAUDE_PROJECT_DIR}` literal, argv precedence over env, falling
  through to `cwd`.
- A property test asserting `projectDir` never returns an empty string
  when `cwd` is not empty.
- `Exclusive`: serialization, queued cancellation, the masked caller, the
  timeout interrupting only the body with finalizers (asynchronous ones
  included) before release, no live child left in the caller's fiber,
  `promise`'s wait-then-settle against an `Effect.promise` control,
  `abandon`, and non-reentrancy surfacing as `ExclusiveTimeout`.
- `ProcessScope`: restore on success, failure and interruption, a
  directory that cannot be entered, a deleted previous directory, a
  throwing restore, and `env` deleting again the keys that were absent.
- `ProcessGuard.beforeExit.clock.test.ts` drives the 2 second bound with
  `TestClock`, through a `setTimer` that sleeps on the test's clock: a hook
  that resolves or rejects after the bound exits once and reports only the
  timeout, and a `useBeforeExit` made while a hook is running neither
  restarts the flush nor runs, with or without a second crash. Both were
  watched failing against a guard with the `settled` check and the
  `flushing` latch removed.
- `ProcessGuard` against a host double: listeners before `load`, both
  policies across `markConnected` (including from a non-Effect callback
  after `load` resolved), `startup failed`, formatter fallback, and every
  `injectCrash` phase and kind; the `"connected"` report is asserted absent
  on the `markConnected` tick. `entrypoints.test.ts` pins `./guard`'s
  source and built graphs to zero packages.
- `ErrorText`: every `describe` branch (primitives, a `message`, a tagged
  error's tag, a `Cause`'s reasons, an `Exit` either way, what `catchDefect`/`catchCause`/`Effect.exit` hand a
  caller, JSON, a cycle, a bigint field, a throwing getter, a prototype-less value),
  `causeMessage` through `@effected/telemetry`'s own suite, and `of` held to exactly `causeMessage ?? describe` across hostile
  values. `@effected/cli-kit`'s `Fmt.test.ts` pins its delegation by identity.

- `StdoutDivert`: against a stream double, diversion and `original`,
  restore identity and idempotence, a real `Console` over the stream (its
  per-call `write` lookup, and its error handler with a `StdoutBuffer`
  sink), a late timer, the sink's exact arguments and callback, refusing
  `to === stdout`, stacking and out-of-order restore, two hosts over one
  stream, a re-entrant sink, a foreign wrapper surviving the last restore;
  `StdoutBuffer`'s encodings, copies, split characters, callbacks and
  refusals; `scoped` logging after restore, on failure and interruption,
  and through an outer `install`. `StdoutDivert.process.test.ts` spawns a
  hook-shaped child under tsx: only the answer reaches stdout, with a
  `--no-divert` control that shows the strays do.

- `DurationWords`: the behaviour suite moved from `@effected/cli-kit`
  (`DurationWords.test.ts`: units and plurals, balancing, `parts`,
  `smallest`, truncation never rounding up, sub-millisecond, zero,
  infinity, negative and unreadable input, every `Duration.Input` form, and
  both `RangeError`s). `@effected/cli-kit`'s `Fmt.durationWords.test.ts`
  pins its delegation by identity.

- `UntrustedText.block`: each class by code point number, the per-line bidi
  mark rule, layout kept, idempotence and well-formedness as properties, and
  its growth on every hostile shape plus runs of bidi marks.
- The treatments (`invisible`), `revealed` and `marker`: unit cases per class,
  the isolate cases (removed, marked, kept), and properties each with a
  control that fails: idempotence per treatment (control: a wrong pass order),
  no removed-class code point outside its carve-out (control: a cleaner with
  no carve-out rules, and keep), `revealed` joining to `block`, `line` output
  unchanged by `block` (control: `verbatim`), a cut never inside a marker.
  The controls run over a fixed corpus of 24,389 three-character strings.
- The lone carriage return, `escapes` and `spaces`: unit cases, and over all
  twelve combinations of the three options: idempotence, no control left but
  tab, line feed and CR LF, every control present as its marker under
  `escapes: "reveal"`, no look-alike left under `spaces: "reveal"` and all of
  them left without it, `revealed` joining to `block`, and a marker unchanged
  by every combination. Growth is checked on every shape for each form.
- `UntrustedText`: every character class of both forms by code point number
  (no invisible literal in the file), the cap at every cut around a
  surrogate pair and inside a grapheme, the dangling joiner, idempotence,
  and a grid over every code point pinning the predicates to `line` and
  `verbatim` (`UntrustedText.test.ts`). `UntrustedText.property.test.ts`
  generates strings from a hostile alphabet: idempotence at any limit, one
  well-formed line within the limit, no bidi control or TAG character in
  the output's JSON, and `verbatim` removing exactly the unsafe code points.
  `whitespace: "preserve"` has its own block in each file: a padded row
  kept whole, hostile content inside one, the count of spaces, the cut
  keeping its spaces, and that it differs from the default in white space
  alone.
  `UntrustedText.hostile.test.ts` bounds growth on long runs of joiners,
  selectors, white space, invisible characters, combining marks and lone
  surrogates; its white-space check was watched failing at 16x against a
  trim anchored at the end.
- `UntrustedText.hazards`, `marked` and `cutAt`: one entry per class, the
  contextual joiner and selector rules, a grid over every code point against
  `line` and `verbatim`, and every cut inside a marker
  (`UntrustedText.hazards.test.ts`). `UntrustedText.hazards.property.test.ts`
  pins the agreement over generated strings and a fixed corpus of
  three-piece strings: replacing exactly the reported spans and folding
  white space is `line`, and removing the ones flagged `verbatim` is
  `verbatim` (control: a locator that judges a joiner before the invisible
  characters are removed). Growth is bounded in the hostile file.
- `UntrustedText`'s classes against the two tables of
  `@effected/github-commands`' `CommandNeutralizer` (what the runner ignores,
  what `quote` escapes): the root `__test__/invisible-character-tables.test.ts`
  scans every code point through both packages' public functions and pins each
  difference as a named class, so a character added to one table alone fails
  with its number and the table it is missing from (#1658).

## See also

- [D1: `@effected/kit` exists and holds `Distribution`, `Remediation` and `LaunchContext`](../decisions/engine-holds-cross-front-end-primitives.md)
- [`@effected/cli-kit` depends on `@effected/kit` for `distribution`](../decisions/cli-engine-edge.md)
- [`@effected/cli-kit`](cli-kit.md)
- [`@effected/mcp-kit`](mcp-kit.md)
