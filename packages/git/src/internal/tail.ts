/** Characters of captured output a `messageWithOutput` renders, from the tail. */
const MAX_OUTPUT_TAIL_CHARS = 2000;

/**
 * The last 2000 characters of `text`, trimmed, with a note of how many were cut from the head: the shape
 * `@effected/commands`' `CommandFailedError.messageWithOutput` renders, so a git failure reads the same in a log.
 */
export const tail = (text: string): string => {
	const trimmed = text.trim();
	if (trimmed.length <= MAX_OUTPUT_TAIL_CHARS) return trimmed;
	return `...[${trimmed.length - MAX_OUTPUT_TAIL_CHARS} chars truncated from head]...\n${trimmed.slice(-MAX_OUTPUT_TAIL_CHARS)}`;
};
