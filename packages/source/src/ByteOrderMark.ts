/**
 * The UTF-8 byte-order mark: U+FEFF at the start of a string, `EF BB BF` at the start of bytes.
 *
 * Only the first such character or byte run is a mark. A second U+FEFF after it, or one anywhere else, is content and
 * is never removed.
 *
 * No other mark is known. UTF-16 LE (`FF FE`), UTF-16 BE (`FE FF`), UTF-32 LE (`FF FE 00 00`) and UTF-32 BE
 * (`00 00 FE FF`) answer `false` and are returned untouched.
 *
 * @packageDocumentation
 */

// `ignoreBOM` leaves the mark in the decoded text, for `split` to report and remove.
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true });

/**
 * Options for {@link ByteOrderMark.restore}. A {@link ByteOrderMark.Split} satisfies it.
 *
 * @public
 */
export interface RestoreOptions {
	/** Whether to put a mark in front. */
	readonly bom: boolean;
}

/**
 * A text taken apart by {@link ByteOrderMark.split} or {@link ByteOrderMark.splitBytes}.
 *
 * @public
 */
export interface Split {
	/** Whether the text started with a mark. */
	readonly bom: boolean;
	/** The text after the mark. */
	readonly text: string;
}

/**
 * How many bytes the mark takes in UTF-8.
 *
 * @public
 */
export const BYTE_LENGTH = 3;

/**
 * Whether `text` starts with the mark.
 *
 * @public
 */
export function detect(text: string): boolean {
	return text.charCodeAt(0) === 0xfeff;
}

/**
 * Whether `bytes` start with the mark.
 *
 * @public
 */
export function detectBytes(bytes: Uint8Array): boolean {
	return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

/**
 * `text` without its mark, or `text` itself when it has none.
 *
 * @public
 */
export function strip(text: string): string {
	return detect(text) ? text.slice(1) : text;
}

/**
 * `bytes` without their mark, as a view of the same memory and not a copy, or `bytes` itself when there is none.
 *
 * @public
 */
export function stripBytes(bytes: Uint8Array): Uint8Array {
	return detectBytes(bytes) ? bytes.subarray(BYTE_LENGTH) : bytes;
}

/**
 * Whether `text` started with the mark, and what follows it. {@link ByteOrderMark.restore} undoes this.
 *
 * @public
 */
export function split(text: string): Split {
	return { bom: detect(text), text: strip(text) };
}

/**
 * `bytes` decoded as UTF-8, taken apart as {@link split} takes a text apart. A byte sequence that is
 * not UTF-8 decodes as U+FFFD. Read a file as bytes and split it here: a decoder that drops the mark, such as a
 * default `TextDecoder`, leaves nothing to report.
 *
 * @public
 */
export function splitBytes(bytes: Uint8Array): Split {
	return split(utf8.decode(bytes));
}

/**
 * `text` with a mark in front when `options.bom` is true, and `text` itself otherwise. It does not look at `text`, so the
 * two halves of a {@link split} always give back the original. Pass only a text whose mark was
 * removed: `AtomicFile.readText` in `@effected/files` keeps the mark in its `text`, so
 * {@link split} that text first, or the result has two marks.
 *
 * @public
 */
export function restore(text: string, options: RestoreOptions): string {
	return options.bom ? `\uFEFF${text}` : text;
}
