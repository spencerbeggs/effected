// Reading a thrown value's text without quoting what a child process printed: the guarded property read and the
// output tail `BundlerError` and the build's failure message share.

/** How many links of a cause chain a walk here reads, so a cyclic chain cannot spin. */
export const CAUSE_DEPTH = 8;

/** Characters of withheld text `messageWithOutput()` renders, from the tail, as `@effected/commands`' errors do. */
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
