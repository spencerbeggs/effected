import * as PlatformError from "effect/PlatformError";
import * as Redacted from "effect/Redacted";
import * as Redaction from "../Redaction.js";
import { errorCodeField, readField } from "./errorCode.js";

/**
 * What an error may say about a command, and the scrub for the platform's own error about it.
 *
 * @remarks
 * A process that cannot start fails with the platform's error, which repeats the command line as it was given: core's
 * `PlatformError` in its `pathOrDescriptor` and so its message, shell-quoted, and Node's error under it in
 * `spawnargs`. The scrubs of an error's own `args` do not reach there, and a value match over the quoted text would
 * miss a secret holding a quote. So {@link Described.cause} rebuilds the error and never edits it: the command line is
 * this description's own rendering, every other text is scrubbed by value, and what it does not know is left out.
 */
export interface Described {
	/** The executable, or `"a | b"` for a pipeline, with every declared secret in it replaced. */
	readonly command: string;
	/** The arguments, scrubbed by value and then by the flag heuristic. Empty for a pipeline. */
	readonly args: ReadonlyArray<string>;
	/** The platform's error about this command, rebuilt to hold no more than `command` and `args` show. */
	readonly cause: (cause: unknown) => unknown;
}

/** One argument as given; a `Redacted` one is a declared secret. */
export type Argument = string | Redacted.Redacted<string>;

/**
 * Describes a command whose program is `command` and whose arguments an error lists as `args`.
 *
 * @remarks
 * `unlisted` are arguments an error does not list, a pipeline's: a `Redacted` among them is a secret all the same.
 */
export const describe = (
	command: string,
	args: ReadonlyArray<Argument>,
	secrets: ReadonlyArray<Redacted.Redacted<string>> = [],
	unlisted: ReadonlyArray<Argument> = [],
): Described => {
	const program = Redaction.apply(command, secrets);
	// A `Redacted` argument is already a declared secret: its value never enters the described argv.
	const given = args.map((arg) => (Redacted.isRedacted(arg) ? Redaction.REDACTED : arg));
	const safe = Redaction.scrubArgs(Redaction.applyArgs(given, secrets));
	const cause = (error: unknown): unknown => {
		const hidden = [
			...secrets,
			...[...args, ...unlisted].filter((arg) => Redacted.isRedacted(arg)),
			// What the flag heuristic took out of `args`, whole and as the value of an inline `--flag=value`.
			...given.flatMap((arg, index) =>
				arg === safe[index] ? [] : [Redacted.make(arg), Redacted.make(arg.slice(arg.indexOf("=") + 1))],
			),
		];
		const text = (value: string): string => Redaction.apply(value, hidden);
		return PlatformError.isPlatformError(error)
			? platformError(error, [program, ...safe].join(" "), text)
			: thrown(error, text);
	};
	return { command: program, args: safe, cause };
};

/** A `PlatformError` of the same reason, whose command line is `line`. */
const platformError = (
	{ reason }: PlatformError.PlatformError,
	line: string,
	text: (value: string) => string,
): PlatformError.PlatformError => {
	const optional = (value: string | undefined): string | undefined => (value === undefined ? undefined : text(value));
	const shared = {
		module: reason.module,
		method: reason.method,
		description: optional(reason.description),
		...(reason.cause === undefined ? {} : { cause: thrown(reason.cause, text) }),
	};
	if (reason._tag === "BadArgument") return PlatformError.badArgument(shared);
	const at = reason.pathOrDescriptor;
	return PlatformError.systemError({
		...shared,
		_tag: reason._tag,
		syscall: optional(reason.syscall),
		// The spawner's errors name the command there; another module's name a path, such as a missing working directory.
		pathOrDescriptor: typeof at !== "string" ? at : reason.module === "ChildProcess" ? line : text(at),
	});
};

/**
 * `message` without the value Node quotes at the end of one that refuses an argument
 * (`… must be a string without null bytes. Received 'the argument'`): it is escaped, so no value match finds a secret
 * in it.
 */
const withoutQuoted = (message: string, code: string | undefined): string =>
	code === "ERR_INVALID_ARG_VALUE" ? message.replace(/ Received [\s\S]*$/, "") : message;

/**
 * A copy of a thrown error with its message, stack and errno facts (`code`, `errno`, `syscall`, `path`) and none of its
 * other fields, `spawnargs` above all. Text is scrubbed, a value with no text passes, and the class is `Error`'s.
 */
const thrown = (error: unknown, text: (value: string) => string): unknown => {
	if (typeof error === "string") return text(error);
	if (typeof error !== "object" || error === null) return error;
	const textAt = (key: string): string | undefined => {
		const value = readField(error, key);
		return typeof value === "string" ? value : undefined;
	};
	const { code } = errorCodeField(error);
	const said = textAt("message");
	const message =
		said === undefined ? "The platform reported a failure that is not an Error" : text(withoutQuoted(said, code));
	const copy = new Error(message);
	// Neither is enumerable, as on any `Error`, so nothing prints them as fields.
	const hide = (key: "name" | "stack", value: string) =>
		Object.defineProperty(copy, key, { value, writable: true, configurable: true });
	const name = textAt("name");
	if (name !== undefined) hide("name", text(name));
	// The stack repeats the message: around it are the class and the frames.
	const stack = textAt("stack") ?? "";
	const at = said === undefined ? -1 : stack.indexOf(said);
	hide(
		"stack",
		said === undefined || at === -1
			? `${copy.name}: ${message}`
			: `${text(stack.slice(0, at))}${message}${text(stack.slice(at + said.length))}`,
	);
	const errno = readField(error, "errno");
	if (code !== undefined) Object.assign(copy, { code });
	if (typeof errno === "number") Object.assign(copy, { errno });
	for (const key of ["syscall", "path"]) {
		const value = textAt(key);
		if (value !== undefined) Object.assign(copy, { [key]: text(value) });
	}
	return copy;
};
