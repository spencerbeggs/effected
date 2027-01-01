import * as SpanVeil from "@effected/telemetry/SpanVeil";
import * as SpawnMetrics from "@effected/telemetry/SpawnMetrics";
import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import * as Deferred from "effect/Deferred";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fn from "effect/Function";
import * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import { OutputTooLargeError, collectBounded, collectBoundedBytes, collectOrDrop } from "./internal/capture.js";
import type { StopPolicy, StopReason, Stopped } from "./internal/deadline.js";
import { DeadlineExceededError, stopChild, superviseChild } from "./internal/deadline.js";
import { boundedLines } from "./internal/lines.js";
import { spawns } from "./internal/metrics.js";
import type { Described } from "./internal/spawnCause.js";
import { describe } from "./internal/spawnCause.js";
import { Attr } from "./internal/telemetry.js";
import { REDACTED, Redaction } from "./Redaction.js";

/**
 * Default ceiling on captured bytes per stream (16 MiB).
 *
 * @remarks
 * Collecting a child's output without a bound is a memory-exhaustion vector.
 * Output genuinely larger than this belongs on {@link Run.stream}, which holds
 * one line at a time, bounded by the same default.
 *
 * @public
 */
export const DEFAULT_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/**
 * Default kill grace (five seconds) of a run with a {@link RunOptions.timeout}.
 *
 * @remarks
 * Applies when the run sets no {@link RunOptions.killGrace} and the command
 * sets no `forceKillAfter` of its own, so a child that ignores its first
 * signal cannot outlive a timed-out run.
 *
 * @public
 */
export const DEFAULT_KILL_GRACE: Duration.Input = "5 seconds";

/** Characters of captured output `messageWithOutput` renders, from the tail. */
const MAX_OUTPUT_TAIL_CHARS = 2000;

/**
 * Policy for one run.
 *
 * @remarks
 * Deliberately narrow. Working directory, environment, stdin, shell mode and
 * kill signals are all `ChildProcess.CommandOptions` fields with core
 * combinators (`ChildProcess.setCwd`, `ChildProcess.setEnv`) — this package
 * consumes core's command vocabulary rather than re-declaring it. What remains
 * here is what a `Command` value cannot express. Core has no combinator for
 * the kill fields, so {@link Run.setKillOptions} sets those on the command.
 * One caveat on that routing: bare `ChildProcess.setEnv` replaces the child's WHOLE environment (it never
 * sets `extendEnv`, so the child loses `PATH` and `HOME`) — to add variables on
 * top of the parent environment, use `Run.extendEnv`.
 *
 * @public
 */
export interface RunOptions {
	/**
	 * Ceiling for the whole run.
	 *
	 * @remarks
	 * **There is no default.** A package-manager install and a `git rev-parse`
	 * cannot share one, so an unset `timeout` means no ceiling. When set, expiry
	 * closes the run's scope (killing the child) and fails with
	 * {@link CommandFailedError} of kind `"timeout"` rather than core's
	 * `TimeoutError`, so a caller's error channel stays this package's taxonomy.
	 *
	 * The ceiling runs from the spawn, on the Effect `Clock`, so a `TestClock`
	 * drives it. At expiry the child is sent the command's `killSignal`
	 * (`SIGTERM` by default) and the run waits for it to exit while still
	 * draining its output, then fails. The error records the child's exit code
	 * or the signal that ended it, as far as either could be read.
	 *
	 * How long that wait may take is {@link RunOptions.killGrace}'s, which
	 * defaults to {@link DEFAULT_KILL_GRACE} under a timeout. A command that
	 * sets its own `forceKillAfter` (see {@link Run.setKillOptions}) and no
	 * `killGrace` is left to that instead, on native time.
	 */
	readonly timeout?: Duration.Input | undefined;
	/**
	 * How long a child this run stops has to exit after its first signal before
	 * its process group is sent `SIGKILL`.
	 *
	 * @remarks
	 * Defaults to {@link DEFAULT_KILL_GRACE} (five seconds) when a
	 * {@link RunOptions.timeout} is set and the command sets no
	 * `forceKillAfter` of its own; otherwise there is no default. An explicit
	 * value always wins, and `Duration.infinity` waits without limit. The run
	 * itself holds the grace on the Effect `Clock` (a `TestClock` drives it),
	 * and a {@link CommandFailedError} of kind `"timeout"` says in `escalated`
	 * whether `SIGKILL` was needed. After `SIGKILL` the run waits at most one
	 * more grace for the exit status. The grace applies when the
	 * {@link RunOptions.timeout} expires and when captured output passes
	 * {@link RunOptions.maxOutputBytes}, so neither leaves a child that ignores
	 * `SIGTERM` running. {@link Run.exitCode} and {@link Run.succeeds} are not
	 * stopped by that cap, so there only the timeout starts the grace, and a
	 * child that passes the cap runs on until it exits.
	 *
	 * It also bounds an interruption from outside the run: a caller's own
	 * `Effect.timeout`, a fiber interrupt, a parent scope closing. That path
	 * does not go through the run's stop; it closes the run's scope, whose
	 * release is the spawner's, which sends the command's `killSignal` and
	 * escalates only on the command's `forceKillAfter`. So the run copies the
	 * grace onto the command as its `forceKillAfter` whenever the command sets
	 * none: an explicit `killGrace` with or without a timeout, and the default
	 * under one. A child that ignores `SIGTERM` is then sent `SIGKILL` after
	 * the grace however the run ends. With no `killGrace`, no timeout and no
	 * `forceKillAfter` of the command's own, an interrupted run waits for such a
	 * child without limit.
	 *
	 * What runs on native time, outside the `Clock`: that release's
	 * `forceKillAfter`, and, after each signal, the Node spawner's wait of up to
	 * one second for the rest of the child's process group.
	 */
	readonly killGrace?: Duration.Input | undefined;
	/**
	 * Values scrubbed from captured output and from any error this run raises.
	 *
	 * @remarks
	 * Matching is by exact value, so a secret is removed wherever it appears —
	 * whichever flag carried it, and inside a larger string. The flag heuristic
	 * in {@link Redaction.scrubArgs} runs in addition, never instead. On an error
	 * that covers `command` (a shell string included), `args`, the captured
	 * streams and a failed start's `cause`.
	 */
	readonly redact?: ReadonlyArray<Redacted.Redacted<string>> | undefined;
	/**
	 * Per-stream captured-byte ceiling. Defaults to {@link DEFAULT_MAX_OUTPUT_BYTES}.
	 *
	 * @remarks
	 * Passing it fails the run with {@link CommandOutputError} of kind
	 * `"tooLarge"` the moment the extra bytes arrive, before they are kept;
	 * nothing is truncated. A stream the command sends elsewhere
	 * (`ChildProcess.make(cmd, args, { stdout: "inherit" })`, or `"ignore"`) is
	 * not captured, so it is never counted and its captured text is empty.
	 *
	 * {@link Run.exitCode} and {@link Run.succeeds} return no output, so passing
	 * it neither fails nor stops them: they read the child to its exit and drop
	 * what it printed. There it bounds only what the error for a child a signal
	 * ended may carry, and a stream that passed it is empty on that error. Set a
	 * {@link RunOptions.timeout} to stop a child that never ends.
	 */
	readonly maxOutputBytes?: number | undefined;
}

/**
 * Policy for one {@link Run.stream}.
 *
 * @remarks
 * {@link RunOptions} without `maxOutputBytes`, which bounds what a collecting member keeps and has nothing to bound in
 * a stream that keeps nothing, and with the two fields only a stream reads. `timeout`, `killGrace` and `redact` mean
 * what they mean for every other member: the ceiling runs from the spawn whatever pace the consumer reads at, the
 * grace bounds every stop of the child (the timeout's, an over-long line's, and a consumer that stops reading early),
 * and `redact` scrubs each emitted line and every error.
 *
 * @public
 */
export interface RunStreamOptions extends Omit<RunOptions, "maxOutputBytes"> {
	/** Interleave stderr's lines with stdout's. Defaults to `false`: stderr is read and discarded, never emitted. */
	readonly includeStderr?: boolean | undefined;
	/**
	 * The most bytes one line may hold, its line break aside. Defaults to {@link DEFAULT_MAX_OUTPUT_BYTES}.
	 *
	 * @remarks
	 * Counted on the raw bytes before decoding, as `maxOutputBytes` is. Passing it fails the stream with
	 * {@link CommandOutputError} of kind `"tooLarge"` the moment the extra bytes arrive, before they are kept, after
	 * emitting every line that ended before it; nothing is truncated, and the child is stopped. A line is held only
	 * until its break arrives, so this bounds what the stream holds whatever the child writes.
	 */
	readonly maxLineBytes?: number | undefined;
}

/**
 * Policy for one {@link Run.detachSettled}.
 *
 * @public
 */
export interface RunDetachSettledOptions {
	/**
	 * How long a child that has not ended is watched before it counts as started.
	 *
	 * @remarks
	 * Counted from the spawn, on the Effect `Clock`, so a `TestClock` drives it. A child that ends sooner is answered at
	 * once, so only one that keeps running costs the caller the whole window. There is no default: a helper that opens a
	 * browser and a server that binds a port cannot share one.
	 */
	readonly settle: Duration.Input;
}

/**
 * What one completed run produced.
 *
 * @public
 */
export class CommandOutput extends Schema.Class<CommandOutput>("CommandOutput")({
	/** Captured standard output, redacted. */
	stdout: Schema.String,
	/** Captured standard error, redacted. */
	stderr: Schema.String,
	/** The process exit code. A non-zero value is NOT an error at this level. */
	exitCode: Schema.Number,
}) {
	/** Whether the process exited zero. */
	get succeeded(): boolean {
		return this.exitCode === 0;
	}
}

/** What an error may say about `command`: its program, its arguments and the platform's failure to start it, scrubbed. */
const describeCommand = (
	command: ChildProcess.Command,
	secrets?: ReadonlyArray<Redacted.Redacted<string>> | undefined,
): Described => {
	if (ChildProcess.isStandardCommand(command)) return describe(command.command, command.args, secrets);
	// A pipeline has no single argv: the error names what ran, with every part's arguments dropped rather than merged.
	const parts = partsOf(command);
	const programs = parts.map((part) => part.command).join(" | ");
	return describe(
		programs,
		[],
		secrets,
		parts.flatMap((part) => part.args),
	);
};

