// What this package's resolver-facing errors and spans need to know about a failure that may carry a child process's
// output, without importing `@effected/commands`: `Manifest.ts` and the error modules are vocabulary, which the tier
// guardrail (`__test__/reachability.test.ts`) bars from reaching the subprocess runner. So a command error is
// recognised by its `_tag`, never by `instanceof`, which also covers a second resolved copy of `commands`.

import * as CauseMessage from "@effected/telemetry/CauseMessage";

/** How many links of a cause chain a walk here reads, so a cyclic chain cannot spin. */
export const CAUSE_DEPTH = 8;

/** Characters of withheld text a `messageWithOutput()` renders, from the tail, as `@effected/commands`' errors do. */
const MAX_OUTPUT_TAIL_CHARS = 2000;

/**
 * The last 2000 characters of `text`, trimmed, with a note of how many were cut from the head: tools write warnings
 * first and the real error last. The same rendering as `CommandFailedError.messageWithOutput()`.
 */
export const tail = (text: string): string => {
	const trimmed = text.trim();
	if (trimmed.length <= MAX_OUTPUT_TAIL_CHARS) return trimmed;
	return `...[${trimmed.length - MAX_OUTPUT_TAIL_CHARS} chars truncated from head]...\n${trimmed.slice(-MAX_OUTPUT_TAIL_CHARS)}`;
};

/** `property` of `value`, or `undefined` when it has none or reading it throws (a getter or a proxy trap). */
export const read = (value: unknown, property: string): unknown => {
	if ((typeof value !== "object" && typeof value !== "function") || value === null) return undefined;
	try {
		return (value as Record<string, unknown>)[property];
	} catch {
		return undefined;
	}
};

/** The `_tag`s of `@effected/commands`' two errors, each of which holds the child's captured streams. */
const COMMAND_TAGS: ReadonlySet<unknown> = new Set(["CommandFailedError", "CommandOutputError"]);

/** Whether `value` is one of `@effected/commands`' errors, by its tag. */
export const isCommandError = (value: unknown): boolean => COMMAND_TAGS.has(read(value, "_tag"));

/**
 * What a span may see in place of a command error: its tag, kind, command, redacted arguments, exit code, signal and
 * escalation, with no captured stream. The message is rendered from those fields alone.
 */
class CommandErrorStandIn extends Error {
	readonly _tag: string;
	readonly kind: string | undefined;
	readonly command: string | undefined;
	readonly args: ReadonlyArray<string>;
	readonly exitCode: number | undefined;
	readonly signal: string | undefined;
	readonly escalated: boolean | undefined;

	constructor(error: unknown) {
		const tag = String(read(error, "_tag"));
		const kind = stringAt(error, "kind");
		const command = stringAt(error, "command");
		const rawArgs = read(error, "args");
		const args = Array.isArray(rawArgs) ? rawArgs.filter((arg): arg is string => typeof arg === "string") : [];
		const exitCode = read(error, "exitCode");
		const escalated = read(error, "escalated");
		const fields = {
			exitCode: typeof exitCode === "number" ? exitCode : undefined,
			signal: stringAt(error, "signal"),
			escalated: typeof escalated === "boolean" ? escalated : undefined,
		};
		const rendered = args.length > 0 ? `${command ?? "a command"} ${args.join(" ")}` : (command ?? "a command");
		const parts = [`${tag}: command "${rendered}" failed`];
		if (kind !== undefined) parts.push(`(${kind})`);
		if (fields.exitCode !== undefined) parts.push(`(exit ${fields.exitCode})`);
		if (fields.signal !== undefined) parts.push(`(${fields.signal})`);
		super(`${parts.join(" ")}; its output is withheld from this span`);
		this.name = tag;
		this._tag = tag;
		this.kind = kind;
		this.command = command;
		this.args = args;
		this.exitCode = fields.exitCode;
		this.signal = fields.signal;
		this.escalated = fields.escalated;
		// A spawn's cause (the platform failure) and an overflow's (the byte limit) hold nothing the child wrote, as
		// `OutputVeil.commandStandIn` keeps them; every other cause can quote a stream and is dropped.
		const cause = read(error, "cause");
		if ((kind === "spawn" || kind === "tooLarge") && cause !== undefined) this.cause = cause;
	}
}

const stringAt = (value: unknown, property: string): string | undefined => {
	const found = read(value, property);
	return typeof found === "string" ? found : undefined;
};

/**
 * The failure a span may see in place of a command error (recognised by its `_tag`): a new error of the same tag,
 * kind, command, redacted arguments, exit code and signal with no captured stream, mirroring
 * `OutputVeil.commandStandIn`. Any other value as it is.
 */
export const commandStandIn = (error: unknown): unknown =>
	isCommandError(error) && !(error instanceof CommandErrorStandIn) ? new CommandErrorStandIn(error) : error;

/**
 * The text a `messageWithOutput()` renders for a withheld cause: every message along its chain, with the output of the
 * first link that renders its own (a command error's or a nested assembly error's `messageWithOutput()`) after it.
 */
export const withheldText = (cause: unknown): string | undefined => {
	const messages = CauseMessage.fromUnknown(cause);
	let node = cause;
	for (let depth = 0; depth < CAUSE_DEPTH && node !== undefined && node !== null; depth++) {
		const output = outputOf(node);
		if (output !== undefined) return messages === undefined ? output.replace(/^:\n/, "") : `${messages}${output}`;
		node = read(node, "cause");
	}
	return messages;
};

/**
 * What `node`'s own `messageWithOutput()` adds after its `message` (`:\n` and the output), or `undefined` when it has
 * no such renderer, it throws, or it adds nothing.
 */
const outputOf = (node: unknown): string | undefined => {
	const render = read(node, "messageWithOutput");
	const own = read(node, "message");
	if (typeof render !== "function" || typeof own !== "string") return undefined;
	try {
		const text: unknown = render.call(node);
		if (typeof text !== "string" || text.length === own.length) return undefined;
		return text.startsWith(own) ? text.slice(own.length) : `:\n${text}`;
	} catch {
		return undefined;
	}
};
