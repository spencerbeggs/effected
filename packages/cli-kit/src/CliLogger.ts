import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
import { ErrorText } from "@effected/kit";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import type * as Fiber from "effect/Fiber";
import type * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as LogLevel from "effect/LogLevel";
import * as References from "effect/References";
import { sanitize } from "./Fmt.js";
import { TrustedLine, sanitizeParts, underActionsIn } from "./internal/logSafety.js";

/**
 * How a log record is turned into a line.
 *
 * @public
 */
export interface CliLoggerOptions {
	/**
	 * Render one message. Defaults to joining an array with spaces and
	 * `String`-ing anything else.
	 *
	 * @remarks
	 * An array arrives because `Effect.log("synced", 3, "repos")` is variadic.
	 *
	 * The text is sanitised, because it is whatever the program logged: with the default render, the line has its
	 * escape sequences and control characters removed (a line break stays one, a tab becomes a space); with yours, you
	 * receive the string parts already sanitised and own what you add, a colour included. Under GitHub Actions, where
	 * `CurrentRuntimeEnv` says so, a line the runner would read as a workflow command is neutralized either way.
	 *
	 * The logger reads `CurrentRuntimeEnv` from the logging fiber's context, so a line logged outside its scope
	 * (`CliLogger.layer()` provided alone, with no `CurrentRuntimeEnv`, or the warnings logged while `CliRuntime.main`
	 * builds its environment) is sanitised but not neutralized. Provide the environment around the program, as `main`
	 * does, for the neutralizing to apply.
	 */
	readonly render?: ((message: unknown) => string) | undefined;
	/**
	 * Whether to write an entry's cause after its message, as `message: reason`. Defaults to `true`.
	 *
	 * @remarks
	 * `Effect.logWarning("could not save", cause)` puts a failure in the entry's cause, apart from its message, so a
	 * redactor can rewrite it. The reason is text alone, read as `Fmt.errorText` reads it: each failure's or defect's
	 * messages along its `cause` chain, never a stack trace, with several reasons joined by `; `. It is sanitised as the
	 * message is. A cause that is empty, or is only an interruption, adds nothing, and an entry logged with no message
	 * is its reason alone.
	 *
	 * `render` is given the message and never the cause, and the reason follows what it returns. Pass `false` when that
	 * would spoil the line, such as a `render` whose output a program parses, or when a failure's text must not reach
	 * the output.
	 */
	readonly cause?: boolean | undefined;
	/**
	 * The level at and above which output goes to stderr. Defaults to `"All"`,
	 * so every log level is a diagnostic and stdout carries only what the
	 * program writes with `Console.log`.
	 *
	 * @remarks
	 * Pass `"Error"` to send only errors to stderr, for a tool whose output *is*
	 * its log lines rather than a separate document written with
	 * `Console.log`.
	 */
	readonly stderrFrom?: LogLevel.LogLevel | undefined;
}

const defaultRender = (message: unknown): string =>
	Array.isArray(message) ? message.map(String).join(" ") : String(message);

/** What an entry's cause adds to its line, sanitised: `""` for an empty cause, or one that is only an interruption. */
const reasonOf = (cause: Cause.Cause<unknown>): string =>
	cause.reasons.every(Cause.isInterruptReason) ? "" : sanitize(ErrorText.of(cause));