/** The commands of a pipeline, first to last; a standard command is its own only one. */
const partsOf = (command: ChildProcess.Command): ReadonlyArray<ChildProcess.StandardCommand> =>
	ChildProcess.isStandardCommand(command) ? [command] : [...partsOf(command.left), ...partsOf(command.right)];

/** Captured text as an error should store it. */
const safeText = (text: string, secrets: ReadonlyArray<Redacted.Redacted<string>> | undefined): string =>
	Redaction.apply(text, secrets ?? []);

/** Tail-bounded rendering: tools write warnings first and the real error last. */
const tail = (text: string): string => {
	const trimmed = text.trim();
	if (trimmed.length <= MAX_OUTPUT_TAIL_CHARS) return trimmed;
	return `...[${trimmed.length - MAX_OUTPUT_TAIL_CHARS} chars truncated from head]...\n${trimmed.slice(-MAX_OUTPUT_TAIL_CHARS)}`;
};

/**
 * A command that could not be run, or that ran and failed.
 *
 * @remarks
 * `kind` is the routing surface, never the message: `"nonZero"` (the process
 * ran and exited non-zero), `"signaled"` (the process ran and a signal the run
 * did not send ended it, named in `signal`), `"spawn"` (it never started — the
 * executable is missing, or the platform refused), `"timeout"` (a
 * caller-supplied ceiling elapsed, and the run stopped the child). Composed
 * retry and fallback logic branches on `kind`; nothing in this package asks a
 * caller to match on prose.
 *
 * `args` is **always** stored redacted. For `"spawn"`, `cause` is a copy of the platform's `PlatformError`, with the
 * same reason tag, module, method, description and errno facts (`code`, `errno`, `syscall`, `path`), and shows no more
 * of the command line than `command` and `args` do: Node's `spawnargs` is not in it. A plain argument no rule matches
 * is in both. A sensitive one belongs in the command as a `Redacted`, or in {@link RunOptions.redact}.
 *
 * The captured `stdout` and `stderr` reach the caller and no span: a `Run` member's span ends with a stand-in of
 * this error, the same `_tag`, `kind`, `command`, `args`, `exitCode` and `signal` with no captured stream, so a tracer
 * that inspects or serializes the exit holds none of the child's output (see {@link Run}). Once the caller holds this
 * error, where its output goes (the caller's own spans, logs and messages) is the caller's responsibility.
 *
 * @public
 */
export class CommandFailedError extends Schema.TaggedError<CommandFailedError>()("CommandFailedError", {
	/** Why it failed. */
	kind: Schema.Literals(["nonZero", "signaled", "spawn", "timeout"]),
	/** The executable (or `"a | b"` for a pipeline). */
	command: Schema.String,
	/** argv, redacted. */
	args: Schema.Array(Schema.String),
	/** The exit code, when the process ran and exited. */
	exitCode: Schema.optionalKey(Schema.Number),
	/** Captured standard error, redacted, when the process ran. */
	stderr: Schema.optionalKey(Schema.String),
	/** Captured standard output, redacted, when the process ran. */
	stdout: Schema.optionalKey(Schema.String),
	/** The absorbed platform failure, for `"spawn"`, showing no more of the command line than `args` does. */
	cause: Schema.optionalKey(Schema.Defect()),
	/**
	 * The signal that ended the child: always set for `"signaled"`, and for `"timeout"` when the stopped child was
	 * ended by one and its status could be read.
	 */
	signal: Schema.optionalKey(Schema.String),
	/**
	 * For `"timeout"`: whether the child outlived the kill grace (`RunOptions.killGrace`, five seconds by default)
	 * after its first signal and was sent `SIGKILL`. Absent when the run held no grace because the command's own
	 * `forceKillAfter` decides.
	 */
	escalated: Schema.optionalKey(Schema.Boolean),
}) {
	/** The process ran and exited non-zero. */
	static readonly nonZero = (
		command: ChildProcess.Command,
		output: CommandOutput,
		secrets?: ReadonlyArray<Redacted.Redacted<string>> | undefined,
	): CommandFailedErrorOf<"nonZero"> => {
		const described = describeCommand(command, secrets);
		return failedOf({
			kind: "nonZero",
			command: described.command,
			args: described.args,
			exitCode: output.exitCode,
			stderr: output.stderr,
			stdout: output.stdout,
		});
	};

	/** The process never started. `cause` is stored as a copy, scrubbed as `args` is. */
	static readonly spawn = (
		command: ChildProcess.Command,
		cause: PlatformError.PlatformError,
		secrets?: ReadonlyArray<Redacted.Redacted<string>> | undefined,
	): CommandFailedErrorOf<"spawn"> => {
		const described = describeCommand(command, secrets);
		return failedOf({
			kind: "spawn",
			command: described.command,
			args: described.args,
			cause: described.cause(cause),
		});
	};

	/**
	 * The process ran and a signal the run did not send ended it.
	 *
	 * @remarks
	 * `ended` carries the signal and both captured streams; the streams are redacted with `secrets` here.
	 */
	static readonly signaled = (
		command: ChildProcess.Command,
		ended: { readonly signal: string; readonly stdout: string; readonly stderr: string },
		secrets?: ReadonlyArray<Redacted.Redacted<string>> | undefined,
	): CommandFailedErrorOf<"signaled"> => {
		const described = describeCommand(command, secrets);
		return failedOf({
			kind: "signaled",
			command: described.command,
			args: described.args,
			signal: ended.signal,
			stderr: safeText(ended.stderr, secrets),
			stdout: safeText(ended.stdout, secrets),
		});
	};

	/**
	 * A caller-supplied ceiling elapsed and the child was stopped.
	 *
	 * @remarks
	 * `ended` is how the stopped child ended, as far as it could be read: its exit code or the signal that ended it,
	 * and whether it needed `SIGKILL`. None of the child's output is carried, so neither the error nor its message
	 * repeats what the child wrote.
	 */
	static readonly timedOut = (
		command: ChildProcess.Command,
		secrets?: ReadonlyArray<Redacted.Redacted<string>> | undefined,
		ended?: {
			readonly exitCode?: number | undefined;
			readonly signal?: string | undefined;
			readonly escalated?: boolean | undefined;
		},
	): CommandFailedErrorOf<"timeout"> => {
		const described = describeCommand(command, secrets);
		return failedOf({
			kind: "timeout",
			command: described.command,
			args: described.args,
			...(ended?.exitCode === undefined ? {} : { exitCode: ended.exitCode }),
			...(ended?.signal === undefined ? {} : { signal: ended.signal }),
			...(ended?.escalated === undefined ? {} : { escalated: ended.escalated }),
		});
	};

	/**
	 * Whether this is a spawn failure caused by the executable not existing —
	 * the structural "tool is not installed" signal.
	 */
	get notFound(): boolean {
		return (
			this.kind === "spawn" &&
			this.cause instanceof PlatformError.PlatformError &&
			this.cause.reason._tag === "NotFound"
		);
	}

	/**
	 * Names the command (its arguments redacted), the kind, and the exit code or signal. Never what the child wrote.
	 *
	 * @remarks
	 * The message is also what a span's stand-in error renders, so it is what an exporter records for a failed run. The
	 * captured streams stay on `stdout` and `stderr`, which no span receives; a caller that wants them in its own log
	 * line asks for {@link CommandFailedError.messageWithOutput}.
	 */
	override get message(): string {
		const rendered = this.args.length > 0 ? `${this.command} ${this.args.join(" ")}` : this.command;
		const parts = [`Command "${rendered}" failed`];
		if (this.kind === "timeout")
			parts.push(this.escalated === true ? "(timed out; killed after the grace)" : "(timed out)");
		if (this.kind === "signaled") parts.push("(ended by a signal)");
		if (this.exitCode !== undefined) parts.push(`(exit ${this.exitCode})`);
		if (this.signal !== undefined) parts.push(`(${this.signal})`);
		return parts.join(" ");
	}

	/**
	 * The `message` followed by the last 2000 characters of captured stderr, or of stdout when stderr holds no text,
	 * for a caller that writes the failure to its own log.
	 *
	 * @remarks
	 * stdout is the fallback because npm and friends route real errors there often enough that dropping it hides
	 * causes. The text is the captured stream as stored, so already redacted. It is whatever the child wrote, so it
	 * belongs only where the caller chose to put it. A span or log the caller writes it to is the caller's own.
	 */
	messageWithOutput(): string {
		const stream = this.stderr?.trim() ? this.stderr : this.stdout?.trim() ? this.stdout : undefined;
		return stream === undefined ? this.message : `${this.message}:\n${tail(stream)}`;
	}
}

/**
 * A command ran, but its output could not be used.
 *
 * @remarks
 * Separate from {@link CommandFailedError} because the process itself
 * succeeded: `"notJson"` (stdout is not JSON), `"schema"` (it is JSON but does
 * not decode), `"tooLarge"` (capture exceeded its byte budget). Keeping the two
 * distinguishable is the point — a schema drift and a crashed tool call for
 * different responses.
 *
 * The context fields (`exitCode`, `stderr`, `stdout`) are populated by
 * {@link Run.jsonLine}, whose payload framing parses regardless of exit code —
 * when no payload arrives, the exit code and captured streams are the only
 * evidence of what actually went wrong. Both streams are **always** stored
 * redacted.
 *
 * None of that reaches a span: a `Run` member's span ends with a stand-in of
 * this error, the same `_tag`, `kind`, `command` and `exitCode` with no captured
 * stream, and with no `cause` for `"notJson"` and `"schema"`, whose parse or
 * decode failure can quote the line that failed (see {@link Run}). The caller
 * receives the whole error, and what it does with the output is its own.
 *
 * @public
 */
