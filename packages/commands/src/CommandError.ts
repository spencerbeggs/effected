/**
 * The two ways a command can fail, and the functions that build the first.
 *
 * @remarks
 * {@link CommandError.CommandFailedError} says the command did not run or did not succeed, and
 * {@link CommandError.CommandOutputError} that it ran and its output could not be used. The members of `Run` and
 * `RunOnce.commandSync` raise them.
 *
 * @packageDocumentation
 */

import type * as PlatformError from "effect/PlatformError";
import type { ChildProcess } from "effect/process";
import type * as Redacted from "effect/Redacted";
import type { CommandFailedErrorOf } from "./internal/commandError.js";
import { failedOf } from "./internal/commandError.js";
import { describeCommand, safeText } from "./internal/describeCommand.js";
import type * as Run from "./Run.js";

export type { CommandFailedErrorOf, CommandOutputErrorOf } from "./internal/commandError.js";
export { CommandFailedError, CommandOutputError } from "./internal/commandError.js";

/**
 * The {@link CommandError.CommandFailedError} of a process that ran and exited non-zero.
 *
 * @public
 */
export const nonZero = (
	command: ChildProcess.Command,
	output: Run.CommandOutput,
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

/**
 * The {@link CommandError.CommandFailedError} of a process that never started. `cause` is stored as a copy, scrubbed as `args` is.
 *
 * @public
 */
export const spawn = (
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
 * The {@link CommandError.CommandFailedError} of a process that ran and was ended by a signal the run did not send.
 *
 * @remarks
 * `ended` carries the signal and both captured streams; the streams are redacted with `secrets` here.
 *
 * @public
 */
export const signaled = (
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
 * The {@link CommandError.CommandFailedError} of a child stopped because a caller-supplied ceiling elapsed.
 *
 * @remarks
 * `ended` is how the stopped child ended, as far as it could be read: its exit code or the signal that ended it,
 * and whether it needed `SIGKILL`. None of the child's output is carried, so neither the error nor its message
 * repeats what the child wrote.
 *
 * @public
 */
export const timedOut = (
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
