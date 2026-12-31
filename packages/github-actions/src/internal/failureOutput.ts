import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as LogLevel from "effect/LogLevel";
import * as References from "effect/References";

/**
 * The output tail an error renders after its `message`, for an error that keeps a child's output off its `message`
 * and renders it on request with `messageWithOutput()` (`GitCommandError`, `CommandFailedError`, this package's
 * `ToolInstallerError`, `ActionCacheError` and `ArtifactError`); `undefined` for any other value, and for one that
 * holds no output.
 *
 * @remarks
 * Read through the error's own `messageWithOutput()`, so each class's tail bound and fallback (git's `detail` when
 * its stderr is empty) apply, and the message it starts with is cut off: that is the line logged beside it.
 */
const outputOf = (error: unknown): string | undefined => {
	if (!(error instanceof Error) || !("messageWithOutput" in error) || typeof error.messageWithOutput !== "function") {
		return undefined;
	}
	const rendered: unknown = error.messageWithOutput();
	const prefix = `${error.message}:\n`;
	return typeof rendered === "string" && rendered.startsWith(prefix) ? rendered.slice(prefix.length) : undefined;
};

/**
 * Whether a line logged at `level` would be written anywhere: the level is at or above `References.MinimumLogLevel`
 * and some logger is installed. A child's output written through `Console` asks this first, so it shows exactly when
 * the log line it belongs with does, and a program that silenced its loggers prints none of it.
 *
 * @internal
 */
export const outputShows = (level: LogLevel.Severity): Effect.Effect<boolean> =>
	Effect.gen(function* () {
		const minimum = yield* References.MinimumLogLevel;
		const loggers = yield* Logger.CurrentLoggers;
		return loggers.size > 0 && LogLevel.isGreaterThanOrEqualTo(level, minimum);
	});

/**
 * Writes `output` to the runner's log through `Console`, neutralized, when a line logged at `level` would be: the
 * level shows ({@link outputShows}). Nothing for an empty `output`.
 *
 * @remarks
 * A child's output never goes through Effect's logger here. Core's `tracerLogger`, one of the default loggers, writes
 * every log line emitted inside a span to that span as an event, and any other installed logger (an OTLP exporter, a
 * file) keeps it too; a `Console` write reaches none of them. It reaches the runner: inside an `ActionLogger.step` the
 * step captures it as detail, held, live or under the failure line as the step-log contract says, and outside one it
 * is stdout, which is the runner's log. Every line is neutralized, so git's text cannot be a workflow command (a step
 * passes a `Console` line that starts `::` straight through).
 */
const writeOutput = (level: LogLevel.Severity, output: string | undefined): Effect.Effect<void> =>
	output === undefined || output.trim() === ""
		? Effect.void
		: Effect.flatMap(outputShows(level), (shows) =>
				shows ? Console.log(CommandNeutralizer.text(output)) : Effect.void,
			);

/**
 * What removes the secrets a run knows from text bound for the runner's log: every line {@link writeErrorOutput} and
 * {@link logFailure} write passes through it. The identity by default; a run that holds a secret its child may print
 * and the runner does not mask (checkout's token, whose plaintext it never registers) provides its scrub around the
 * whole run, so a recovered failure deep inside it is scrubbed without threading the function to every site.
 *
 * @internal
 */
export const OutputScrub = Context.Reference<(text: string) => string>("@effected/github-actions/OutputScrub", {
	defaultValue: () => (text) => text,
});

/**
 * Writes the output `error` carries (see {@link outputOf}) through {@link OutputScrub} with {@link writeOutput};
 * nothing for an error that carries none.
 *
 * @internal
 */
export const writeErrorOutput = (level: LogLevel.Severity, error: unknown): Effect.Effect<void> =>
	Effect.flatMap(OutputScrub, (scrub) => {
		const output = outputOf(error);
		return writeOutput(level, output === undefined ? undefined : scrub(output));
	});

/**
 * Logs `message` at `level`, a line in the kit's own words, then writes the output `error` carries beneath it with
 * {@link writeErrorOutput}, both through {@link OutputScrub}. For a failure the caller recovers from: the line goes
 * wherever log lines go, span events included, and the child's text only to the runner's log. The line is scrubbed
 * too, because a caller builds it from the error's `message`, whose argv or path can name a secret.
 *
 * @internal
 */
export const logFailure = (level: LogLevel.Severity, message: string, error: unknown): Effect.Effect<void> =>
	Effect.flatMap(OutputScrub, (scrub) =>
		Effect.andThen(Effect.logWithLevel(level)(scrub(message)), writeErrorOutput(level, error)),
	);
