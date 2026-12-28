import * as PlatformError from "effect/PlatformError";
import type { ChildProcess } from "effect/process";

/** The programs `command` runs, without their arguments. */
const programs = (command: ChildProcess.Command): string =>
	command._tag === "StandardCommand" ? command.command : `${programs(command.left)} | ${programs(command.right)}`;

/**
 * A spawner's failure for `command`, saying no more of the command than the step's `$ …` line does. The spawner quotes
 * the whole command line into its own, and Node's error under it holds every argument as `spawnargs`.
 *
 * @remarks
 * The tag, module, method and errno code a caller branches on are kept, and the signal that ended a child. A failure of
 * another module is the command's own input stream failing, and passes as it is: it says nothing of the command line.
 *
 * @param line - the command line as the `$ …` line shows it.
 * @param display - the caller's text for that line, when it gave one; the cause then names it and not the program.
 */
export const commandFailure = (
	error: PlatformError.PlatformError,
	command: ChildProcess.Command,
	line: string,
	display: string | undefined,
): PlatformError.PlatformError => {
	const { reason } = error;
	// A `BadArgument` is the spawner's own refusal of an argument, which it names by its place.
	if (reason._tag === "BadArgument" || reason.module !== "ChildProcess") return error;
	const { module, method } = reason;
	const { code, errno, message } = (reason.cause ?? {}) as Partial<NodeJS.ErrnoException>;
	// Node writes `spawn <program>` here.
	const syscall = reason.syscall?.split(" ", 1)[0];
	// An exit with no errno is a signal's, and this text names the signal; no other text of the spawner's is kept.
	const signalled = method === "exitCode" && code === undefined ? (reason.description ?? message) : undefined;
	const cause = new Error(signalled ?? `"${display ?? programs(command)}" failed (${code ?? reason._tag})`);
	return PlatformError.systemError({
		_tag: reason._tag,
		module,
		method,
		pathOrDescriptor: line,
		...(syscall === undefined ? {} : { syscall }),
		...(signalled === undefined ? {} : { description: signalled }),
		cause: Object.assign(cause, code === undefined ? {} : { code, errno }),
	});
};