export class CommandOutputError extends Schema.TaggedError<CommandOutputError>()("CommandOutputError", {
	/** Which way the output was unusable. */
	kind: Schema.Literals(["notJson", "schema", "tooLarge"]),
	/** The executable that produced it. */
	command: Schema.String,
	/** The underlying parse or decode failure. */
	cause: Schema.optionalKey(Schema.Defect()),
	/** The exit code, when the combinator parses independently of it. */
	exitCode: Schema.optionalKey(Schema.Number),
	/** Captured standard error, redacted, when the process ran. */
	stderr: Schema.optionalKey(Schema.String),
	/** Captured standard output, redacted, when the process ran. */
	stdout: Schema.optionalKey(Schema.String),
}) {
	/**
	 * Names the command, the kind, and the exit code when one is carried. Never what the child wrote.
	 *
	 * @remarks
	 * The captured streams stay on `stdout` and `stderr`, for the reason {@link CommandFailedError}'s `message` gives;
	 * {@link CommandOutputError.messageWithOutput} adds the stderr tail on request.
	 */
	override get message(): string {
		const parts: Array<string> = [];
		if (this.kind === "notJson") {
			parts.push(`Command "${this.command}" did not produce JSON`);
		} else if (this.kind === "schema") {
			parts.push(`Command "${this.command}" produced JSON that did not match the expected schema`);
		} else {
			parts.push(`Command "${this.command}" produced more output than the configured limit`);
		}
		if (this.exitCode !== undefined) parts.push(`(exit ${this.exitCode})`);
		return parts.join(" ");
	}

	/**
	 * The `message` followed by the last 2000 characters of captured stderr, when it holds text, for a caller that
	 * writes the failure to its own log.
	 *
	 * @remarks
	 * Only stderr: stdout is the output that could not be used, not an account of why. The text is redacted, as
	 * stored, and belongs only where the caller chose to put it.
	 */
	messageWithOutput(): string {
		return this.stderr?.trim() ? `${this.message}:\n${tail(this.stderr)}` : this.message;
	}
}

/**
 * A {@link CommandFailedError} whose `kind` is one of `K`: the failure a `Run` member declares when it can raise only
 * those kinds.
 *
 * @remarks
 * A type, not a class: the value is an ordinary {@link CommandFailedError}, so `catchTag("CommandFailedError")`,
 * `instanceof` and every field work unchanged. It distributes over `K`, one member per kind, so a `switch` on `kind`
 * narrows the error in each arm, needs an arm for each kind in `K` alone, and leaves the error itself `never` in its
 * `default` (write `error satisfies never` there).
 *
 * @public
 */
export type CommandFailedErrorOf<K extends CommandFailedError["kind"]> = K extends CommandFailedError["kind"]
	? CommandFailedError & { readonly kind: K }
	: never;

/**
 * A {@link CommandOutputError} whose `kind` is one of `K`, as {@link CommandFailedErrorOf} is for
 * {@link CommandFailedError}.
 *
 * @public
 */
export type CommandOutputErrorOf<K extends CommandOutputError["kind"]> = K extends CommandOutputError["kind"]
	? CommandOutputError & { readonly kind: K }
	: never;

/**
 * How {@link Run.collect}, {@link Run.collectTee} and {@link Run.exitCode} can fail: the process never started or a
 * stream could not be read (`"spawn"`), a signal the run did not send ended it (`"signaled"`), the run's
 * `RunOptions.timeout` stopped it (`"timeout"`, only when one is set), or its output passed
 * `RunOptions.maxOutputBytes` (`"tooLarge"`, never from {@link Run.exitCode}). A non-zero exit is a result, never one
 * of these.
 *
 * @public
 */
export type RunCollectError = CommandFailedErrorOf<"spawn" | "signaled" | "timeout"> | CommandOutputErrorOf<"tooLarge">;

/**
 * How {@link Run.text}, {@link Run.lines} and {@link Run.bytes} can fail: {@link RunCollectError}, and a non-zero
 * exit as kind `"nonZero"`.
 *
 * @public
 */
export type RunTextError =
	CommandFailedErrorOf<"nonZero" | "spawn" | "signaled" | "timeout"> | CommandOutputErrorOf<"tooLarge">;

/**
 * How {@link Run.json} can fail: {@link RunTextError}, and stdout that is not JSON (`"notJson"`) or does not decode
 * (`"schema"`). Every kind of both errors, one union member per kind, so a `switch` on `kind` narrows it as it does
 * the other aliases.
 *
 * @public
 */
export type RunJsonError =
	CommandFailedErrorOf<CommandFailedError["kind"]> | CommandOutputErrorOf<CommandOutputError["kind"]>;

/**
 * How {@link Run.jsonLine} can fail: {@link RunCollectError}, and no stdout line that is JSON (`"notJson"`) or
 * decodes (`"schema"`). It parses whatever the exit code, so never kind `"nonZero"`.
 *
 * @public
 */
export type RunJsonLineError =
	CommandFailedErrorOf<"spawn" | "signaled" | "timeout"> | CommandOutputErrorOf<CommandOutputError["kind"]>;

/**
 * How {@link Run.stream} can fail, at the point the stream reaches it: the process never started or a stream could
 * not be read (`"spawn"`), it exited non-zero (`"nonZero"`) or a signal the run did not send ended it (`"signaled"`),
 * both at the stream's end, its `RunStreamOptions.timeout` stopped it (`"timeout"`, only when one is set), or a line
 * passed `RunStreamOptions.maxLineBytes` (`"tooLarge"`). The kinds of {@link RunTextError}.
 *
 * @public
 */
export type RunStreamError =
	CommandFailedErrorOf<"nonZero" | "spawn" | "signaled" | "timeout"> | CommandOutputErrorOf<"tooLarge">;

/**
 * How {@link Run.detach} can fail: the process could not be started (`"spawn"`).
 *
 * @public
 */
export type RunSpawnError = CommandFailedErrorOf<"spawn">;

/**
 * How {@link Run.detachSettled} can fail: the process could not be started, or its exit could not be read
 * (`"spawn"`), or it ended within the settle window by a non-zero exit (`"nonZero"`) or a signal (`"signaled"`).
 *
 * @public
 */
export type RunDetachSettledError = CommandFailedErrorOf<"nonZero" | "signaled" | "spawn">;

/** A {@link CommandFailedError} typed by the literal `kind` it was built with. */
const failedOf = <K extends CommandFailedError["kind"]>(
	fields: ConstructorParameters<typeof CommandFailedError>[0] & { readonly kind: K },
): CommandFailedErrorOf<K> => new CommandFailedError(fields) as CommandFailedErrorOf<K>;

/** A {@link CommandOutputError} typed by the literal `kind` it was built with. */
const outputOf = <K extends CommandOutputError["kind"]>(
	fields: ConstructorParameters<typeof CommandOutputError>[0] & { readonly kind: K },
): CommandOutputErrorOf<K> => new CommandOutputError(fields) as CommandOutputErrorOf<K>;

/**
 * The failure a span ends with in place of `error`: a command error of the same `_tag`, `kind`, command, redacted
 * arguments, exit code and signal, with no captured stream and no `cause` that could quote one.
 *
 * @remarks
 * Internal (the package index does not re-export it): `RunOnce.run` and `ToolDiscovery.resolve` use it too. A spawn's
 * `cause` (the platform failure) and an overflow's (the byte limit) hold nothing the child wrote and stay; a
 * `"notJson"` or `"schema"` cause is the parse or decode failure, whose text can quote the line, and goes. Any other
 * failure is returned as it is.
 */
export const commandStandIn = (error: unknown): unknown => {
	if (error instanceof CommandFailedError) {
		return failedOf({
			kind: error.kind,
			command: error.command,
			args: error.args,
			...(error.exitCode === undefined ? {} : { exitCode: error.exitCode }),
			...(error.signal === undefined ? {} : { signal: error.signal }),
			...(error.escalated === undefined ? {} : { escalated: error.escalated }),
			...(error.kind === "spawn" && error.cause !== undefined ? { cause: error.cause } : {}),
		});
	}
	if (error instanceof CommandOutputError) {
		return outputOf({
			kind: error.kind,
			command: error.command,
			...(error.exitCode === undefined ? {} : { exitCode: error.exitCode }),
			...(error.kind === "tooLarge" && error.cause !== undefined ? { cause: error.cause } : {}),
		});
	}
	return error;
};

/** Applied inside every `Run` span: see `SpanVeil.veil` in `@effected/telemetry`. */
const veiled = SpanVeil.veil(commandStandIn);

/** What one drained run produced, stdout in whatever form its collector made. */
interface Drained<Out> {
	readonly stdout: Out;
	readonly stderr: string;
	readonly exitCode: number;
}

/**
 * The child ran and a signal the run did not send ended it. Internal: `classify` maps it to `CommandFailedError` of
 * kind `"signaled"`.
 *
 * @remarks
 * It holds the signal and nothing the child wrote. The captured streams wait in `signaledOutput`, keyed by the
 * carrier, where only `classify` reads them. So a carrier that leaves `Run` unclassified, by a path nobody has thought
 * of, is inert: no inspection, serialization or walk of it reaches the output, and its message says what it is.
 *
 * Exported for this package's tests: the package index does not re-export it.
 */
export class ChildSignaledError extends Data.TaggedError("ChildSignaledError")<{ readonly signal: string }> {
	override get message(): string {
		return `@effected/commands: a child was ended by ${this.signal}, a signal the run did not send, and the run's failure left it unclassified; the child's output is withheld`;
	}
}

/** The captured streams of each `ChildSignaledError`, by the carrier: nothing reachable from a carrier points here. */
const signaledOutput = new WeakMap<ChildSignaledError, { readonly stdout: string; readonly stderr: string }>();

/** A `ChildSignaledError` carrier for `signal`, with the streams kept aside for `classify`. */
const childSignaled = (signal: string, stdout: string, stderr: string): ChildSignaledError => {
	const carrier = new ChildSignaledError({ signal });
	signaledOutput.set(carrier, { stdout, stderr });
	return carrier;
};

/** The raw failure modes of one drained run, before `classify` maps them. */
type RawFailure = PlatformError.PlatformError | OutputTooLargeError | DeadlineExceededError | ChildSignaledError;

const lossy = new TextDecoder();

/**
 * Spawns, collects both streams concurrently, and awaits exit. `collectStdout`
 * decides stdout's form: text for every interpreting helper, bytes for
 * `Run.bytes`. stderr is always text, read by `collectStderr`. A child a
 * signal ended fails `ChildSignaledError`, read from the spawner's exit status
 * rather than its `exitCode` failure; a deadline the run enforced stays
 * `DeadlineExceededError`.
 */
