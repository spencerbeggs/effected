// Line-break normalization at the engine boundary.
//
// YAML 1.2 §5.4 makes `b-break` three spellings: `\r\n`, `\r` and `\n`. The
// vendored engine was written against `\n` and `\r\n` and read a bare `\r`
// as ordinary content almost everywhere: `"- x\r- y"` composed to one plain
// scalar and `"a: 1\r..."` to `{ a: "1 ..." }`. Rather than teach every scan
// in the lexer, CST parser and composer a third spelling, each engine entry
// point maps a bare `\r` to `\n` before it scans. The mapping is one code
// unit for one code unit, so every offset, length and column the engine
// reports is unchanged, and `\r\n` is left alone (the engine already treats
// it exactly as `\n`). Content is unaffected too: §5.4 normalizes every line
// break inside a scalar to `\n` anyway.
//
// Anything that hands SOURCE TEXT back to a caller (token `text`, verbatim
// regions of formatted output) slices the caller's original string, never
// this normalized one, so byte fidelity is kept.

const BARE_CR = /\r(?!\n)/g;

/**
 * `text` with every bare `\r` (one not followed by `\n`) replaced by `\n`.
 * Returns `text` itself when it holds no `\r`, so the common case allocates
 * nothing and reference-keyed caches downstream keep hitting.
 *
 * @internal
 */
export const normalizeLineBreaks = (text: string): string =>
	text.indexOf("\r") === -1 ? text : text.replace(BARE_CR, "\n");

/** A text with `\n` as its only line break, and where its offsets are in the text it was made from. */
export interface LfTwin {
	readonly text: string;
	/** The part of the twin a part of the source holds whole: a `\r\n` that the part cuts is not in it. */
	readonly spanIn: (start: number, end: number) => { readonly start: number; readonly end: number };
	/** The offset in the source of one in the twin: ahead of a `\r\n` where the twin has it ahead of the `\n`. */
	readonly offsetIn: (offset: number) => number;
}

/**
 * `text` with every line break as `\n`. Edits computed on the twin leave the
 * breaks of the source as they are, except for those they write or remove.
 */
export function lfTwin(text: string): LfTwin {
	const pairs = Array.from(text.matchAll(/\r\n/g), ({ index }) => index);
	/** How many pairs start before `offset`, with the pair at `i` placed `i * shift` ahead of where it is. */
	const pairsBefore = (offset: number, shift: 0 | 1): number => {
		let low = 0;
		let high = pairs.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if ((pairs[middle] as number) - middle * shift < offset) low = middle + 1;
			else high = middle;
		}
		return low;
	};
	return {
		text: normalizeLineBreaks(text).replaceAll("\r\n", "\n"),
		spanIn: (start, end) => {
			const before = pairsBefore(start, 0);
			const cuts = before > 0 && pairs[before - 1] === start - 1;
			return { start: start - before + (cuts ? 1 : 0), end: end - pairsBefore(end, 0) };
		},
		offsetIn: (offset) => offset + pairsBefore(offset, 1),
	};
}

/**
 * The column of the block mapping that the key ending at `colonPos` belongs to:
 * where the key starts, or its anchor or tag. The key may stand behind any run
 * of compact indicators on its line (`- - k:`, `? - k:`, `: k:`), and the
 * mapping starts past them. A `:` that opens its line is an explicit entry's
 * own, and stands at the mapping's column itself.
 *
 * This is the parent indentation of a block scalar on that line, from which an
 * indentation indicator (`|2`) counts.
 */
export function keyColumn(text: string, colonPos: number): number {
	let lineStart = colonPos;
	while (lineStart > 0 && text[lineStart - 1] !== "\n" && text[lineStart - 1] !== "\r") lineStart--;
	const isSpace = (ch: string | undefined): boolean => ch === " " || ch === "\t";
	let pos = lineStart;
	for (;;) {
		while (pos < colonPos && isSpace(text[pos])) pos++;
		const ch = text[pos];
		const compact = pos < colonPos && (ch === "-" || ch === "?" || ch === ":") && isSpace(text[pos + 1]);
		if (!compact) return pos - lineStart;
		pos++;
	}
}
