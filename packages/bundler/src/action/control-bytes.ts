/**
 * Whether `code` is a C0 control other than tab, LF and CR, or DEL: what makes a text tool refuse a file.
 *
 * @remarks
 * It reads a UTF-8 byte and a UTF-16 code unit alike: every multi-byte UTF-8 sequence uses bytes at `0x80` and above,
 * and every surrogate is far past `0x7f`.
 */
export const isControlByte = (code: number): boolean =>
	code === 0x7f || (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d);

/** A code below `0x100` as a `\xNN` escape. NUL is `\x00` and never `\0`, which a following digit would change. */
export const hexEscape = (code: number): string => `\\x${code.toString(16).padStart(2, "0")}`;