const drain = <Out extends string | Uint8Array>(
	command: ChildProcess.Command,
	options: RunOptions | undefined,
	tee: Stdio.Stdio | undefined,
	collectStdout: (
		stream: Stream.Stream<Uint8Array, PlatformError.PlatformError>,
		limit: number,
	) => Effect.Effect<Out, PlatformError.PlatformError | OutputTooLargeError>,
	collectStderr: typeof collectBounded = collectBounded,
): Effect.Effect<Drained<Out>, RawFailure, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.scoped(
		Effect.gen(function* () {
			const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
			const start = yield* Clock.currentTimeNanos;
			const grace = killGraceOf(command, options);
			// The grace backs the spawner's own release too, for an interruption from outside the run.
			const spawned = grace === undefined ? command : backstopKill(command, grace);
			const handle = yield* SpawnMetrics.observeSpawn(spawns, spawner.spawn(spawned));
			const limit = options?.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
			const out = tee === undefined ? handle.stdout : Stream.tapSink(handle.stdout, tee.stdout());
			const err = tee === undefined ? handle.stderr : Stream.tapSink(handle.stderr, tee.stderr());
			// { concurrency: "unbounded" } is load-bearing, not a style choice:
			// reading these sequentially deadlocks the moment either OS pipe
			// buffer fills — the child blocks writing to a full pipe while the
			// reader that would drain it is still waiting on the other stream.
			const work = Effect.all(
				[collectStdout(out, limit), collectStderr(err, limit), SpawnMetrics.observeExitStatus(spawns, handle, start)],
				{
					concurrency: "unbounded",
				},
			);
			const standard = ChildProcess.isStandardCommand(spawned) ? spawned.options : undefined;
			const [stdout, stderr, status] = yield* superviseChild(handle, work, options?.timeout, {
				killSignal: standard?.killSignal,
				forceKillAfter: standard?.forceKillAfter,
				grace,
			});
			if (status._tag === "Signaled") {
				const text = typeof stdout === "string" ? stdout : lossy.decode(stdout);
				return yield* childSignaled(status.signal, text, stderr);
			}
			return { stdout, stderr, exitCode: Number(status.code) };
		}),
	);

/** The run's kill grace: `killGrace`, else the default under a timeout unless the command sets its own `forceKillAfter`. */
const killGraceOf = (command: ChildProcess.Command, options: RunOptions | undefined): Duration.Input | undefined => {
	if (options?.killGrace !== undefined) return options.killGrace;
	if (options?.timeout === undefined) return undefined;
	const own = ChildProcess.isStandardCommand(command) ? command.options.forceKillAfter : undefined;
	return own === undefined ? DEFAULT_KILL_GRACE : undefined;
};

/** `command` with `forceKillAfter: grace` on every part that sets none of its own. */
const backstopKill = (command: ChildProcess.Command, grace: Duration.Input): ChildProcess.Command => {
	if (ChildProcess.isStandardCommand(command)) {
		return command.options.forceKillAfter === undefined
			? Run.setKillOptions(command, { forceKillAfter: grace })
			: command;
	}
	return ChildProcess.pipeTo(backstopKill(command.left, grace), backstopKill(command.right, grace), command.options);
};

/** Spawns, collects both streams concurrently as text, and awaits exit. */
const collectRaw = (
	command: ChildProcess.Command,
	options: RunOptions | undefined,
	tee: Stdio.Stdio | undefined,
): Effect.Effect<CommandOutput, RawFailure, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.map(drain(command, options, tee, collectBounded), ({ stdout, stderr, exitCode }) => {
		const secrets = options?.redact;
		return CommandOutput.make({
			stdout: safeText(stdout, secrets),
			stderr: safeText(stderr, secrets),
			exitCode,
		});
	});

/**
 * Maps the raw failure modes onto this package's taxonomy. The ceiling itself is applied inside `drain`.
 *
 * @remarks
 * It maps the cause, not only its typed failure. When a finalizer of the spawn's scope dies while it closes, core puts
 * the `Die` beside the run's failure and elects that failure to a defect, so `Effect.catch` would never see it and an
 * internal carrier (a `ChildSignaledError`, say) would leave `Run` unclassified. Here every carrier is
 * classified wherever it sits, and keeps its reason's kind: a carrier core elected stays a defect, now the classified
 * error, beside the finalizer's own defect. Un-electing it would buy nothing (core elects again at every recovery, so
 * no `catch` absorbs the finalizer's defect either way) and would make the exit report a typed failure no `catch` can
 * reach. Any other typed failure is the spawner's and becomes kind `"spawn"`; any other defect is not ours and passes.
 *
 * It maps in an uninterruptible region (`SpanVeil.catchCauseAlways`): with an interruption of the caller pending
 * as that finalizer dies, core skips every recovery handler of an interruptible region, and a plain `catchCause` here
 * would let the carrier out. The veil inside the span maps the same way, so the span ends with the classified error's
 * stand-in.
 */
const classify = <A>(
	command: ChildProcess.Command,
	options: RunOptions | undefined,
	raw: Effect.Effect<A, RawFailure, ChildProcessSpawner.ChildProcessSpawner>,
): Effect.Effect<A, RunCollectError, ChildProcessSpawner.ChildProcessSpawner> => {
	const classified = classifier(command, options);
	return SpanVeil.catchCauseAlways(raw, (cause) =>
		Effect.failCause(SpanVeil.mapCauseValues<RawFailure, RunCollectError>(cause, classified)),
	);
};

/** `classify` for a child nobody collects from, whose only raw failure is the platform's. */
const classifySpawn = <A>(
	command: ChildProcess.Command,
	raw: Effect.Effect<A, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner>,
): Effect.Effect<A, RunSpawnError, ChildProcessSpawner.ChildProcessSpawner> =>
	classify(command, undefined, raw) as Effect.Effect<A, RunSpawnError, ChildProcessSpawner.ChildProcessSpawner>;

/**
 * One raw failure mode (or a defect, when `defect` is set) in this package's taxonomy: `classify`'s mapping, which
 * `Run.stream` applies to its own failures too. Any typed failure it does not recognise is the spawner's and becomes
 * kind `"spawn"`. A defect it does not recognise stays what it is, but a platform error among them is rebuilt as that
 * kind's `cause` is: core elects a failed start to a defect when a finalizer dies beside it.
 */
const classifier = (
	command: ChildProcess.Command,
	options: Pick<RunOptions, "redact"> | undefined,
): ((value: unknown, defect: boolean) => unknown) => {
	const described = describeCommand(command, options?.redact);
	return (value, defect) =>
		value instanceof OutputTooLargeError
			? outputOf({ kind: "tooLarge", command: described.command, cause: value })
			: value instanceof DeadlineExceededError
				? CommandFailedError.timedOut(command, options?.redact, endedBy(value.stopped))
				: value instanceof ChildSignaledError
					? CommandFailedError.signaled(
							command,
							{ signal: value.signal, ...(signaledOutput.get(value) ?? { stdout: "", stderr: "" }) },
							options?.redact,
						)
					: defect
						? PlatformError.isPlatformError(value)
							? described.cause(value)
							: value
						: CommandFailedError.spawn(command, value as PlatformError.PlatformError, options?.redact);
};

/** How a stopped child ended, in `CommandFailedError.timedOut`'s terms. */
const endedBy = (stopped: Stopped) => ({
	exitCode: stopped.status?._tag === "Exited" ? Number(stopped.status.code) : undefined,
	signal: stopped.status?._tag === "Signaled" ? stopped.status.signal : undefined,
	escalated: stopped.escalated,
});

/** `collectRaw`, classified. */
const collectClassified = (
	command: ChildProcess.Command,
	options: RunOptions | undefined,
	tee: Stdio.Stdio | undefined,
): Effect.Effect<CommandOutput, RunCollectError, ChildProcessSpawner.ChildProcessSpawner> =>
	classify(command, options, collectRaw(command, options, tee));

/**
 * The exit code alone, classified. Output past the limit is read and dropped, never a failure: a child's exit does not
 * depend on how much it printed. Up to the limit it is held, for the error of a child a signal ended.
 */
const exitClassified = (
	command: ChildProcess.Command,
	options: RunOptions | undefined,
): Effect.Effect<number, RunCollectError, ChildProcessSpawner.ChildProcessSpawner> =>
	classify(
		command,
		options,
		Effect.map(drain(command, options, undefined, collectOrDrop, collectOrDrop), ({ exitCode }) => exitCode),
	);

/** Fails a run whose process exited non-zero. */
const requireZero = (
	command: ChildProcess.Command,
	output: CommandOutput,
	options: RunOptions | undefined,
): Effect.Effect<CommandOutput, CommandFailedErrorOf<"nonZero">> =>
	output.succeeded ? Effect.succeed(output) : Effect.fail(CommandFailedError.nonZero(command, output, options?.redact));

/**
 * The command a span records: the program name, or a fixed `(shell)` for a shell string, whose command is the whole
 * script (arguments, and any secret in them, included).
 */
const spanCommand = (command: ChildProcess.Command): string => {
	if (ChildProcess.isStandardCommand(command)) {
		const shell = command.options.shell;
		return shell !== undefined && shell !== false ? "(shell)" : command.command;
	}
	return `${spanCommand(command.left)} | ${spanCommand(command.right)}`;
};

/** The standard streams of a child whose handle nobody keeps, so no pipe to it has a reader or a writer. */
const UNREAD = { stdin: "ignore", stdout: "ignore", stderr: "ignore" } as const;

/**
 * `command` with each stream of `streams` it leaves unset filled in. In a pipeline that is the first command's stdin
 * and the last one's stdout and stderr: the pipes between are core's.
 */
const ignoringUnset = (command: ChildProcess.Command, streams: Partial<typeof UNREAD>): ChildProcess.Command => {
	if (ChildProcess.isStandardCommand(command)) {
		// A stream present but `undefined` counts as unset: spread last, it would put core's default pipe back.
		const filled = Object.fromEntries(
			Object.entries(streams).filter(([stream]) => command.options[stream as keyof typeof UNREAD] === undefined),
		);
		return ChildProcess.make(command.command, command.args, { ...command.options, ...filled });
	}
	const { stdin, ...outputs } = streams;
	return ChildProcess.pipeTo(
		ignoringUnset(command.left, stdin === undefined ? {} : { stdin }),
		ignoringUnset(command.right, outputs),
		command.options,
	);
};

/** Span attributes: what ran and how many arguments — never the arguments. */
const annotate = (command: ChildProcess.Command): Effect.Effect<void> =>
	Effect.annotateCurrentSpan({
		[Attr.command]: spanCommand(command),
		[Attr.argumentCount]: describeCommand(command).args.length,
	});

/**
 * How the exit of a child whose output was not kept fails, or `undefined` for a zero exit. It carries none of that
 * output: `Run.stream` emitted it already, and a tail kept here could open mid-secret, past what redaction matches;
 * `Run.detachSettled` never reads it.
 */
const exitError = (
	command: ChildProcess.Command,
	status: ChildProcessSpawner.ExitStatus,
	secrets: ReadonlyArray<Redacted.Redacted<string>> | undefined,
): CommandFailedErrorOf<"nonZero" | "signaled"> | undefined => {
	if (status._tag === "Exited" && Number(status.code) === 0) return undefined;
	const { command: program, args } = describeCommand(command, secrets);
	const base = { command: program, args };
	return status._tag === "Signaled"
		? failedOf({ kind: "signaled", ...base, signal: status.signal })
		: failedOf({ kind: "nonZero", ...base, exitCode: Number(status.code) });
};

