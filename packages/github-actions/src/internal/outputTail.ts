/** Characters of captured output `messageWithOutput` renders, from the tail. */
const MAX_OUTPUT_TAIL_CHARS = 2000;

/**
 * `message`, then `:\n` and the last 2000 characters of `output` when it holds text; `message` alone otherwise. The
 * shape of `@effected/commands`' `messageWithOutput`, shared by every error here that keeps a tool's output on a
 * field: tools write warnings first and the real error last, so the tail is the part worth keeping.
 */
export const withOutputTail = (message: string, output: string | undefined): string => {
	const trimmed = output?.trim() ?? "";
	if (trimmed === "") return message;
	const tail =
		trimmed.length <= MAX_OUTPUT_TAIL_CHARS
			? trimmed
			: `...[${trimmed.length - MAX_OUTPUT_TAIL_CHARS} chars truncated from head]...\n${trimmed.slice(-MAX_OUTPUT_TAIL_CHARS)}`;
	return `${message}:\n${tail}`;
};
