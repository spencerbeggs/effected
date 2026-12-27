/**
 * The UTF-8 byte-order mark, over decoded text and over bytes.
 *
 * @packageDocumentation
 */

// `ignoreBOM` leaves the mark in the decoded text, for `split` to report and remove.
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true });

/**
 * A text taken apart by {@link ByteOrderMark.split} or {@link ByteOrderMark.splitBytes}.
 *
 * @public
 */
export interface ByteOrderMarkSplit {
	/** Whether the text started with a mark. */
	readonly bom: boolean;
	/** The text after the mark. */
	readonly text: string;
}

/**
 * The UTF-8 byte-order mark: U+FEFF at the start of a string, `EF BB BF` at the start of bytes.
 *
 * Only the first such character or byte run is a mark. A second U+FEFF after it, or one anywhere else, is content and
 * is never removed.
 *
 * No other mark is known. UTF-16 LE (`FF FE`), UTF-16 BE (`FE FF`), UTF-32 LE (`FF FE 00 00`) and UTF-32 BE
 * (`00 00 FE FF`) answer `false` and are returned untouched.
 *
 * @public
 */
export class ByteOrderMark {
	/** How many bytes the mark takes in UTF-8. */
	static readonly byteLength = 3;

	private constructor() {}

	/** Whether `text` starts with the mark. */
	static detect(text: string): boolean {
		return text.charCodeAt(0) === 0xfeff;
	}

	/** Whether `bytes` start with the mark. */
	static detectBytes(bytes: Uint8Array): boolean {
		return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
	}

	/** `text` without its mark, or `text` itself when it has none. */
	static strip(text: string): string {
		return ByteOrderMark.detect(text) ? text.slice(1) : text;
	}

	/** `bytes` without their mark, as a view of the same memory and not a copy, or `bytes` itself when there is none. */
	static stripBytes(bytes: Uint8Array): Uint8Array {
		return ByteOrderMark.detectBytes(bytes) ? bytes.subarray(ByteOrderMark.byteLength) : bytes;
	}

	/** Whether `text` started with the mark, and what follows it. {@link ByteOrderMark.restore} undoes this. */
	static split(text: string): ByteOrderMarkSplit {
		return { bom: ByteOrderMark.detect(text), text: ByteOrderMark.strip(text) };
	}

	/**
	 * `bytes` decoded as UTF-8, taken apart as {@link ByteOrderMark.split} takes a text apart. A byte sequence that is
	 * not UTF-8 decodes as U+FFFD. Read a file as bytes and split it here: a decoder that drops the mark, such as a
	 * default `TextDecoder`, leaves nothing to report.
	 */
	static splitBytes(bytes: Uint8Array): ByteOrderMarkSplit {
		return ByteOrderMark.split(utf8.decode(bytes));
	}

	/**
	 * `text` with a mark in front when `bom` is true, and `text` itself otherwise. It does not look at `text`, so the
	 * two halves of a {@link ByteOrderMark.split} always give back the original. Pass only a text whose mark was
	 * removed: `AtomicFile.readText` in `@effected/files` keeps the mark in its `text`, so
	 * {@link ByteOrderMark.split} that text first, or the result has two marks.
	 */
	static restore(text: string, bom: boolean): string {
		return bom ? `\uFEFF${text}` : text;
	}
}