/** The raw failure modes of one streamed run, before `classifier` maps them; the exit's own failures are public. */
type StreamFailure =
	| PlatformError.PlatformError
	| OutputTooLargeError
	| DeadlineExceededError
	| CommandFailedErrorOf<"nonZero" | "signaled">;

/**
 * Spawns `command` in the stream's scope and answers its lines, then its exit.
 *
 * @remarks
 * The child's end is settled exactly once, by whichever comes first: the exit read after the last line, the timeout's
 * stop, an over-long line's stop, or the scope's close (a consumer that stopped reading, or any failure). The scope's
 * finalizer stops a child still running and waits for its exit, under the kill grace on the `Clock` when there is one,
 * before the spawner's own release runs, so an abandoned stream leaves no child behind. Each settled child is counted
 * once in the spawn metrics, by how it ended.
 */
const streamed = (
	command: ChildProcess.Command,
	options: RunStreamOptions | undefined,
): Effect.Effect<
	Stream.Stream<string, StreamFailure>,
	PlatformError.PlatformError,
	ChildProcessSpawner.ChildProcessSpawner | Scope.Scope
> =>
	Effect.gen(function* () {
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
		const start = yield* Clock.currentTimeNanos;
		const grace = killGraceOf(command, options);
		const spawned = grace === undefined ? command : backstopKill(command, grace);
		const handle = yield* SpawnMetrics.observeSpawn(spawns, spawner.spawn(spawned));
		const standard = ChildProcess.isStandardCommand(spawned) ? spawned.options : undefined;
		const policy: StopPolicy = { killSignal: standard?.killSignal, forceKillAfter: standard?.forceKillAfter, grace };
		const settled = yield* Ref.make(false);
		/** Whether this caller settles the child's end: `true` once, for the first to ask. */
		const claim = Effect.map(Ref.getAndSet(settled, true), (was) => !was);
		/** Stops the child, counting it by how it ended once its status could be read. */
		const stop = (reason: StopReason): Effect.Effect<Stopped> =>
			Effect.tap(stopChild(handle, policy, reason), (stopped) =>
				stopped.status === undefined
					? Effect.void
					: Effect.ignore(SpawnMetrics.observeExitStatus(spawns, handle, start)),
			);
		// Added after the spawn, so it runs before the spawner's release: that release only signals, and on native time.
		yield* Effect.addFinalizer(() =>
			Effect.gen(function* () {
				if (!(yield* claim)) return;
				const running = yield* Effect.catch(handle.isRunning, () => Effect.succeed(true));
				if (running) yield* stop("closed");
				else yield* Effect.ignore(SpawnMetrics.observeExitStatus(spawns, handle, start));
			}),
		);
		const stopped = yield* Deferred.make<Stopped>();
		const deadline = Effect.flatMap(Deferred.await(stopped), (ended) =>
			Effect.fail(new DeadlineExceededError({ stopped: ended })),
		);
		const timeout = options?.timeout;
		if (timeout !== undefined) {
			// From the spawn, on the Clock. The claim and the stop run whole, so a scope that closes mid-stop waits for it.
			yield* Effect.forkScoped(
				Effect.andThen(
					Effect.sleep(timeout),
					Effect.uninterruptible(
						Effect.flatMap(claim, (owns) =>
							owns ? Effect.flatMap(stop("deadline"), (ended) => Deferred.succeed(stopped, ended)) : Effect.void,
						),
					),
				),
			);
		}
		const source = options?.includeStderr === true ? handle.all : handle.stdout;
		const lines = source.pipe(
			boundedLines(options?.maxLineBytes ?? DEFAULT_MAX_OUTPUT_BYTES),
			Stream.catchTag("OutputTooLargeError", (error) =>
				// The timeout claimed the child first: the stream is a timeout, as for the collecting members.
				Stream.fromEffectDrain(
					Effect.flatMap(
						Effect.uninterruptible(
							Effect.flatMap(claim, (owns) => (owns ? Effect.as(stop("output_limit"), true) : Effect.succeed(false))),
						),
						(stopped): Effect.Effect<never, OutputTooLargeError | DeadlineExceededError> =>
							stopped ? Effect.fail(error) : deadline,
					),
				),
			),
		);
		const exit = Stream.fromEffectDrain(
			Effect.gen(function* () {
				const status = yield* handle.exitStatus;
				// The timeout claimed the child first: the stream is a timeout however the child then ended.
				if (!(yield* claim)) return yield* deadline;
				yield* Effect.ignore(SpawnMetrics.observeExitStatus(spawns, handle, start));
				const failed = exitError(command, status, options?.redact);
				if (failed !== undefined) return yield* Effect.fail(failed);
			}),
		);
		let out: Stream.Stream<string, StreamFailure> = Stream.concat(lines, exit);
		// stderr is drained beside both the lines and the exit wait, or a child that fills its stderr pipe never exits.
		if (options?.includeStderr !== true) out = Stream.mergeEffect(out, Stream.runDrain(handle.stderr));
		if (timeout !== undefined) out = Stream.interruptWhen(out, deadline);
		const secrets = options?.redact;
		return secrets === undefined || secrets.length === 0 ? out : Stream.map(out, (line) => safeText(line, secrets));
	});

/**
 * Structured running of core `ChildProcess.Command` values.
 *
 * @remarks
 * These are free functions over core's contract, **not** a service: core's
 * `ChildProcessSpawner` already is the subprocess service, and wrapping it in a
 * second one is the re-declaration this package exists not to repeat. Tests
 * script the spawner with {@link ScriptedSpawner}, not these.
 *
 * A non-zero exit is a *result* for {@link Run.collect}, {@link Run.exitCode},
 * {@link Run.succeeds} and {@link Run.jsonLine}, and a typed *failure* for
 * {@link Run.text}, {@link Run.lines}, {@link Run.json}, {@link Run.bytes},
 * which alone hands back stdout undecoded, and {@link Run.stream}, which fails
 * at its end, after every line — the split is
 * deliberate, matching core (where a non-zero exit is a success) at the
 * reporting level while giving the interpreting helpers the ergonomics callers
 * actually want.
 *
 * The interpreting helpers also **trim**: {@link Run.text} strips leading and
 * trailing whitespace from the whole result — not just a trailing newline —
 * and {@link Run.lines} trims each line. Fixed-column output whose first
 * column can be whitespace (`git status --porcelain`) silently loses that
 * column through either, producing plausible wrong values rather than an
 * error. Parse that kind of output from the untrimmed `stdout` of
 * {@link Run.collect}'s {@link CommandOutput} instead.
 *
 * **What a span receives.** Every member but {@link Run.stream} is a span
 * (`effected.commands.Run.<member>`) that covers the child's whole run and
 * carries the command's name and argument count as attributes, never the
 * arguments. Nothing the child printed is in what the span receives: not its
 * attributes, and not its exit. A span ends with an empty token in place of the
 * success value (a {@link CommandOutput}, the text, the lines, the bytes, the
 * decoded JSON), and when the run fails, with a stand-in of the error that has
 * the same `_tag`, `kind`, message, command, redacted arguments, exit code and
 * signal but no captured stream and no parse or decode `cause`. The span still
 * ends as a failure, so its status and error kind read as before. The caller
 * receives the real value and the whole error, output included. Once it holds
 * them, the caller's own spans, logs and messages are its responsibility: an
 * `Effect.fn` of its own that returns the output hands that output to its span.
 *
 * **A failure can arrive as a defect.** When a finalizer of the run's scope
 * dies while it closes, core puts its `Die` beside the run's failure and
 * elects that failure to a defect too, so the caller's cause is
 * `Die(CommandFailedError), Die(finalizer defect)`: the real error, captured
 * streams included, in the defect channel, where no `Effect.catch` reaches.
 * A caller that logs, records or reports defects hands that output on with
 * them; map the cause through `OutputVeil.commandStandInCause` first, or
 * wrap its own span with `OutputVeil`. If an interruption of the caller is
 * pending at that moment, core skips every recovery handler of an
 * interruptible region. `Run` classifies and veils in an uninterruptible
 * region, so the span still ends with
 * `Die(stand-in), Die(finalizer defect), Interrupt`; the unveil outside the
 * span is skipped, so the caller receives the same stand-ins, without the
 * output.
 *
 * **Two interruptions that read differently.** An interruption pending when
 * the run fails (the child already ended, its scope still closing, no dying
 * finalizer) ends the span with `Fail(stand-in), Interrupt` and gives the
 * caller the interruption alone. An interruption that ends a running child
 * means the run never fails: the span ends with the interruption alone, and so
 * does the caller. Neither holds output. An interruption that arrives after
 * the run returned its failure is different again. The un-veiling is done by
 * then, so a command error that arrived as a defect stays in the caller's
 * cause, captured streams included, beside the `Interrupt`; a typed failure
 * stays too unless the interruption skips a recovery handler, which drops it.
 * So an interruption in a cause does not mean the errors beside it are
 * stand-ins. `OutputVeil.catchCauseAlways` maps a cause where no interruption
 * can skip the mapping.
 *
 * @example
 * ```ts
 * import { Run } from "@effected/commands";
 * import * as NodeServices from "@effect/platform-node/NodeServices";
 * import { Effect } from "effect";
 * import { ChildProcess } from "effect/process";
 *
 * const program = Effect.gen(function* () {
 *   const sha = yield* Run.text(ChildProcess.make("git", ["rev-parse", "HEAD"]), { timeout: "10 seconds" });
 *   const clean = yield* Run.succeeds(ChildProcess.make("git", ["diff", "--quiet"]));
 *   return { sha, clean };
 * });
 *
 * Effect.runPromise(program.pipe(Effect.provide(NodeServices.layer)));
 * ```
 *
 * @public
 */
export class Run {
	private constructor() {}

