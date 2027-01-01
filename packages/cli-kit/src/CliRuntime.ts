import type * as Audience from "@effected/env/Audience";
import type * as TerminalEnv from "@effected/env/TerminalEnv";
import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
import type { Distribution, TelemetryRedactor } from "@effected/kit";
import { TelemetryRedaction, withDistribution, withDistributionVersion } from "@effected/kit";
import * as ErrorType from "@effected/telemetry/ErrorType";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Cause from "effect/Cause";
import type { Command, Flag, GlobalFlag } from "effect/cli";
import { CliError, CliOutput } from "effect/cli";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as MutableRef from "effect/MutableRef";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";
import * as Runtime from "effect/Runtime";
import * as Scope from "effect/Scope";
import type * as Stdio from "effect/Stdio";
import type * as Terminal from "effect/Terminal";
import * as Tracer from "effect/Tracer";
import { Cancelled } from "./Cancelled.js";
import { CliColor } from "./CliColor.js";
import type { CliEnvOptions, CliEnvServices } from "./CliEnv.js";
import { CliEnv } from "./CliEnv.js";
import { CliExit } from "./CliExit.js";
import type { CliLogFileOptions, CliLogOptions } from "./CliLog.js";
import { CliLog, envBuildLogLayer, platformLogLayer } from "./CliLog.js";
import { CliLogger, makeCliLogger } from "./CliLogger.js";
import { sanitize } from "./Fmt.js";
import { ExitRequested } from "./internal/ExitRequested.js";
import type { FailureTarget } from "./internal/failureTarget.js";
import {
	FailureTargetCell,
	currentTarget,
	fallbackTarget,
	guardConsumerLines,
	linesOf,
	plainFailureLines,
	readSpans,
	refreshFailureTarget,
} from "./internal/failureTarget.js";
import { routeHelpOnUsageError, usageErrorsToStderr } from "./internal/HelpRouting.js";
import { failureText, tagOf } from "./internal/inspect.js";
import { isExitCode } from "./internal/isExitCode.js";
import { TrustedLine } from "./internal/logSafety.js";
import { readTraceLevel } from "./internal/traceLevel.js";
import { withUsageErrorRender } from "./internal/usageErrorRender.js";
import { NotInteractive } from "./NotInteractive.js";

const isShowHelp = (u: unknown): u is CliError.ShowHelp => CliError.isCliError(u) && u._tag === "ShowHelp";

/** A bare `--help` or group invocation: core fails with a `ShowHelp` that carries no errors, and the run exits 0. */
const isHelpOnly = (cause: Cause.Cause<unknown>): boolean => {
	const error = Cause.squash(cause);
	return isShowHelp(error) && error.errors.length === 0;
};

/** The `telemetry` option's two forms: a layer, or an effect that answers one or `undefined` for none. */
type TelemetryOption<R> =
	Layer.Layer<never, unknown, R> | Effect.Effect<Layer.Layer<never, unknown, R> | undefined, unknown, R>;

const isTelemetryLayer = <R>(telemetry: TelemetryOption<R>): telemetry is Layer.Layer<never, unknown, R> =>
	Layer.isLayer(telemetry);

/** The `telemetry` option as a layer: the effect form runs only when the layer is built. */
const telemetryLayer = <R>(telemetry: TelemetryOption<R>): Layer.Layer<never, unknown, R> =>
	isTelemetryLayer(telemetry) ? telemetry : Layer.unwrap(Effect.map(telemetry, (layer) => layer ?? Layer.empty));

/**
 * The program run under the CLI's root span, which a failure ends failed with `error.type` set. The span is the parent
 * of every span the program opens. It is provided as the parent alone, with no stack frame, so the failure report's
 * span trail names the program's spans and never this one. A bare `--help` exits 0, so it ends the span as a success
 * and fails only after it.
 */
