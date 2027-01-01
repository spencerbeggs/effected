// The two command errors, and the stand-in a span ends with in place of one.

import * as PlatformError from "effect/PlatformError";
import type { ChildProcess } from "effect/process";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import type { CommandOutput } from "../Run.js";
import { describeCommand, safeText } from "./describeCommand.js";

/** Characters of captured output `messageWithOutput` renders, from the tail. */
const MAX_OUTPUT_TAIL_CHARS = 2000;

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

/** A {@link CommandFailedError} typed by the literal `kind` it was built with. */
export const failedOf = <K extends CommandFailedError["kind"]>(
	fields: ConstructorParameters<typeof CommandFailedError>[0] & { readonly kind: K },
): CommandFailedErrorOf<K> => new CommandFailedError(fields) as CommandFailedErrorOf<K>;

/** A {@link CommandOutputError} typed by the literal `kind` it was built with. */
export const outputOf = <K extends CommandOutputError["kind"]>(
	fields: ConstructorParameters<typeof CommandOutputError>[0] & { readonly kind: K },
): CommandOutputErrorOf<K> => new CommandOutputError(fields) as CommandOutputErrorOf<K>;

/**
 * The failure a span ends with in place of `error`: a command error of the same `_tag`, `kind`, command, redacted
 * arguments, exit code and signal, with no captured stream and no `cause` that could quote one.
 *
 * @remarks
 * Every span of `Run`, `RunOnce.run` and `ToolDiscovery` ends with it, and `OutputVeil` publishes it. A spawn's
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
