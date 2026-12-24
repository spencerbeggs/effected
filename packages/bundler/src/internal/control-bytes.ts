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

/** How many offsets a control-byte warning names, and how many of them it quotes. */
const MAX_OFFSETS = 10;
const MAX_EXCERPTS = 3;
/** How many bytes of context an excerpt takes on each side of the byte. */
const EXCERPT_RADIUS = 32;

/** A control's name for a message: `NUL`, else `U+001B` and the like. */
const controlName = (byte: number): string =>
	byte === 0 ? "NUL" : `U+${byte.toString(16).toUpperCase().padStart(4, "0")}`;

/** Every C0 control and DEL in `text` written as a visible escape, so an excerpt is one printable line. */
const visible = (text: string): string =>
	text.replace(
		// biome-ignore lint/suspicious/noControlCharactersInRegex: the controls are what it makes visible
		/[\u0000-\u001f\u007f]/g,
		(char) => hexEscape(char.charCodeAt(0)),
	);

/**
 * The text around the byte at `offset`, cut on UTF-8 character boundaries. A C0 byte is never part of a multi-byte
 * sequence, so the offset itself is always a boundary.
 */
const excerpt = (bytes: Uint8Array, offset: number): string => {
	const isContinuation = (at: number): boolean => ((bytes[at] ?? 0) & 0xc0) === 0x80;
	let start = Math.max(0, offset - EXCERPT_RADIUS);
	while (start < offset && isContinuation(start)) start++;
	let end = Math.min(bytes.length, offset + EXCERPT_RADIUS + 1);
	while (end < bytes.length && isContinuation(end)) end++;
	return visible(new TextDecoder().decode(bytes.subarray(start, end)));
};

/** What {@link describeControlBytes} found, as the two parts of a message. */
export interface ControlBytes {
	/** How many, such as `3 raw control bytes`. */
	readonly count: string;
	/** Where the first of them are, with the text around some, and how many more there are. */
	readonly where: string;
}

/** The raw control bytes in a file, or `undefined` when it holds none. */
export const describeControlBytes = (bytes: Uint8Array): ControlBytes | undefined => {
	// One pass: every offset counted, the first MAX_OFFSETS described with their 1-based line and byte column.
	const listed: Array<string> = [];
	let found = 0;
	let line = 1;
	let lineStart = 0;
	for (let at = 0; at < bytes.length; at++) {
		const byte = bytes[at] ?? 0x20;
		if (byte === 0x0a) {
			line++;
			lineStart = at + 1;
		} else if (isControlByte(byte)) {
			if (found < MAX_OFFSETS) {
				const where = `${controlName(byte)} at byte ${at} (line ${line}, column ${at - lineStart + 1})`;
				listed.push(found < MAX_EXCERPTS ? `${where} in "${excerpt(bytes, at)}"` : where);
			}
			found++;
		}
	}
	if (found === 0) return undefined;
	const more = found > MAX_OFFSETS ? `; and ${found - MAX_OFFSETS} more` : "";
	return {
		count: `${found} raw control byte${found === 1 ? "" : "s"}`,
		where: `${listed.join("; ")}${more}`,
	};
};