/**
 * A `Logger` that renders CLI output rather than service logs: no timestamp, level or fiber id, with every level
 * going to stderr by default so stdout carries only what the program writes.
 *
 * @remarks
 * Effect's default logger emits `[00:33:56.619] INFO (#2): message`. That is
 * the right shape for a long-running service being scraped and the wrong one
 * for a tool a person is watching: the timestamp, level and fiber id are noise
 * in front of output a human is reading, and they make a formatted block — a
 * permissions table, a summary — unreadable.
 *
 * **A program that never installs a CLI logger looks correct in review and
 * ships timestamps to its users**, so install this one at the program's
 * boundary.
 *
 * It writes through the `Console` reference read off the logging fiber,
 * synchronously, as core's own default logger does: `Logger.make` takes a
 * synchronous callback, and a `Stdio` sink write is an `Effect` a logger cannot
 * `yield*`. `Console.Console` is a `Context.Reference`, so it never appears in
 * `R`, and a test swaps the reference rather than stubbing a global.
 *
 * @example
 * ```ts
 * import { CliLogger } from "@effected/cli-kit"
 * import { Cause, Console, Effect } from "effect"
 *
 * const program = Effect.gen(function* () {
 *   yield* Effect.log("synced 3 repos")    // stderr, no timestamp — a diagnostic
 *   yield* Console.log("3 repos synced")   // stdout — the program's actual output
 *   yield* Effect.logError("one failed", Cause.fail(new Error("timed out"))) // stderr: one failed: timed out
 * })
 *
 * program.pipe(Effect.provide(CliLogger.layer()))
 * ```
 *
 * `stderrFrom` defaults to `"All"`: a CLI's stdout is its product, so every
 * log level is a diagnostic unless a consumer narrows the threshold. Write
 * program output with `Console.log`, never `Effect.log`. Pass
 * `stderrFrom: "Error"` for a tool whose output *is* its log lines.
 *
 * @public
 */
export class CliLogger {
	private constructor() {}

	/**
	 * The logger itself, for composing into an existing `Logger.layer` set.
	 *
	 * @remarks
	 * Prefer {@link CliLogger.layer}. Reach for this only when you are building
	 * the logger set yourself and want this one among several.
	 */
	static readonly make = (options: CliLoggerOptions = {}): Logger.Logger<unknown, void> => makeCliLogger(options);

	/**
	 * Replace the default logger with this one.
	 *
	 * @remarks
	 * `Logger.layer` **replaces** rather than merges, so nothing is emitted twice.
	 *
	 * Merge this into the layer you provide to the whole program rather than
	 * providing it beneath: merged, it also covers lines emitted during layer
	 * construction, which is exactly where a startup failure prints.
	 */
	static readonly layer = (options: CliLoggerOptions = {}): Layer.Layer<never> =>
		Logger.layer([CliLogger.make(options)]);
}

/**
 * `CliLogger.make`, with the neutralizing decision as a parameter: `CliLog.layer` passes its own (the fiber's
 * `CurrentRuntimeEnv`, else the one captured at build, or its `neutralize` option), so its plain line and its
 * diagnostics line are neutralized alike.
 *
 * @internal
 */
export const makeCliLogger = (
	options: CliLoggerOptions = {},
	underActions: (fiber: Fiber.Fiber<unknown, unknown>) => boolean = underActionsIn,
): Logger.Logger<unknown, void> => {
	const custom = options.render;
	const render = custom ?? defaultRender;
	const stderrFrom = options.stderrFrom ?? "All";

	return Logger.make<unknown, void>(({ cause, fiber, logLevel, message }) => {
		const console = fiber.getRef(Console.Console);

		// `LogToStderr` is core's own reference and its own loggers honour it, so
		// ignoring it here would make this logger surprising in a way nothing
		// signals. It is an override in ONE direction: a consumer who sets it
		// meant "this program's output is diagnostic". It must never be able to
		// move an error back onto stdout — that is the one guarantee this logger
		// exists to make, and a reference should not be able to revoke it.
		const forced = fiber.getRef(References.LogToStderr);

		// The level ordinal rises with severity, so this catches the named level
		// and everything above it — including any level added later, which a
		// `logLevel === "Error" || logLevel === "Fatal"` test would miss.
		const diagnostic = forced || LogLevel.isGreaterThanOrEqualTo(logLevel, stderrFrom);

		// `console.log`/`console.error` supply their own newline, which is why
		// nothing here appends one.
		const write = diagnostic ? console.error : console.log;
		// A line the kit already rendered (the failure report) keeps the escapes it painted; everything else is a
		// program's own text, sanitised before it is written, and the runner never reads it as a command.
		const trusted = fiber.getRef(TrustedLine);
		const text = trusted
			? render(message)
			: custom === undefined
				? sanitize(render(message))
				: render(sanitizeParts(message));
		// The cause as this logger was handed it, so a redactor in front of it has already run.
		const reason = options.cause === false ? "" : reasonOf(cause);
		const line = text === "" || reason === "" ? text + reason : `${text}: ${reason}`;
		write(underActions(fiber) ? CommandNeutralizer.text(line) : line);
	});
};