	/**
	 * Spawns `command`, collects stdout and stderr concurrently, and resolves
	 * with the {@link CommandOutput} once the process exits.
	 *
	 * @remarks
	 * A non-zero exit is a *result* here, not a failure — see {@link Run}'s
	 * remarks for the split against {@link Run.text}, {@link Run.lines} and
	 * {@link Run.json}.
	 *
	 * The declared failure is {@link RunCollectError}, exactly the kinds this
	 * combinator can raise:
	 *
	 * - {@link CommandFailedError} of kind `"spawn"`: the process never started
	 *   (executable missing, platform refused), **or** the platform failed while
	 *   reading a stream or awaiting the exit — this arm absorbs every
	 *   `PlatformError`, not only spawn-time ones.
	 * - {@link CommandFailedError} of kind `"signaled"`: the process ran and a
	 *   signal the run did not send ended it (its own `kill -KILL $$`, the
	 *   kernel's OOM killer, another process). The signal is in `signal`, read
	 *   from the spawner's exit status, and both captured streams are carried.
	 * - {@link CommandFailedError} of kind `"timeout"`, only when
	 *   {@link RunOptions.timeout} is set: the run stopped the child. It carries
	 *   the stopped child's exit code or signal and, when the run held the
	 *   {@link RunOptions.killGrace}, whether it needed `SIGKILL`.
	 * - {@link CommandOutputError} of kind `"tooLarge"`: captured output
	 *   exceeded {@link RunOptions.maxOutputBytes} (default
	 *   {@link DEFAULT_MAX_OUTPUT_BYTES}).
	 *
	 * Never kind `"nonZero"` — a non-zero exit is a result — and never
	 * `"notJson"` or `"schema"`, which belong to {@link Run.json} and
	 * {@link Run.jsonLine}. An exhaustive `switch` on `kind` therefore has no
	 * arm for them.
	 *
	 * Any of these can arrive as a defect instead: when a finalizer of the
	 * run's scope dies as it closes, the caller's cause holds the real error,
	 * its captured `stdout` and `stderr` included, as a `Die` beside the
	 * finalizer's. A caller that logs or records defects should pass the cause
	 * through `OutputVeil.commandStandInCause` before it does, so the record
	 * holds the stand-in. Under an interruption pending as that finalizer dies
	 * the caller receives the stand-ins already, but an interruption in the
	 * cause is no proof of that, so map it regardless (see {@link Run}).
	 *
	 * @example A child whose stdout is read and bounded, stdin and stderr ignored
	 * ```ts
	 * import { Run } from "@effected/commands";
	 * import { Effect } from "effect";
	 * import { ChildProcess } from "effect/process";
	 *
	 * // stderr is "ignore", so it is never captured and never counted against
	 * // maxOutputBytes: only stdout is read, and the run fails "tooLarge" the
	 * // moment its 1025th byte arrives. The timeout stops a child that never
	 * // answers, and killGrace sends SIGKILL to one that ignores SIGTERM; given
	 * // explicitly, it bounds an interruption from outside the run too.
	 * const version = (file: string) =>
	 *   Run.collect(ChildProcess.make(file, ["--version"], { stdin: "ignore", stderr: "ignore" }), {
	 *     maxOutputBytes: 1024,
	 *     timeout: "30 seconds",
	 *     killGrace: "2 seconds",
	 *   }).pipe(
	 *     Effect.map((output) => (output.exitCode === 0 ? output.stdout.trim() : undefined)),
	 *     Effect.catchTag("CommandFailedError", (error) => {
	 *       switch (error.kind) {
	 *         case "spawn":
	 *         case "signaled":
	 *         case "timeout":
	 *           return Effect.succeed(undefined);
	 *       }
	 *     }),
	 *   );
	 * ```
	 */
	static readonly collect: (
		command: ChildProcess.Command,
		options?: RunOptions,
	) => Effect.Effect<CommandOutput, RunCollectError, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.commands.Run.collect")(function* (command: ChildProcess.Command, options?: RunOptions) {
			yield* annotate(command);
			return yield* collectClassified(command, options, undefined);
		}, veiled),
	);

	/**
	 * Like {@link Run.collect}, but also tees each stream to the `Stdio` in `R`
	 * as it arrives, for a caller that wants live output alongside the captured
	 * {@link CommandOutput}.
	 *
	 * @remarks
	 * Reachability of the error arms is exactly {@link Run.collect}'s, but the
	 * tee adds a second *source* for kind `"spawn"`: a failing `Stdio` sink
	 * (EPIPE when the host's own stdout is a closed pipe) is classified there
	 * too, even though the child started and ran.
	 */
	static readonly collectTee: (
		command: ChildProcess.Command,
		options?: RunOptions,
	) => Effect.Effect<CommandOutput, RunCollectError, ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio> =
		SpanVeil.unveiled(
			Effect.fn("effected.commands.Run.collectTee")(function* (command: ChildProcess.Command, options?: RunOptions) {
				yield* annotate(command);
				const stdio = yield* Stdio.Stdio;
				return yield* collectClassified(command, options, stdio);
			}, veiled),
		);

	/**
	 * Runs `command` and resolves with its stdout as raw bytes on a zero exit —
	 * NULs, invalid UTF-8 and all.
	 *
	 * @remarks
	 * For output that is data rather than text: a blob from `git show :path`,
	 * an archive on stdout, anything a check inspects byte for byte. Every
	 * other helper decodes stdout as UTF-8, which replaces invalid sequences
	 * with U+FFFD and so destroys exactly what such a check looks for.
	 *
	 * The semantics are {@link Run.text}'s: a non-zero exit fails
	 * {@link CommandFailedError} of kind `"nonZero"`, a signal exit kind
	 * `"signaled"`, more than {@link RunOptions.maxOutputBytes} on either stream fails
	 * {@link CommandOutputError} of kind `"tooLarge"`, and an opted-in
	 * {@link RunOptions.timeout} fails kind `"timeout"`. stdout and stderr are
	 * drained concurrently, as every helper here drains them. Any of these
	 * failures can arrive as a defect carrying the whole error, as
	 * {@link Run.collect} describes.
	 *
	 * {@link RunOptions.redact} scrubs stderr and every error — a failure's
	 * `stdout` is the bytes decoded as text, then redacted — but **never the
	 * returned bytes**: redaction rewrites text, and rewriting a blob corrupts
	 * it. A command whose stdout can carry a secret should not be read this
	 * way.
	 */
	static readonly bytes: (
		command: ChildProcess.Command,
		options?: RunOptions,
	) => Effect.Effect<Uint8Array, RunTextError, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.commands.Run.bytes")(function* (command: ChildProcess.Command, options?: RunOptions) {
			yield* annotate(command);
			const drained = yield* classify(command, options, drain(command, options, undefined, collectBoundedBytes));
			if (drained.exitCode !== 0) {
				const secrets = options?.redact;
				const output = CommandOutput.make({
					stdout: safeText(lossy.decode(drained.stdout), secrets),
					stderr: safeText(drained.stderr, secrets),
					exitCode: drained.exitCode,
				});
				return yield* Effect.fail(CommandFailedError.nonZero(command, output, secrets));
			}
			return drained.stdout;
		}, veiled),
	);

	/**
	 * Runs `command` and resolves with trimmed stdout on a zero exit.
	 *
	 * @remarks
	 * A non-zero exit is a typed failure here — {@link CommandFailedError} —
	 * unlike {@link Run.collect}, {@link Run.exitCode} and {@link Run.succeeds},
	 * which treat it as a result.
	 *
	 * The trim strips **leading and trailing whitespace**, not just the trailing
	 * newline. For parse-sensitive output where leading whitespace is data
	 * (`git status --porcelain`, whose first entry's status column it would
	 * silently eat), use {@link Run.collect} and read its {@link CommandOutput}'s
	 * untrimmed `stdout` instead.
	 */
	static readonly text: (
		command: ChildProcess.Command,
		options?: RunOptions,
	) => Effect.Effect<string, RunTextError, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.commands.Run.text")(function* (command: ChildProcess.Command, options?: RunOptions) {
			yield* annotate(command);
			const output = yield* collectClassified(command, options, undefined);
			const checked = yield* requireZero(command, output, options);
			return checked.stdout.trim();
		}, veiled),
	);

	/**
	 * Runs `command` and resolves with stdout split into trimmed, non-empty
	 * lines on a zero exit.
	 *
	 * @remarks
	 * A non-zero exit is a typed failure here — {@link CommandFailedError} —
	 * matching {@link Run.text} and {@link Run.json}.
	 */
	static readonly lines: (
		command: ChildProcess.Command,
		options?: RunOptions,
	) => Effect.Effect<Array<string>, RunTextError, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.commands.Run.lines")(function* (command: ChildProcess.Command, options?: RunOptions) {
			yield* annotate(command);
			const output = yield* collectClassified(command, options, undefined);
			const checked = yield* requireZero(command, output, options);
			return checked.stdout
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter((line) => line.length > 0);
		}, veiled),
	);

	/**
	 * Runs `command`, parses stdout as JSON and decodes it against `schema` on
	 * a zero exit.
	 *
	 * @remarks
	 * Fails with {@link CommandOutputError} when stdout is not JSON or does not
	 * decode; a non-zero exit fails with {@link CommandFailedError}, matching
	 * {@link Run.text} and {@link Run.lines}.
	 *
	 * This parses the **whole** of stdout and requires a zero exit. For a
	 * protocol payload located by scanning stdout lines from the end — tolerant
	 * of noise around it and of a non-zero exit — use {@link Run.jsonLine}
	 * instead.
	 */
	static readonly json: <A, I>(
		command: ChildProcess.Command,
		schema: Schema.Codec<A, I>,
		options?: RunOptions,
	) => Effect.Effect<A, RunJsonError, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.commands.Run.json")(function* <A, I>(
			command: ChildProcess.Command,
			schema: Schema.Codec<A, I>,
			options?: RunOptions,
		) {
			yield* annotate(command);
			const described = describeCommand(command, options?.redact);
			const output = yield* collectClassified(command, options, undefined);
			const checked = yield* requireZero(command, output, options);
			const parsed = yield* Effect.try({
				try: () => JSON.parse(checked.stdout) as unknown,
				catch: (cause) => outputOf({ kind: "notJson", command: described.command, cause }),
			});
			return yield* Schema.decodeUnknownEffect(schema)(parsed).pipe(
				Effect.catch((cause) => Effect.fail(outputOf({ kind: "schema", command: described.command, cause }))),
			);
		}, veiled),
	);

	/**
	 * Runs `command` and, **scanning stdout lines from the end**, resolves with
	 * the first line that both parses as JSON and decodes against `schema` —
	 * the framing variant of {@link Run.json}, for a child that reports through
	 * a single JSON protocol payload near the end of its output.
	 *
	 * @remarks
	 * The framing tolerates noise on **both sides** of the payload: noise before
	 * it (a subprocess-loaded hook's own `console.log`, a tool's warnings) and
	 * noise after it (a hook logging from `process.on("exit", ...)` fires after
	 * the payload has flushed). Lines are split on
	 * `\r?\n`, whitespace-only lines are dropped, and the scan runs from the last
	 * line backwards until one decodes. The tolerance is positional, not
	 * volumetric: the whole of stdout is still captured under
	 * {@link RunOptions.maxOutputBytes} (default
	 * {@link DEFAULT_MAX_OUTPUT_BYTES}, 16 MiB), so a child whose noise exceeds
	 * the ceiling fails typed as `"tooLarge"` before any line is examined —
	 * raise the ceiling for a child known to be loud in volume.
	 *
	 * The scan's consequence: when **multiple** lines decode under `schema`, the
	 * **last** one wins. A child must therefore never emit two schema-valid
	 * lines, and a consumer schema should be shaped so an accidental log line
	 * cannot satisfy it — a discriminated envelope with a required literal field
	 * (`ok: true | false`, the shape `@effected/workspaces`' `ReplayPayload`
	 * uses) rather than a permissive record a stray `console.log(someObject)`
	 * might match.
	 *
	 * Unlike {@link Run.json}, this parses **regardless of the exit code** — a
	 * deliberate posture, not an oversight. A protocol payload discriminates
	 * success in-band (its own `ok` field, its own error shape), so the payload
	 * outranks the exit code: a child that crashes *after* flushing its payload
	 * still reported, and a caller that wants exit-code semantics has
	 * {@link Run.json}. When no line decodes anywhere, the typed
	 * {@link CommandOutputError} carries the exit code and both captured streams
	 * (redacted) as context, so the failure is diagnosable without re-running.
	 * Its `kind` preserves the near-miss diagnostic: `"schema"` when at least
	 * one line parsed as JSON but none decoded — with the **last parseable
	 * line's** decode failure as `cause`, that line being the most probable
	 * intended payload — and `"notJson"` only when no non-empty line was JSON at
	 * all (carrying the last non-empty line's parse error). A spawn failure or
	 * an opted-in timeout still fails with {@link CommandFailedError}.
	 */
	static readonly jsonLine: <A, I>(
		command: ChildProcess.Command,
		schema: Schema.Codec<A, I>,
		options?: RunOptions,
	) => Effect.Effect<A, RunJsonLineError, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.commands.Run.jsonLine")(function* <A, I>(
			command: ChildProcess.Command,
			schema: Schema.Codec<A, I>,
			options?: RunOptions,
		) {
			yield* annotate(command);
			const described = describeCommand(command, options?.redact);
			const output = yield* collectClassified(command, options, undefined);
			// The run's context travels on every output error: when the payload line is
			// missing or unusable, the exit code and captured streams (already redacted
			// by collectClassified) are the only evidence of what actually went wrong.
			const context = { exitCode: output.exitCode, stderr: output.stderr, stdout: output.stdout };
			const candidates = output.stdout.split(/\r?\n/).filter((candidate) => candidate.trim().length > 0);
			if (candidates.length === 0) {
				return yield* Effect.fail(
					outputOf({
						kind: "notJson",
						command: described.command,
						cause: new Error("stdout carried no non-empty line"),
						...context,
					}),
				);
			}
			// Scan from the END: the first candidate that both JSON-parses and decodes
			// under the schema is the payload. The near-miss diagnostics below record
			// the FIRST failure of each kind encountered by the scan — i.e. the LAST
			// non-empty line's parse error and the LAST parseable line's decode issue —
			// because the line nearest the end is the most probable intended payload.
			let notJsonCause: unknown;
			let schemaCause: unknown;
			for (let index = candidates.length - 1; index >= 0; index--) {
				const candidate = candidates[index];
				if (candidate === undefined) continue;
				// `Result.try`, not Schema's JSON codec: the codec drops the host
				// SyntaxError for a bare "a valid JSON string", and the parse error's
				// position is the near-miss evidence a "notJson" cause exists to carry
				// (the same cause Run.json's Effect.try keeps).
				const parsed = Result.try(() => JSON.parse(candidate) as unknown);
				if (Result.isFailure(parsed)) {
					notJsonCause ??= parsed.failure;
					continue;
				}
				const decoded = yield* Effect.result(Schema.decodeUnknownEffect(schema)(parsed.success));
				if (Result.isSuccess(decoded)) return decoded.success;
				schemaCause ??= decoded.failure;
			}
			// Nothing decoded anywhere. When at least one line parsed as JSON, the
			// near-miss is a schema drift — report kind "schema" with the last
			// parseable line's decode failure; otherwise nothing was JSON at all.
			return yield* Effect.fail(
				schemaCause !== undefined
					? outputOf({ kind: "schema", command: described.command, cause: schemaCause, ...context })
					: outputOf({ kind: "notJson", command: described.command, cause: notJsonCause, ...context }),
			);
		}, veiled),
	);

	/**
	 * Runs `command` and resolves with its exit code alone.
	 *
	 * @remarks
	 * A non-zero exit is a *result* here, not a failure — see {@link Run}'s
	 * remarks for the split against {@link Run.text}, {@link Run.lines} and
	 * {@link Run.json}.
	 *
	 * How much the child prints does not matter either: output up to
	 * {@link RunOptions.maxOutputBytes} is held in memory, the rest is read and
	 * dropped, and this never fails {@link CommandOutputError} of kind
	 * `"tooLarge"`. A child that never stops printing ends only by a signal or
	 * by {@link RunOptions.timeout}.
	 */
	static readonly exitCode: (
		command: ChildProcess.Command,
		options?: RunOptions,
	) => Effect.Effect<number, RunCollectError, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.commands.Run.exitCode")(function* (command: ChildProcess.Command, options?: RunOptions) {
			yield* annotate(command);
			return yield* exitClassified(command, options);
		}, veiled),
	);

	/**
	 * Runs `command` and resolves with whether it exited zero, collapsing a
	 * spawn, a signal exit or other classified failure to `false` rather than
	 * propagating it.
	 *
	 * @remarks
	 * The child's output is never returned and never a failure, as for
	 * {@link Run.exitCode}, so a child that prints without limit and exits zero
	 * succeeded.
	 */
	static readonly succeeds: (
		command: ChildProcess.Command,
		options?: RunOptions,
	) => Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.commands.Run.succeeds")(function* (command: ChildProcess.Command, options?: RunOptions) {
			yield* annotate(command);
			return yield* exitClassified(command, options).pipe(
				Effect.map((code) => code === 0),
				Effect.catch(() => Effect.succeed(false)),
			);
		}, veiled),
	);

	/**
	 * Decoded stdout lines as they arrive, for output too large or too long-lived to collect, then the child's exit.
	 *
	 * @remarks
	 * Lines split as core's `Stream.splitLines` splits them (LF, CRLF or a lone CR, an empty line kept), are decoded as
	 * UTF-8 and, with {@link RunOptions.redact}, scrubbed. The child is spawned when the stream is run and belongs to
	 * the stream's scope.
	 *
	 * **The exit fails the stream, as it fails {@link Run.text}.** After the last line the stream waits for the exit: a
	 * zero exit ends it, a non-zero exit fails it with {@link CommandFailedError} of kind `"nonZero"` (with `exitCode`),
	 * and a signal the run did not send fails it with kind `"signaled"` (with `signal`). Either failure arrives after
	 * every line, and carries no `stdout` or `stderr`: the lines reached the consumer already, and stderr, unless
	 * `includeStderr` emits it, is read and discarded. There is no option to read past a failed exit, as there is none
	 * on {@link Run.text}; a consumer for whom a non-zero exit is a result recovers it on the stream, with
	 * `Stream.catchIf` on `kind === "nonZero"`, or uses {@link Run.collect} when the output fits in memory.
	 *
	 * **Every line is bounded.** A line longer than {@link RunStreamOptions.maxLineBytes} (default
	 * {@link DEFAULT_MAX_OUTPUT_BYTES}) fails the stream with {@link CommandOutputError} of kind `"tooLarge"` the moment
	 * it passes the bound, after the lines before it, and stops the child; nothing is truncated, as nothing is for
	 * `maxOutputBytes`. So the stream holds at most one bounded line, however much or however the child writes.
	 *
	 * **The child never outlives the stream.** A consumer that stops reading early (`Stream.take`, an interruption, a
	 * failure downstream) closes the stream's scope, which stops a child still running with its `killSignal` and waits
	 * for its exit, escalating to `SIGKILL` after {@link RunOptions.killGrace} when one applies, as every other member
	 * stops a child. An {@link RunOptions.timeout} runs from the spawn, whatever pace the consumer reads at, and fails
	 * the stream with kind `"timeout"` once the child is stopped. A spawn or read failure is kind `"spawn"`.
	 *
	 * No span covers the stream (its life is the consumer's), and none of its errors carries what the child wrote.
	 * The spawn metrics count each streamed child once, by how it ended.
	 *
	 * @example A follower that reports a failed exit after its last line
	 * ```ts
	 * import { Run } from "@effected/commands";
	 * import { Clock, Effect, Stream } from "effect";
	 * import { ChildProcess } from "effect/process";
	 *
	 * const follow = Run.stream(ChildProcess.make("tool", ["--watch"]), { timeout: "10 minutes", maxLineBytes: 65_536 }).pipe(
	 *   Stream.runForEach((line) => Effect.log(line)),
	 *   Effect.catchTag("CommandFailedError", (error) =>
	 *     error.kind === "nonZero" ? Effect.logWarning(`tool exited ${error.exitCode}`) : Effect.fail(error),
	 *   ),
	 * );
	 * ```
	 */
	static stream(
		command: ChildProcess.Command,
		options?: RunStreamOptions,
	): Stream.Stream<string, RunStreamError, ChildProcessSpawner.ChildProcessSpawner> {
		const classified = classifier(command, options);
		return Stream.unwrap(streamed(command, options)).pipe(
			Stream.mapError(
				(error) => (error instanceof CommandFailedError ? error : classified(error, false)) as RunStreamError,
			),
		);
	}

	/**
	 * Spawns `command` and resolves with its pid without waiting for exit.
	 *
	 * @remarks
	 * Unrefs the child **before** this scope closes, so it survives the
	 * caller's scope closing — the Node backend's release skips the kill for an
	 * unref'd child, and reversing that order kills it with the scope instead.
	 * Fails with {@link CommandFailedError} if the process never starts. A child
	 * that starts and fails at once is not seen here: use
	 * {@link Run.detachSettled}.
	 *
	 * **The error holds the command's arguments.** `args`, the `message` that
	 * renders them and `cause`, a copy of the platform's failure that shows no
	 * more of the command than they do, have only the values of flags that look
	 * like secrets removed, and the member's span ends with all three. A
	 * sensitive argument, a URL with a token in it included, belongs in the
	 * command as a `Redacted`, which none of them shows. A shell string is the
	 * `command` itself, and is held whole. A pipeline's error names its programs
	 * and none of their arguments.
	 *
	 * **Nothing the child writes is read.** A `stdin`, `stdout` or `stderr` the
	 * command leaves unset is `"ignore"` here, not core's default pipe, and in a
	 * pipeline that is the first command's stdin and the last one's stdout and
	 * stderr. To keep the output, set `stdout` and `stderr` to the descriptor of
	 * an open file. A stream the command sets is passed on as it is; a `"pipe"`
	 * has no reader here, so a child that fills it blocks, and Node does not exit
	 * while the child holds it open.
	 */
	static readonly detach: (
		command: ChildProcess.Command,
	) => Effect.Effect<ChildProcessSpawner.ProcessId, RunSpawnError, ChildProcessSpawner.ChildProcessSpawner> =
		SpanVeil.unveiled(
			Effect.fn("effected.commands.Run.detach")(function* (command: ChildProcess.Command) {
				yield* annotate(command);
				return yield* classifySpawn(
					command,
					Effect.scoped(
						Effect.gen(function* () {
							const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
							const handle = yield* spawner.spawn(ignoringUnset(command, UNREAD));
							// Order is the whole point of this helper: the Node backend's release
							// checks an `isReferenced` flag and does NOT kill an unref'd child, so
							// unref must run BEFORE this scope closes. Reversed, the child dies
							// with the scope and nothing outlives the process.
							// `unref` answers with the effect that would re-reference the child. Nothing here wants it.
							yield* Effect.asVoid(handle.unref);
							return handle.pid;
						}),
					),
				);
			}, veiled),
		);

	/**
	 * Starts `command`, reports a failure that comes at once, and otherwise leaves the child running: {@link Run.detach}
	 * for a caller that must know the child did not fail straight away, such as one that opens a browser.
	 *
	 * @remarks
	 * The child is watched for {@link RunDetachSettledOptions.settle}, and whichever comes first decides:
	 *
	 * - it exits zero: `Option.none()`. It did its work, and there is no process left to name;
	 * - it exits non-zero, or a signal ends it: {@link CommandFailedError} of kind `"nonZero"` (with `exitCode`) or
	 *   `"signaled"` (with `signal`);
	 * - the window passes: `Option.some(pid)`. The child runs on, and how it ends later is not reported.
	 *
	 * A process that never starts is kind `"spawn"`. Still running is not proof that the child works; ask it, where it
	 * can answer.
	 *
	 * The child is unref'd as soon as it starts, so neither this effect's end nor the program's ends it, and an
	 * interruption during the window leaves it running too.
	 *
	 * **Nothing the child writes is read or reported.** A `stdin`, `stdout` or `stderr` the command leaves unset is
	 * `"ignore"`, exactly as {@link Run.detach} has it. To keep the output, set `stdout` and `stderr` to the descriptor of
	 * an open file.
	 *
	 * **The error holds the command's arguments**, exactly as {@link Run.detach}'s does: pass a sensitive one as a
	 * `Redacted`.
	 *
	 * @example
	 * ```ts
	 * import { Run } from "@effected/commands";
	 * import { Effect, Redacted } from "effect";
	 * import { ChildProcess } from "effect/process";
	 *
	 * const open = (url: string) =>
	 *   Run.detachSettled(ChildProcess.make("xdg-open", [Redacted.make(url)]), { settle: "3 seconds" }).pipe(
	 *     Effect.catchTag("CommandFailedError", (error) => Effect.logWarning(`no browser was opened (${error.kind})`)),
	 *   );
	 * ```
	 */
	static readonly detachSettled: (
		command: ChildProcess.Command,
		options: RunDetachSettledOptions,
	) => Effect.Effect<
		Option.Option<ChildProcessSpawner.ProcessId>,
		RunDetachSettledError,
		ChildProcessSpawner.ChildProcessSpawner
	> = SpanVeil.unveiled(
		Effect.fn("effected.commands.Run.detachSettled")(function* (
			command: ChildProcess.Command,
			options: RunDetachSettledOptions,
		) {
			yield* annotate(command);
			const [pid, status] = yield* classifySpawn(
				command,
				Effect.scoped(
					Effect.gen(function* () {
						const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
						const handle = yield* spawner.spawn(ignoringUnset(command, UNREAD));
						// At once, not when the window passes: the Node backend ends what is left of a referenced child's process
						// group when the scope closes, even after a clean exit, and that can be what the child was run to start.
						yield* Effect.asVoid(handle.unref);
						return [handle.pid, yield* Effect.timeoutOption(handle.exitStatus, options.settle)] as const;
					}),
				),
			);
			if (Option.isNone(status)) return Option.some(pid);
			const failure = exitError(command, status.value, undefined);
			return failure === undefined ? Option.none() : yield* Effect.fail(failure);
		}, veiled),
	);

	/**
	 * Adds environment variables to a command WITHOUT losing the parent
	 * environment: merges `env` over any existing command environment (new values
	 * win, matching core's `ChildProcess.setEnv`) and sets `extendEnv: true`.
	 *
	 * @remarks
	 * This combinator exists because of a core trap: `ChildProcess.setEnv` merges
	 * into `options.env` but never sets `extendEnv`, and the Node spawner resolves
	 * the child environment as `extendEnv ? { ...process.env, ...env } : env` — so
	 * a command built with bare `setEnv({ SOME_VAR: x })` spawns a child whose
	 * ENTIRE environment is that one variable: no `PATH`, no `HOME`. The failure is
	 * silent at the type level and surfaces as "spawned tool cannot find its own
	 * binary" at runtime.
	 *
	 * Deliberately forces `extendEnv: true` even where construction set it `false`
	 * — inheriting the parent environment is this combinator's entire purpose. A
	 * caller who wants a hermetic environment uses core's `setEnv` or construction
	 * options (`ChildProcess.make(cmd, args, { env, extendEnv: false })`) directly.
	 *
	 * For a pipeline, applies to every command in the pipeline (mirroring core's
	 * `setEnv`), preserving the pipe's own options. Composes core's public
	 * vocabulary (`ChildProcess.make`, `ChildProcess.pipeTo`) — it re-declares
	 * nothing.
	 */
	static readonly extendEnv: {
		(env: Record<string, string | Redacted.Redacted<string>>): (self: ChildProcess.Command) => ChildProcess.Command;
		(self: ChildProcess.Command, env: Record<string, string | Redacted.Redacted<string>>): ChildProcess.Command;
	} = Fn.dual(
		2,
		(self: ChildProcess.Command, env: Record<string, string | Redacted.Redacted<string>>): ChildProcess.Command => {
			if (ChildProcess.isStandardCommand(self)) {
				const merged = self.options.env === undefined ? env : { ...self.options.env, ...env };
				return ChildProcess.make(self.command, self.args, { ...self.options, env: merged, extendEnv: true });
			}
			return ChildProcess.pipeTo(Run.extendEnv(self.left, env), Run.extendEnv(self.right, env), self.options);
		},
	);

	/**
	 * Sets how a command is killed when its scope closes — a {@link RunOptions.timeout}
	 * expiring, an interruption — merging `kill` over the command's own
	 * `killSignal` / `forceKillAfter`.
	 *
	 * @remarks
	 * Core defaults a kill to `SIGTERM` with **no** `SIGKILL` follow-up: the
	 * platform then waits for the child to exit with no time limit, so a tool
	 * that ignores `SIGTERM` holds the run past its timeout indefinitely. Set
	 * `forceKillAfter` to bound that wait — the spawner sends `SIGKILL` once it
	 * elapses, timed on native time rather than the Effect `Clock` — and
	 * `killSignal` to change the first signal:
	 * `Run.collect(Run.setKillOptions(command, { forceKillAfter: "2 seconds" }), { timeout: "30 seconds" })`.
	 *
	 * For a run, {@link RunOptions.killGrace} is the bound that a `TestClock`
	 * drives and that reports whether `SIGKILL` was needed; it uses
	 * `killSignal` as its first signal and leaves a command's own
	 * `forceKillAfter` to the scope's release. A command's own
	 * `forceKillAfter` also stands in for the default grace under a timeout,
	 * so it alone bounds that stop. `forceKillAfter` remains the
	 * bound for a child spawned any other way.
	 *
	 * Works on any command, `ResolvedTool.command`'s included, so nobody has to
	 * rebuild a `StandardCommand` from its fields to change these two. A field
	 * `kill` leaves unset keeps the command's own value. For a pipeline, applies
	 * to every command in it, preserving the pipe's own options.
	 */
	static readonly setKillOptions: {
		(kill: ChildProcess.KillOptions): (self: ChildProcess.Command) => ChildProcess.Command;
		(self: ChildProcess.Command, kill: ChildProcess.KillOptions): ChildProcess.Command;
	} = Fn.dual(2, (self: ChildProcess.Command, kill: ChildProcess.KillOptions): ChildProcess.Command => {
		if (ChildProcess.isStandardCommand(self)) {
			return ChildProcess.make(self.command, self.args, {
				...self.options,
				...(kill.killSignal === undefined ? {} : { killSignal: kill.killSignal }),
				...(kill.forceKillAfter === undefined ? {} : { forceKillAfter: kill.forceKillAfter }),
			});
		}
		return ChildProcess.pipeTo(Run.setKillOptions(self.left, kill), Run.setKillOptions(self.right, kill), self.options);
	});

	// Annotated: the module-local const must stay (used by collectRaw and exported).
	/** Default ceiling on captured bytes per stream. See {@link DEFAULT_MAX_OUTPUT_BYTES}. */
	static readonly DEFAULT_MAX_OUTPUT_BYTES: number = DEFAULT_MAX_OUTPUT_BYTES;

	// Annotated: the module-local const must stay (used by drain and exported).
	/** Default kill grace of a run with a timeout. See {@link DEFAULT_KILL_GRACE}. */
	static readonly DEFAULT_KILL_GRACE: Duration.Input = DEFAULT_KILL_GRACE;

	// Annotated: REDACTED is imported from Redaction and stays a shared module value.
	/** The placeholder written in place of a redacted secret. See {@link REDACTED}. */
	static readonly REDACTED: "***" = REDACTED;
}
