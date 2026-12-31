// What a word is, for the sentence rules and for `MarkdownProse.Paragraph.words`. Fixed
// patterns rather than `Intl.Segmenter`: the platform's rules split
// `well-known` and `npm/cli`, and they change with its ICU version.

const LETTERS = /[\p{L}\p{M}\p{N}_]+/uy;
/** One mark between two runs of letters: an apostrophe, a hyphen, a path or version mark, or an invisible joiner. */
const JOINER = /(?:['’./#@:+&\u2010\u2011\u00AD\p{Join_Control}-]|(?<=\d),(?=\d))(?=[\p{L}\p{M}\p{N}_])/uy;
/** What stands between two runs of letters in a URL: anything but white space. */
const MARKS = /[^\s\p{L}\p{M}\p{N}_]*/uy;
const FIRST_LETTER = /[\p{L}\p{M}\p{N}_]/gu;

/** Where `pattern` stops matching when it starts at `at`, or `at` when it does not match there. */
const after = (pattern: RegExp, text: string, at: number): number => {
	pattern.lastIndex = at;
	return pattern.test(text) ? pattern.lastIndex : at;
};

/**
 * The end of a URL whose scheme ends at `at`, its last letter before white space, or `at` when no `://` follows. A walk
 * from run to run, so no character is read twice.
 */
const addressEnd = (text: string, at: number): number => {
	if (!text.startsWith("://", at)) return at;
	let end = at;
	for (let from = at + 3; ; from = end) {
		const marks = after(MARKS, text, from);
		const letters = after(LETTERS, text, marks);
		if (letters === marks) return end;
		end = letters;
	}
};

/**
 * The end of the word that starts at `start`, or `start` when none does. A
 * loop, not one pattern with a repeated group: that overflows the stack on a
 * word of millions of joined letters.
 */
export const wordEnd = (text: string, start: number): number => {
	let end = after(LETTERS, text, start);
	if (end === start) return start;
	for (let next = after(JOINER, text, end); next > end; next = after(JOINER, text, end)) {
		end = after(LETTERS, text, next);
	}
	return addressEnd(text, end);
};

/** Whether `text` says anything: a lone `, , .` left by skipped code does not. */
export const hasWord = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

/** A word's place in the text, and whether a code span is part of it. */
export interface WordBounds {
	readonly offset: number;
	readonly length: number;
	readonly code: boolean;
}

/** The words of `text`, in order. `codeSpans` are in order too. */
export const wordBounds = (
	text: string,
	codeSpans: ReadonlyArray<{ readonly offset: number; readonly length: number }>,
): ReadonlyArray<WordBounds> => {
	// A code span joins to the text around it as letters do, so it is read as letters, less any space at its ends.
	const spans: Array<number> = [];
	let letters = "";
	for (const { offset, length } of codeSpans) {
		const value = text.slice(offset, offset + length);
		const code = value.trim();
		if (code === "") continue;
		const start = offset + value.length - value.trimStart().length;
		spans.push(start);
		letters += text.slice(letters.length, start) + "a".repeat(code.length);
	}
	letters += text.slice(letters.length);

	const words: Array<WordBounds> = [];
	let span = 0;
	for (let end = 0; ; ) {
		FIRST_LETTER.lastIndex = end;
		const offset = FIRST_LETTER.exec(letters)?.index;
		if (offset === undefined) return words;
		end = wordEnd(letters, offset);
		if (!hasWord(letters.slice(offset, end))) continue;
		const first = span;
		while ((spans[span] ?? end) < end) span += 1;
		words.push({ offset, length: end - offset, code: span > first });
	}
};