const withRunSpan = <A, E, R>(program: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
	Effect.flatten(
		// span-seal-allow: `SpanSeal.seal` ends the body below, before the run span is provided as the parent.
		Effect.useSpan("effected.cli_kit.CliRuntime.main", (span) =>
			Effect.exit(program).pipe(
				Effect.flatMap((exit): Effect.Effect<Exit.Exit<A, E>, E> => {
					if (Exit.isSuccess(exit) || isHelpOnly(exit.cause)) return Effect.succeed(exit);
					const type = ErrorType.fromCause(exit.cause);
					const failed = Effect.failCause(exit.cause);
					return type === undefined ? failed : Effect.andThen(Effect.annotateCurrentSpan("error.type", type), failed);
				}),
				SpanSeal.seal,
				Effect.provideService(Tracer.ParentSpan, span),
			),
		),
	);

/** A `UserError` `Command.runWith` already printed: it sets the mark to `false` after rendering. */
const isRenderedUserError = (u: unknown): u is CliError.UserError =>
	CliError.isCliError(u) && u._tag === "UserError" && Runtime.getErrorReported(u) === false;

/**
 * A handler failure carrying a `CliError.userMessage` that `Command.runWith` already printed: it renders any such
 * failure and sets the mark to `false`, keeping the error's own tag.
 */
const isRenderedUserMessage = (u: unknown): u is object =>
	typeof u === "object" &&
	u !== null &&
	CliError.getUserMessage(u) !== undefined &&
	Runtime.getErrorReported(u) === false;

/**
 * What `render` is told about a failure beyond the squashed error.
 *
 * @public
 */
export interface FailureDetails {
	/** The whole cause the program failed with, before squashing. */
	readonly cause: Cause.Cause<unknown>;
	/**
	 * `true` when the cause carries no typed failure, so `error` is a defect:
	 * a `die`, a thrown exception, a bug. `false` when `error` is a typed
	 * failure from the error channel.
	 */
	readonly isDefect: boolean;
	/**
	 * `true` when the squashed `error` is the kit's {@link Cancelled}: the person quit a prompt or screen (Esc, Ctrl-C).
	 * It is not a bug and there is nothing to report, whichever channel it arrived through.
	 *
	 * @remarks
	 * A cancel from `CliPrompt.fallback` is a defect (`isDefect` is `true`) and one from `CliUi.run` is a typed failure
	 * (`isDefect` is `false`), so a `render` that gives a defect the "please report this" treatment must test this flag
	 * first, or Esc prints an issue-report request. `isDefect` keeps its plain meaning, the absence of a typed failure,
	 * and the exit code is unchanged (`130` for the `interrupt` reason). `defaultLines` and `lines()` already draw it as
	 * its one fixed line.
	 */
	readonly isCancelled: boolean;
	/**
	 * `true` when the squashed `error` is the kit's {@link NotInteractive}: the program asked for a prompt or a screen in
	 * a run that cannot show one (a pipe, an agent, a CI). It is a usage problem, not a bug, whichever channel it
	 * arrived through; `isDefect` is as for {@link FailureDetails.isCancelled}.
	 */
	readonly isNotInteractive: boolean;
	/**
	 * The report the kit writes for this failure when there is no `render`: for this run, in this audience, with its
	 * colour, links and `displayPath`. A `render` that hands a failure back returns these lines unchanged, and the
	 * output is then exactly the default report. It equals `lines()`; to drop the leading status and keep the run's
	 * settings, use {@link FailureDetails.lines} with `status: false`.
	 */
	readonly defaultLines: ReadonlyArray<string>;
	/**
	 * The report the kit would write for this failure, rendered for this run: its audience, colour, links and
	 * `displayPath`.
	 *
	 * @remarks
	 * `lines()` is {@link FailureDetails.defaultLines}. With `status: false` the leading status glyph, or the `[FAIL]`
	 * tag in plain text, is left off, so a render that puts its own prefix in front (the program's name, say) reads
	 * cleanly and still gets the run's colour and paths. `CliRuntime.defaultRender` with `status: false` drops the
	 * status too, but it has no run to read and renders plain with absolute paths.
	 *
	 * ```ts
	 * const render = (_error: unknown, details: FailureDetails) =>
	 *   details.lines({ status: false }).map((line, i) => (i === 0 ? `prog: ${line}` : line))
	 * ```
	 *
	 * `spans` chooses the `in:` trail for these lines alone, as `CliFailureOptions.spans` does (`app`, `all` or
	 * `off`); without it the run's own setting (`env.spans`, `app` by default) applies.
	 *
	 * @param options - `status: false` leaves off the leading status; `spans` chooses the span trail
	 */
	readonly lines: (options?: {
		readonly status?: boolean | undefined;
		readonly spans?: "app" | "all" | "off" | undefined;
	}) => ReadonlyArray<string>;
	/**
	 * The exit code this failure exits with: the error's own `Runtime.errorExitCode` when it carries one, else its
	 * entry in `exitCodes` (a typed failure only), else `exitCode`, else `1`.
	 *
	 * @remarks
	 * The code is decided before `render` is called, so a render can print it. A hook that parses a fixed stderr shape
	 * builds it here, reading the tag off `error` itself:
	 *
	 * ```ts
	 * const render = (error: unknown, details: FailureDetails) => {
	 *   const tag = Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag) ? error._tag : "Defect";
	 *   return `${details.exitCode} ${tag}: ${Fmt.sanitize(Fmt.describe(error))}`;
	 * };
	 * ```
	 */
	readonly exitCode: number;
}

/**
 * How a failure is turned into output and an exit code.
 *
 * @public
 */
export interface ReportFailuresOptions {
	/**
	 * Render the failure. Defaults to the failure's document, `CliFailure.toDoc(cause)`, rendered for the
	 * audience: a failure status line, a tree for a schema failure, a defect's message with its cleaned stack, and
	 * the one fixed line each for `Cancelled` and `NotInteractive`. Under `CliRuntime.main` with `env` it is painted for
	 * a person and plain for an agent or a CI; elsewhere it is plain. It is still written through the logger.
	 *
	 * @remarks
	 * Return several lines to print several: a config error's own message
	 * followed by the rendered issue lines, say.
	 *
	 * `error` is the squashed cause: the first typed failure when there is
	 * one, otherwise the first defect. `details` says which it is, so a typed
	 * failure can render as one line and a defect as a full report, without
	 * guessing from the error's shape. A renderer that takes only `error`
	 * still fits.
	 *
	 * What it returns is text the kit did not build, so the report applies the output policy to it: under GitHub
	 * Actions a line the runner would read as a workflow command is neutralized (with no environment services at all,
	 * always), and for an agent or a CI audience escape sequences are removed (GitHub Actions detects as `ci`). For a person the escapes you return are kept,
	 * since the kit cannot tell your own colour from an injected sequence: a `render` must sanitise the data it
	 * interpolates (an error message, a file name) itself.
	 */
	readonly render?: ((error: unknown, details: FailureDetails) => string | ReadonlyArray<string>) | undefined;
	/**
	 * The exit code to use when the error does not carry one.
	 *
	 * @remarks
	 * An error carrying `Runtime.errorExitCode` keeps its own; this is only the
	 * fallback, and it defaults to `1`. Pass an integer in `0..255`, the range a
	 * POSIX exit status can carry — `256` wraps to `0` and passes a failed run.
	 */
	readonly exitCode?: number | undefined;
	/**
	 * Exit codes by tag: a typed failure whose `_tag` is a key here exits with that code.
	 *
	 * @remarks
	 * Checked after the error's own `Runtime.errorExitCode` (an error that chose its code keeps it) and before
	 * `exitCode`, which stays the fallback for every other failure, defects included. Only a typed failure is looked
	 * up: a defect that happens to carry a `_tag` exits with `exitCode`. A usage error (`usageExitCode`), a cancel
	 * (`130`) and a non-interactive prompt (`64`) carry their own codes and are not looked up either.
	 *
	 * Each code must be an integer in `1..255`: `0` would pass a failed run, and `256` wraps to `0`. Anything else
	 * throws a `RangeError` when the options are passed, since it is a wiring mistake, not a runtime condition.
	 *
	 * ```ts
	 * CliRuntime.main(program, { platform, exitCodes: { DataStoreError: 3, SidecarTimeoutError: 2 }, exitCode: 5 })
	 * ```
	 */
	readonly exitCodes?: Readonly<Record<string, number>> | undefined;
	/**
	 * The exit code for a usage error: a `ShowHelp` carrying parse errors, or a
	 * `CliError.UserError` `Command.runWith` already printed.
	 *
	 * @remarks
	 * Defaults to `64` (BSD `EX_USAGE`); pass an integer in `0..255`. A
	 * `ShowHelp` with no errors — a bare root invocation, or `--help` — always
	 * exits `0`. A `UserError` that carries its own `Runtime.errorExitCode` —
	 * one marked with `CliRuntime.reported(error, 3)` — keeps that code instead.
	 *
	 * Keep `Command.runWith`'s default `renderErrors`: with `renderErrors: false`
	 * runWith prints no parse errors and `reportFailures` never renders a
	 * `ShowHelp`, so a parse error would exit with this code having printed
	 * nothing on stderr.
	 */
	readonly usageExitCode?: number | undefined;
}

/**
 * What `renderUsageError`'s `render` is told about a usage error: the errors, the command path, and the readers for
 * a global setting (`setting`) and a local flag (`flag`).
 *
 * @public
 */
export interface UsageErrorDetails {
	/** The parse errors, from the `CliError.ShowHelp` `Command.runWith` failed with. Never empty. */
	readonly errors: ReadonlyArray<CliError.NonShowHelpErrors>;
	/** The command path the errors were reported for, root name first, from the same `ShowHelp`. */
	readonly commandPath: ReadonlyArray<string>;
	/**
	 * A global setting's value for this invocation, as core would have provided it to the handler.
	 *
	 * @remarks
	 * `Option.none()` when the setting is not active on `commandPath` (out of scope for that subcommand, or not
	 * declared on the tree at all), when its own value fails to parse, or when a local or inherited flag on the path
	 * shares one of its names (the real parse gives that token to the local flag). Otherwise `Option.some` of the value
	 * given in argv, or of its default (or `Config` fallback) when it is absent, exactly as core parses it.
	 *
	 * The value is read by core's own parser, never by a kit lexer: the first call for a setting re-runs
	 * `Command.runWith` once, synchronously, over the same argv (`Stdio.args`) on a bare probe root that declares only
	 * that setting's flag, as an action flag that records its value. The probe has no handler, prints nothing (silent
	 * `CliOutput.Presenter`, no built-ins, `renderErrors: false`) and runs nothing of the program's; it runs only on the
	 * usage-error path, and only for the settings `render` asks for. A setting whose parse is asynchronous (one that
	 * reads the file system, say) answers `Option.none()`.
	 *
	 * @param setting - the `GlobalFlag.Setting` the program declared with `Command.withGlobalFlags`
	 */
	readonly setting: <Id extends string, A>(setting: GlobalFlag.Setting<Id, A>) => Option.Option<A>;
	/**
	 * A local flag's value for this invocation, as core would have parsed it for the command on `commandPath`.
	 *
	 * @remarks
	 * For a flag that is not a global setting: one a subcommand declares with `Command.withFlags` (or inherits from a
	 * parent), such as a `--format` whose choices differ from the shared setting's. Pass the flag the failing command
	 * declared; check `commandPath` first when several commands declare flags under one name, since the flag is matched
	 * on the path by name.
	 *
	 * `Option.none()` when no `Local` or `Inherited` flag on `commandPath` has the flag's name, or when its own value
	 * fails to parse. Otherwise `Option.some` of the value given in argv, or of its default (or `Config` fallback) when it
	 * is absent. Read by the same probe as `setting`: core's own parser over the same argv, synchronously, on the
	 * usage-error path only, and only for the flags `render` asks for; an asynchronous parse answers `Option.none()`.
	 *
	 * ```ts
	 * render: ({ commandPath, errors, flag, setting }) => {
	 *   const format = commandPath.at(-1) === "graph" ? flag(graphFormat) : setting(Format);
	 *   return Option.contains(format, "json") ? JSON.stringify({ ok: false, usage: errors.map(String) }) : undefined;
	 * }
	 * ```
	 *
	 * @param flag - the flag the command on `commandPath` declared
	 */
	readonly flag: <A>(flag: Flag.Flag<A>) => Option.Option<A>;
}

/**
 * The `renderUsageError` option of `CliRuntime.main`: the command tree, and the render for a usage error.
 *
 * @public
 */
export interface RenderUsageErrorOptions {
	/**
	 * The root command the program runs, the one passed to `Command.run`, `Command.runWith` or `CliAudience.run`.
	 * `setting` reads the scope of each global setting from it.
	 */
	readonly command: Command.Command.Any;
	/**
	 * The document stdout carries for this usage error, or `undefined` to keep the behaviour `main` has without the
	 * option.
	 *
	 * @remarks
	 * Called only for a usage error: a `CliError.ShowHelp` whose `errors` is non-empty, never for `--help`, a bare group
	 * invocation or `--version`. A string is one line and an array one line per element, written with `Console.log`;
	 * for an agent or a CI audience escapes are stripped and under GitHub Actions workflow commands neutralized, as for
	 * `render`.
	 *
	 * @param details - the errors, the command path, and the setting and flag lookups
	 */
	readonly render: (details: UsageErrorDetails) => string | ReadonlyArray<string> | undefined;
}

/**
 * Options for `CliRuntime.main`.
 *
 * @public
 */
export interface CliMainOptions<RP, EP> extends ReportFailuresOptions {
	/**
	 * The platform layer, usually `NodeServices.layer` or an app platform built
	 * on it. Passed in so this package never imports a platform.
	 */
	readonly platform: Layer.Layer<RP, EP>;
	/**
	 * The logger, provided outermost. Defaults to `CliLogger.layer()`, or to `CliLog.layer(env.log)` when
	 * `env.log` is given. An explicit `logger` wins over both.
	 */
	readonly logger?: Layer.Layer<never> | undefined;
	/**
	 * The application's telemetry layer: a tracer, and any exporter behind it. Built over the platform. Nothing by
	 * default, so no span leaves the process. Or an effect that answers the layer, or `undefined` for none: it runs only
	 * when the layer is built, so a dynamic `import()` inside it loads the exporter only for a run that asked for one.
	 *
	 * @remarks
	 * This is the one place a program on `main` installs its tracer: an `Otlp` layer from `effect/observability`, say,
	 * or an `@effect/opentelemetry` SDK layer. The kit's libraries emit their spans through core's ambient tracer and
	 * pick no exporter, so they report wherever this layer sends them.
	 *
	 * The layer is built once per run, before the program and the environment services, over `platform`: what it needs
	 * (an exporter's `HttpClient`, say) the platform must provide, and the types say so when it does not. That build
	 * shares the platform's one build with the program and the logger: `platform` is not built a second time. It is
	 * released when the program has finished and its failure, if any, has been reported, and before `main`'s effect
	 * completes, so the exporter's shutdown (its final flush) runs before the runtime tears the process down, and every
	 * span the program opened, a failing one included, has ended by then. The platform is released after it.
	 *
	 * It sits inside the logger: a telemetry layer that adds a logger must merge with the CLI's own
	 * (`Logger.layer(loggers, { mergeWithExisting: true })`), or it replaces it. The program and the failure report
	 * then log to both.
	 *
	 * A failure building it (an unreachable collector, or the platform failing beneath it) is reported as a program's
	 * failure is, through the same `render` and exit codes (`exitCodes` by tag included), and the program does not run.
	 * A failure while releasing it changes nothing about the run's output or its exit code: it is logged at `Debug` and
	 * dropped. The layer is released when the program is interrupted, too.
	 *
	 * The layer's tracer is handed no live value in the exit a span ends with, whichever library opened the span: a
	 * success is empty, and a failure holds each error's name, message, stack trace and `reason` tag in place of the
	 * error. Wrap the layer in `TelemetryRedaction.layer` from `@effected/kit` to redact that text too.
	 *
	 * Which spans it is told of as sampled is the program's `Tracer.MinimumTraceLevel`. A level this layer sets is left
	 * in force unless `env.trace` sets one, which wins.
	 *
	 * The effect form runs where the layer is built, over the platform, so it reads `Config` from the run's provider,
	 * and its failure is reported as a build failure is. It is how a CLI that must not load `effect/observability` on
	 * a run with no endpoint gates the import: the effect decides, and imports only then.
	 *
	 * ```ts
	 * const platform = Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer) // the exporter's HttpClient
	 * CliRuntime.main(program, { platform, telemetry: Otlp.layerJson({ baseUrl, resource }) })
	 *
	 * // Loaded only when an endpoint is set:
	 * const telemetry = Effect.gen(function* () {
	 *   const endpoint = yield* Config.option(Config.String("OTEL_EXPORTER_OTLP_ENDPOINT"))
	 *   if (Option.isNone(endpoint)) return undefined
	 *   const { Telemetry } = yield* Effect.promise(() => import("./telemetry.js"))
	 *   return Telemetry
	 * })
	 * CliRuntime.main(program, { platform, telemetry })
	 * ```
	 */
	readonly telemetry?:
		| Layer.Layer<never, unknown, NoInfer<RP>>
		| Effect.Effect<Layer.Layer<never, unknown, NoInfer<RP>> | undefined, unknown, NoInfer<RP>>
		| undefined;
	/**
	 * Provide the environment services, built by {@link CliEnv.layer}, inside failure reporting, where the platform
	 * sits, together with `CliColor.formatterLayer` so help text follows the same colour decision.
	 *
	 * @remarks
	 * The program may then require `CurrentRuntimeEnv`, `TerminalEnv`, `Audience` and `CliTheme` and read
	 * `CliInteractive`. Without it `CliInteractive` keeps its non-interactive default, so forgetting this wiring
	 * gives a CLI that never prompts. With `env.log`, `main` uses `CliLog.layer` as the logger set, and `env.log`
	 * may carry the `file` option when the platform provides `FileSystem` and `Path`. A failure building the env
	 * layer renders as one line and exits through `exitCode`.
	 *
	 * Not interactive, the `Terminal` the program sees is gated: its `readLine` fails as a quit, its input is
	 * already ended and its `display` writes nothing. A program that reads piped data must read `Stdio.stdin`, and
	 * one that writes output must use `Console` or `Stdio`, never `Terminal`.
	 *
	 * Stderr's colour follows its own terminal check, read from core's `Stdio`, so with stderr redirected and stdout
	 * a terminal the failure report goes into the file unpainted. `env.stderrIsTerminal` replaces that check for a
	 * host whose `Stdio` cannot say; a bin on the platform `Stdio` passes nothing.
	 */
	readonly env?: CliEnvOptions | undefined;
	/**
	 * Where the help document goes when it is printed with a usage error:
	 * `"stdout"` (the default, core's behaviour) or `"stderr"`, beside the
	 * errors.
	 *
	 * @remarks
	 * `"stderr"` keeps stdout clean for a caller that parses it, such as a
	 * hook piping JSON into `jq`: an unknown flag, a bad value or an unknown
	 * subcommand then writes nothing to stdout. An explicit `--help` and a
	 * bare invocation of a command group still print help on stdout: neither
	 * is an error.
	 *
	 * `main` routes through core's `CliOutput.Presenter`, so the help and
	 * errors are rendered by whichever `CliOutput` Formatter is in effect
	 * where `Command.runWith` runs, one provided inside `program` included,
	 * and written to whichever `Console` is in effect there. To change the
	 * Formatter `main` installs, pass `env.formatter` (for example
	 * `formatVersion`); a Formatter the platform provides is shadowed by
	 * `main`'s, so pass it through `env.formatter` as well.
	 *
	 * The installed Formatter paints by stdout's terminal check. When `env` is set and stderr's colour decision
	 * differs from stdout's, a usage error's help is rendered with `formatHelpDoc`, `formatError` and `formatErrors` rebuilt from
	 * core's default formatter under stderr's decision (and `env.helpFlags`), so those methods follow stderr
	 * unless given through `env.formatter`, which always wins. Every other method is left as installed.
	 *
	 * Two cases keep help on stdout even under `"stderr"`. A `CliOutput`
	 * Presenter provided inside `program` replaces the routing. And with
	 * `Command.runWith`'s `renderErrors: false` core presents the help as
	 * plain help, with no errors, so it is not a usage error's.
	 */
	readonly helpOnUsageError?: "stdout" | "stderr" | undefined;
	/**
	 * Print a machine-readable document on stdout for a usage error, such as a JSON envelope under `--format json`.
	 *
	 * @remarks
	 * When `render` returns a document, stdout carries exactly that document and nothing else: the help and errors
	 * `Command.runWith` presents for the invalid invocation are written to stderr instead, as under
	 * `helpOnUsageError: "stderr"`, and the exit code is still `usageExitCode`. When it returns `undefined`, the output
	 * is byte for byte what `main` writes without this option, `helpOnUsageError` included.
	 *
	 * To do that, `main` holds an invalid invocation's help until the usage error reaches it, and then presents it
	 * through the Presenter it was going to (or to stderr). Like `helpOnUsageError`, it routes through core's
	 * `CliOutput.Presenter`: a Presenter provided inside `program` replaces the hold, and with `Command.runWith`'s
	 * `renderErrors: false` core presents plain help on stdout, which then precedes the document.
	 *
	 * ```ts
	 * CliRuntime.main(CliAudience.run(root, { version }), {
	 *   platform,
	 *   renderUsageError: {
	 *     command: root,
	 *     render: ({ errors, setting }) =>
	 *       Option.contains(setting(Format), "json") ? JSON.stringify({ ok: false, usage: errors.map(String) }) : undefined,
	 *   },
	 * })
	 * ```
	 */
	readonly renderUsageError?: RenderUsageErrorOptions | undefined;
	/**
	 * The carrier package the bin was installed through, when a carrier launched it: `null` (or `undefined`) for a
	 * direct install.
	 *
	 * @remarks
	 * Given (even as `null`), `main` provides `@effected/kit`'s `CurrentDistribution` around the program, as
	 * `Option.some` of the carrier or `Option.none()`, so a program and the engine it calls read the same value. With a
	 * carrier, `--version` ends with its `via <name> <version>` suffix (`distributionSuffix`), appended to whatever
	 * `formatVersion` is in effect, the coloured default or `env.formatter`'s: do not also append it in
	 * `env.formatter`.
	 *
	 * Core's default `formatVersion` prints `<name> v<version>`. A program moving off a hand-rolled `--version` that
	 * printed another shape (no `v`, say) keeps it by passing that shape as `env.formatter`'s `formatVersion`; the
	 * suffix is appended to it either way.
	 *
	 * ```ts
	 * CliRuntime.main(CliAudience.run(root, { version }), { platform, env, distribution: options.distribution ?? null })
	 * ```
	 */
	readonly distribution?: Distribution | null | undefined;
}

/**
 * The program with `CurrentDistribution` set (engine's own `withDistribution`), and `--version` decorated with the
 * carrier's suffix (`withDistributionVersion`), wrapping whatever `formatVersion` is in effect rather than replacing a
 * coloured or custom one.
 */
const withCarrier = <A, E, R>(program: Effect.Effect<A, E, R>, distribution: Distribution | null) => {
	const provided = program.pipe(withDistribution(distribution));
	return distribution === null
		? provided
		: Effect.updateService(provided, CliOutput.Formatter, (formatter) => ({
				...formatter,
				formatVersion: withDistributionVersion(Option.some(distribution))(formatter.formatVersion),
			}));
};

/**
 * The effect with the telemetry layer built in a scope of its own around it, which closes when it finishes.
 *
 * @remarks
 * A build failure goes through `report`, as a program failure does; the effect itself was already reported. The
 * scope's close cannot change the exit: a release that fails (an exporter's shutdown dying) is logged at `Debug` and
 * dropped. The built context carries the memo map the platform was built in, so the platform `main` provides inside
 * reuses that build.
 */
const withTelemetry =
	(telemetry: Layer.Layer<never, unknown>, report: ReturnType<typeof CliRuntime.reportFailures>) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | Error, R> =>
		Effect.acquireUseRelease(
			Scope.make(),
			(scope) =>
				Layer.buildWithScope(telemetry, scope).pipe(
					report,
					Effect.flatMap((context) => Effect.provideContext(effect, context)),
				),
			(scope, exit) =>
				Scope.close(scope, exit).pipe(
					Effect.catchCause((cause) => Effect.logDebug("CliRuntime.main: releasing the telemetry layer failed", cause)),
				),
		);

/**
 * The failure report as `TelemetryRedaction`'s loggers export it: the plain report of the redacted cause, with no span
 * trail (a span's location names a file), joined into one message. Never throws.
 */
const exportedReport = (cause: Cause.Cause<unknown>, redact: TelemetryRedactor): string => {
	const redacted = TelemetryRedaction.cause(cause, redact);
	try {
		return plainFailureLines(redacted, true, "off").join("\n");
	} catch {
		return lastResort(Cause.squash(redacted)).join("\n");
	}
};

/** The last line of defence of a failure report: the error's text, sanitised and neutralized, whatever else broke. */
const lastResort = (error: unknown): ReadonlyArray<string> =>
	CommandNeutralizer.lines(sanitize(failureText(error, "[unprintable failure]")));

const toLines = (rendered: string | ReadonlyArray<string>): ReadonlyArray<string> =>
	typeof rendered === "string" ? [rendered] : rendered;

/**
 * The error's own exit code when it carries one, otherwise the fallback.
 *
 * @remarks
 * `Runtime.getErrorExitCode` cannot serve alone here: it answers `1` both for
 * an error marked `1` and for an unmarked one, so an `exitCode` option would
 * silently override a deliberate `1`. Testing for the marker keeps "the error
 * chose its code" distinct from "nothing chose".
 */
const chooseExitCode = (
	error: unknown,
	fallback: number | undefined,
	byTag?: Readonly<Record<string, number>> | undefined,
): number => {
	if (typeof error === "object" && error !== null && Runtime.errorExitCode in error) {
		return Runtime.getErrorExitCode(error);
	}
	if (byTag === undefined) return fallback ?? 1;
	const tag = tagOf(error);
	return tag !== undefined && Object.hasOwn(byTag, tag) ? (byTag[tag] as number) : (fallback ?? 1);
};

/** Every `exitCodes` entry an integer in `1..255`, or a `RangeError` naming the first that is not. */
const checkExitCodes = (exitCodes: Readonly<Record<string, number>> | undefined): void => {
	if (exitCodes === undefined) return;
	for (const [tag, code] of Object.entries(exitCodes)) {
		if (!isExitCode(code) || code === 0) {
			throw new RangeError(`CliRuntime: exitCodes.${tag} must be an integer 1..255, received ${String(code)}`);
		}
	}
};

/**
 * Report a CLI program's failures through the program's own logger.
 *
 * @remarks
 * ## What it prevents
 *
 * A platform `runMain` reports an unhandled failure using Effect's **default**
 * logger. That logger sits **outside** the layers the program was provided —
 * `makeRunMain` composes its reporting `tapCause` around the already-provided
 * effect — so a program that carefully installs {@link CliLogger} still prints
 * its failures in the structured format that logger exists to replace, and
 * prints them on **stdout**, the one stream errors must not use.
 *
 * Nothing about the call site suggests this. The program looks correct, the
 * logger is installed, every success path is right, and only a failure reveals
 * it.
 *
 * ## Why a combinator, and not a `runMain`
 *
 * The fix has to happen **inside** the effect, before any `runMain` sees it. So
 * this is a combinator you apply to your program, and you still call your own
 * platform's runner. Wrapping `runMain` itself would drag a platform choice into a library that
 * has no business making one, and would make this package unusable from Bun or
 * Deno for no gain.
 *
 * ## What it does with the failure
 *
 * Renders it through the ambient logger, then **re-fails with a marked error**
 * so the runtime still sees a failure — the exit code is the runtime's to set,
 * and swallowing the failure would make a broken run exit `0`.
 *
 * The marks are core's own, and they are what make this work without a platform
 * import:
 *
 * - `Runtime.errorExitCode` — `defaultTeardown` takes the squashed error's
 *   value as the process exit code. An error that already carries one **keeps
 *   it**: that was a deliberate choice by whatever raised it, and flattening
 *   every failure to a single code would discard it.
 * - `Runtime.errorReported` — set to `false`, which suppresses the runtime's own
 *   duplicate report. **The polarity is inverted relative to the name**: the
 *   marker means "should this be reported", so the intuitive
 *   `errorReported: true` — "I have reported it, stay quiet" — produces exactly
 *   the double report it was meant to prevent.
 *
 * An **interrupt is left alone**: it is not a failure to report, and the
 * default teardown already maps an interrupt-only cause to `130`.
 *
 * A `CliError.ShowHelp` is never rendered: `Command.runWith` already printed
 * the help text (and any parse errors) before re-failing with it, so
 * rendering it again would print nothing but a stray "Help requested" line.
 * A `ShowHelp` carrying errors is remapped to `usageExitCode` (default `64`,
 * BSD `EX_USAGE`); a bare `--help` or root invocation — `errors` empty —
 * keeps exit `0`. A `CliError.UserError` whose `Runtime.errorReported` mark
 * is `false` is likewise skipped: that is how `Command.runWith` leaves one it
 * already rendered through its `CliOutput` formatter. It exits with its own
 * `Runtime.errorExitCode` when it carries one, otherwise `usageExitCode`;
 * under runWith's `renderErrors: false` the mark stays set, and it renders
 * here like any other failure. A handler failure carrying a
 * `CliError.userMessage` is skipped the same way, since `Command.runWith`
 * renders it and sets the mark to `false`; it keeps the exit code a
 * handler failure gets (`exitCodes` by tag, then `exitCode`). Every other
 * error renders even when it already carries the reported mark — a gate
 * failure marked with `CliRuntime.reported` still prints its line. The
 * private `ExitRequested` sentinel `CliRuntime.main`
 * raises is likewise never rendered; it only carries the exit code a
 * successful program recorded through `CliExit`.
 *
 * @example
 * ```ts
 * import { CliRuntime } from "@effected/cli-kit"
 * import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
 * import { Effect } from "effect"
 *
 * NodeRuntime.runMain(program.pipe(CliRuntime.reportFailures(), Effect.provide(MainLive)))
 * ```
 *
 * @public
 */
export class CliRuntime {
	private constructor() {}

	/**
	 * What `reportFailures` and `main` render a failure as when no `render` option is given, for a consumer's own
	 * `render` to hand a failure back to.
	 *
	 * @remarks
	 * The plain lines of `CliFailure.toDoc(details.cause)`: a failure status line, a `Tree` for a schema failure, a
	 * defect's message with its cleaned `stack`, and the one fixed line each for `Cancelled` and `NotInteractive`.
	 * It has no terminal to ask, so it is the plain rendering for an agent, with absolute paths; the report `main` writes
	 * with no `render` option is the same document in the renderer the audience gets (painted for a person), and that
	 * report is `details.defaultLines`: return those to hand a failure back with the run's colour, links and path
	 * display. With `status: false` the leading status (the glyph, or `[FAIL]` in plain text) is left off, so a prefix
	 * such as the program's name reads cleanly; for that AND the run's settings, use `details.lines({ status: false })`.
	 * A custom `render` that only cares about its own errors delegates the rest:
	 *
	 * ```ts
	 * const render = (error: unknown, details: FailureDetails) =>
	 *   error instanceof MyError ? myLines(error) : CliRuntime.defaultRender(error, details)
	 * ```
	 *
	 * @param error - the squashed failure
	 * @param details - what `render` is told about the failure; accepted so a delegating `render` passes both
	 *   arguments through unchanged (only `cause` and `isDefect` are read)
	 * @param options - `status: false` leaves off the leading status glyph or `[FAIL]` tag
	 */
	static readonly defaultRender = (
		error: unknown,
		details: Pick<FailureDetails, "cause" | "isDefect">,
		options?: { readonly status?: boolean | undefined },
	): string | ReadonlyArray<string> =>
		// `details.cause` is what a report is told; a hand-built `details` with an empty cause renders the error itself.
		plainFailureLines(details.cause.reasons.length > 0 ? details.cause : Cause.fail(error), options?.status !== false);

	/**
	 * Catch a program's failure, render it through the ambient logger, and re-fail with the exit code and the
	 * no-double-report mark.
	 *
	 * @param options - how to render the failure and which exit codes to use
	 */
	static readonly reportFailures = (options: ReportFailuresOptions = {}) => {
		checkExitCodes(options.exitCodes);
		return <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, Error, R> =>
			effect.pipe(
				Effect.catchCause((cause: Cause.Cause<E>): Effect.Effect<A, Error> => {
					// An interrupt is not a failure anyone wants rendered, and the default
					// teardown already maps an interrupt-only cause to 130.
					if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause as Cause.Cause<never>);

					const error = Cause.squash(cause);

					// Already marked by CliRuntime.main; there is nothing to render.
					if (error instanceof ExitRequested) return Effect.fail(error);

					// Command.runWith printed help (stdout) and any parse errors (stderr)
					// BEFORE re-failing with ShowHelp. Rendering it again prints a stray
					// "Help requested" line.
					if (isShowHelp(error)) {
						const code = error.errors.length > 0 ? (options.usageExitCode ?? 64) : 0;
						return Effect.fail(CliRuntime.reported(error, code));
					}

					// Command.runWith rendered a UserError through the CliOutput formatter
					// and flipped its mark to false before re-failing. Rendering it again
					// prints the same complaint twice. A UserError is a usage error, so it
					// exits like a ShowHelp carrying errors, unless it carries a code of
					// its own (CliRuntime.reported(userError, 3)), which it keeps. With
					// runWith's `renderErrors: false` the mark stays true and it renders
					// below.
					if (isRenderedUserError(error)) {
						return Effect.fail(CliRuntime.reported(error, chooseExitCode(error, options.usageExitCode ?? 64)));
					}

					// The same for a handler failure carrying a `CliError.userMessage`: runWith printed the message and
					// flipped the mark. It is a handler failure, not a usage error, so it keeps its own exit code.
					if (isRenderedUserMessage(error)) {
						return Effect.fail(CliRuntime.reported(error, chooseExitCode(error, options.exitCode, options.exitCodes)));
					}

					const render = options.render;

					return Effect.gen(function* () {
						// The failure's document in the renderer the audience gets: the report itself without a `render`, and
						// `details.defaultLines` with one. If the document cannot be rendered for the audience, the plain path;
						// if that dies too, the message alone, still sanitised and neutralized: the last resort keeps the policy.
						// The target is built from the services in context when there is no cell: if that dies, the plain fallback.
						const target = yield* currentTarget.pipe(Effect.catchCause(() => Effect.succeed(fallbackTarget)));
						const reportLines = (status: boolean, spans?: "app" | "all" | "off"): ReadonlyArray<string> => {
							try {
								return linesOf(cause, target, status, spans ?? target.spans);
							} catch {
								try {
									return plainFailureLines(cause, status, spans ?? target.spans);
								} catch {
									return lastResort(error);
								}
							}
						};
						const defaultLines = reportLines(true);
						// Cause.squash prefers a Fail over a Die, so `error` is a defect exactly when there is no Fail.
						const isDefect = !Cause.hasFails(cause);
						const exitCode = chooseExitCode(error, options.exitCode, isDefect ? undefined : options.exitCodes);
						const details: FailureDetails = {
							cause,
							isDefect,
							exitCode,
							isCancelled: error instanceof Cancelled,
							isNotInteractive: error instanceof NotInteractive,
							defaultLines,
							lines: (options) =>
								options?.status === false || options?.spans !== undefined
									? reportLines(options?.status !== false, options?.spans)
									: defaultLines,
						};
						// Without a `render`, written through the logger, so `--log-level` and its routing apply.
						const lines =
							render === undefined
								? defaultLines
								: // A consumer's lines are text the kit did not build: neutralized under Actions, stripped for an agent.
									yield* guardConsumerLines(toLines(render(error, details)));
						// Under a `TelemetryRedaction` telemetry layer, the loggers it added get the kit's plain report rebuilt from
						// the redacted cause, as one line in place of the first, and nothing for the rest: the report names the
						// error's message, which the redactor exists to keep off the machine. A consumer `render` is not called
						// again: it expects the program's own error. Every other logger gets the full report.
						const redact = yield* TelemetryRedaction.current;
						const exported = Option.map(redact, (redactor) => exportedReport(cause, redactor));
						for (const [index, line] of lines.entries()) {
							// Rendered by the kit (or by the consumer's own `render`): not sanitised again by the logger.
							const logged = Effect.logError(line).pipe(Effect.provideService(TrustedLine, true));
							yield* Option.isNone(exported)
								? logged
								: logged.pipe(TelemetryRedaction.exportAs(index === 0 ? exported : Option.none()));
						}

						return yield* Effect.fail(CliRuntime.reported(error, exitCode));
					});
				}),
			);
	};

	/**
	 * Assemble a CLI program in the one order that reports every failure well.
	 *
	 * @remarks
	 * - `CliExit` is provided fresh, and a non-zero code after success becomes a
	 *   marked failure the teardown honours.
	 * - The platform layer is provided **inside** failure reporting, so a
	 *   layer-build failure (`HOME` unset, say) renders as one line with the
	 *   fallback code rather than escaping to the runtime's stack trace.
	 * - The logger is provided **outermost**, so it is present whichever branch
	 *   fails.
	 * - With the `env` option, `CliEnv.layer` and `CliColor.formatterLayer` are
	 *   provided beside the platform, inside failure reporting, so the program can
	 *   read the audience, terminal, theme and `CliInteractive`.
	 * - With the `telemetry` option, the tracer layer is built **outside** failure
	 *   reporting and **inside** the logger, and released before `main`'s effect
	 *   completes, so a failing program's spans end and its report is written
	 *   before the exporter's final flush.
	 * - The program runs under one span, `effected.cli_kit.CliRuntime.main`, the
	 *   parent of every span it opens. A failure ends it with `error.type` set to
	 *   the failure's `_tag`, else its class name, else `_OTHER` (a plain
	 *   object's included), never its message. A bare `--help` and a `CliExit.set` code end it as a success, and
	 *   an interrupt sets no `error.type`.
	 *   It is left out of the failure report's span trail, which names the
	 *   program's own spans.
	 *
	 * You still call your platform's runner.
	 *
	 * @example
	 * ```ts
	 * import { CliRuntime } from "@effected/cli-kit"
	 * import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
	 * import * as NodeServices from "@effect/platform-node/NodeServices"
	 * import { Command } from "effect/cli"
	 *
	 * NodeRuntime.runMain(
	 *   CliRuntime.main(Command.run(root, { version: "1.0.0" }), { platform: NodeServices.layer, exitCode: 3 }),
	 * )
	 * ```
	 *
	 * @param program - the CLI program, usually `Command.run(root, { version })`
	 * @param options - the platform layer, and optionally the logger, environment services, exit codes and rendering
	 */
	static main<A, E, R, RP, EP>(
		program: Effect.Effect<A, E, R>,
		options: CliMainOptions<RP, EP> & { readonly env?: undefined },
	): Effect.Effect<void, Error, Exclude<Exclude<R, CliExit>, RP>>;
	static main<A, E, R, RP, EP>(
		program: Effect.Effect<A, E, R>,
		options: CliMainOptions<RP, EP> & { readonly env: CliEnvOptions & { readonly log: CliLogFileOptions } },
	): Effect.Effect<
		void,
		Error,
		| Exclude<Exclude<R, CliExit | CliEnvServices>, RP>
		| Exclude<Stdio.Stdio | Terminal.Terminal | FileSystem.FileSystem | Path.Path, RP>
	>;
	static main<A, E, R, RP, EP>(
		program: Effect.Effect<A, E, R>,
		options: CliMainOptions<RP, EP> & {
			readonly env: CliEnvOptions & { readonly log?: CliLogOptions & { readonly file?: undefined } };
		},
	): Effect.Effect<
		void,
		Error,
		Exclude<Exclude<R, CliExit | CliEnvServices>, RP> | Exclude<Stdio.Stdio | Terminal.Terminal, RP>
	>;
	// A `CliEnvOptions`-typed env may carry `log.file` even when this call site cannot see it, so it keeps
	// `FileSystem | Path` required: dropping them here would let a file sink silently disappear at runtime.
	static main<A, E, R, RP, EP>(
		program: Effect.Effect<A, E, R>,
		options: CliMainOptions<RP, EP> & { readonly env: CliEnvOptions },
	): Effect.Effect<
		void,
		Error,
		| Exclude<Exclude<R, CliExit | CliEnvServices>, RP>
		| Exclude<Stdio.Stdio | Terminal.Terminal | FileSystem.FileSystem | Path.Path, RP>
	>;
	static main<A, E, R, RP, EP>(
		program: Effect.Effect<A, E, R>,
		options: CliMainOptions<RP, EP>,
	): Effect.Effect<void, Error, unknown> {
		// Bound once, so the logger and the program below share one build of it (layers memoize by reference).
		const env = options.env === undefined ? undefined : CliEnv.layer(options.env);
		const envLog = options.env?.log;
		// A configuration warning (an invalid `spansEnvVar` or `trace.envVar` value), delivered as `log.envVar`'s is:
		// through a plain `CliLogger` alone, whatever the diagnostics level, never into the `CliLog` sink.
		const warnPlain = (message: string) =>
			Effect.logWarning(message).pipe(
				Effect.provideService(
					Logger.CurrentLoggers,
					new Set<Logger.Logger<unknown, unknown>>([makeCliLogger(envLog?.logger)]),
				),
			);
		const logger =
			options.logger ??
			(env === undefined || envLog === undefined
				? CliLogger.layer()
				: // The logger needs Audience and TerminalEnv, so it is built over the env layer; the same layer is provided
					// again inside failure reporting, where a failure to build it is reported. If it cannot be built here, fall
					// back to the plain CliLogger so that report has a logger.
					(
						CliLog.layer as (
							options: CliLogOptions | CliLogFileOptions,
						) => Layer.Layer<
							never,
							never,
							Audience.Audience | TerminalEnv.TerminalEnv | FileSystem.FileSystem | Path.Path
						>
					)(envLog).pipe(
						Layer.provide(env),
						// The platform and env builds log too (an invalid audience override warns, a platform may log while it
						// builds): build them UNDER a CliLogger, never beside it, or those lines go through Effect's default
						// logger to STDOUT, before any logger exists. `provideMerge` hands the same logger set on to the env build.
						// The platform alone is built under the run's log level and format (`platformLogLayer`): provided to it
						// only, so its lowered MinimumLogLevel never reaches this CliLog's own build, which reads the ambient one.
						Layer.provide(
							Layer.provideMerge(
								options.platform.pipe(Layer.provide(platformLogLayer(envLog, options.env?.audienceEnvVar))),
								// The env build logs too (an invalid override value warns, interpolating it): once, in the build-time
								// format and neutralized, never silenced by plainLogger, and without lowering MinimumLogLevel, which this
								// CliLog's own build reads.
								envBuildLogLayer(envLog, options.env?.audienceEnvVar),
							),
						),
						Layer.catchCause(() => CliLogger.layer(envLog.logger)),
					));
		const inside =
			env === undefined
				? Layer.empty
				: Layer.mergeAll(
						CliColor.formatterLayer(options.env?.formatter, options.env?.helpFlags),
						// Records how a failure is rendered, from the services this layer provides, for the report outside it.
						Layer.effectDiscard(
							Effect.gen(function* () {
								// `env.spans` beats `env.spansEnvVar`, as `log.level` beats `log.envVar`; a bad value warns once.
								const { spans, invalid } = yield* readSpans(options.env?.spans, options.env?.spansEnvVar);
								if (invalid !== undefined) yield* warnPlain(invalid);
								yield* refreshFailureTarget(undefined, {
									stackFrames: options.env?.stackFrames,
									spans,
									appModule: options.env?.appModule,
								});
							}),
						),
					).pipe(Layer.provideMerge(env));

		const report = CliRuntime.reportFailures(options);
		// Built over the platform it shares with the program: the build runs first, so the platform's provide inside reuses it.
		const telemetry =
			options.telemetry === undefined
				? undefined
				: Layer.provide(
						// Its tracer is handed no live value or error in the exit a span ends with.
						TelemetryRedaction.withoutValues(telemetryLayer(options.telemetry)),
						options.platform,
					);
		// The carrier, when the bin says how it was installed: provided to the program, and named by `--version`.
		const carried = options.distribution === undefined ? program : withCarrier(program, options.distribution);
		const run = Effect.gen(function* () {
			// `env.trace.level` beats `env.trace.envVar`, as `log.level` beats `log.envVar`; a bad value warns once.
			const trace = yield* readTraceLevel(options.env?.trace?.level, options.env?.trace?.envVar);
			if (trace.invalid !== undefined) yield* warnPlain(trace.invalid);
			// Inside the platform provide, so the rerouting sees the platform's own Formatter.
			// The usage-error hold sits inside the stderr routing, so with no document it presents through that routing.
			const rendered =
				options.renderUsageError === undefined
					? carried
					: withUsageErrorRender(
							carried,
							options.renderUsageError,
							usageErrorsToStderr(options.env?.formatter, options.env?.helpFlags),
						);
			const routed =
				options.helpOnUsageError === "stderr"
					? routeHelpOnUsageError(rendered, options.env?.formatter, options.env?.helpFlags)
					: rendered;
			// Under the run's span, which a failure ends with `error.type`; the level applies to that span too.
			const spanned = withRunSpan(routed);
			// Only a configured level is provided: unset, the ambient one (a telemetry layer's, say) stays in force.
			yield* trace.level === undefined
				? spanned
				: Effect.provideService(spanned, Tracer.MinimumTraceLevel, trace.level);
			const exit = yield* CliExit;
			const code = MutableRef.get(exit.code);
			// CliExit.set validates, but the cell is a public MutableRef a program
			// can write directly; 256 would wrap to exit 0, 1.5 would throw in
			// process.exit.
			if (!isExitCode(code)) {
				return yield* Effect.die(
					new Error(`CliRuntime.main: CliExit code must be an integer 0..255, received ${code}`),
				);
			}
			if (code !== 0) return yield* Effect.fail(new ExitRequested(code));
		}).pipe(
			// Each layer needs the one provided after it, and failure reporting sits between them and the logger.
			// @effect-diagnostics-next-line multipleEffectProvide:off
			Effect.provide(CliExit.layer),
			Effect.provide(inside),
			Effect.provide(options.platform),
			report,
			// Outside failure reporting, so the failing program's spans have ended and its report is written before the
			// exporter flushes; inside the logger, so a logger the telemetry layer adds merges with the CLI's.
			(reported) => (telemetry === undefined ? reported : withTelemetry(telemetry, report)(reported)),
			Effect.provide(logger),
		) as Effect.Effect<void, Error, unknown>;
		// One cell per run, outside failure reporting, which the environment layer fills from inside it.
		return Effect.suspend(() =>
			Effect.provideService(run, FailureTargetCell, MutableRef.make<FailureTarget | undefined>(undefined)),
		);
	}

	/**
	 * Mark an error as already reported, carrying an exit code.
	 *
	 * @remarks
	 * Exported because a program that reports a failure itself — a validation
	 * command that prints its own diagnostics, say — needs the same two marks
	 * and should not have to rediscover the inverted polarity.
	 *
	 * Under `CliRuntime.main` or {@link CliRuntime.reportFailures}, do NOT
	 * print the failure yourself before failing with it: `reportFailures`
	 * renders every error except a `ShowHelp`, a `CliError.UserError` whose
	 * reported mark is `false`, and any error carrying a string
	 * `[CliError.userMessage]` whose reported mark is `false`, so it would
	 * print twice. Fail with the marked
	 * error and put any multi-line rendering in the `render` option instead. The
	 * mark matters for a program run WITHOUT `reportFailures`, where it keeps the
	 * runtime from reporting a failure the program already printed.
	 *
	 * A `CliError.UserError` marked with `reported` is treated as already
	 * printed and is not rendered — use a different error type if the program
	 * has not printed it. `reportFailures` cannot tell a `UserError` that
	 * `Command.runWith` printed from one marked here: both carry the same `false`
	 * mark. It does keep the code you pass: `reported(userError, 3)` exits `3`,
	 * not `usageExitCode`.
	 *
	 * The same holds for an error carrying a string `[CliError.userMessage]`:
	 * `Command.runWith` prints such a handler failure and leaves the same
	 * `false` mark, so one marked here is treated as already printed and is not
	 * rendered. Mark an error without the annotation, or leave it unmarked, if
	 * the program has not printed it. It keeps the code you pass.
	 *
	 * The marks are added in place, so a typed error comes back as its own
	 * type: the `E` overload returns the very instance it was given, and a
	 * program failing with it keeps `catchTags` narrowing downstream without a
	 * cast. Any other value takes the `unknown` fallback and is wrapped in a
	 * plain `Error`.
	 *
	 * The `E extends Error` constraint is structural, not nominal — TypeScript
	 * cannot express "is really an `Error`", so the guarantee holds only when
	 * the argument passes `instanceof Error` at runtime. A value that merely
	 * satisfies `Error`'s shape (an object `implements Error`, or an error
	 * revived from JSON) still takes the wrapping branch and comes back as a
	 * fresh, stripped `Error` typed as `E`.
	 */
	static reported<E extends Error>(error: E, exitCode?: number): E;
	static reported(error: unknown, exitCode?: number): Error;
	static reported(error: unknown, exitCode = 1): Error {
		const marked = error instanceof Error ? error : new Error(String(error));
		// defineProperty, not assignment: a class may carry the exit code as a prototype getter, which a plain
		// assignment cannot overwrite.
		for (const [key, value] of [
			[Runtime.errorReported, false],
			[Runtime.errorExitCode, exitCode],
		] as const) {
			Object.defineProperty(marked, key, { value, writable: true, configurable: true, enumerable: false });
		}
		return marked;
	}
}
