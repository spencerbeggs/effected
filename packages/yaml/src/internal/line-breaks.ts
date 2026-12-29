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

/**
 * True when the `-` at `pos` belongs to a `---` document-start marker. The
 * marker opens a document at the top level, so a block scalar after it has
 * the root's parent indent, 0. Taking its last `-` for a sequence entry put
 * the parent at column 2: `---\n>1\n #:a` decoded to `""` where `>1\n #:a`
 * decodes to `"#:a\n"`, and inserting the marker (`document-start`'s fix)
 * changed the value.
 */
export function isDocumentStartDash(text: string, pos: number): boolean {
	let lineStart = pos;
	while (lineStart > 0 && text[lineStart - 1] !== "\n" && text[lineStart - 1] !== "\r") {
		lineStart--;
	}
	if (pos - lineStart > 2 || !text.startsWith("---", lineStart)) return false;
	const after = text[lineStart + 3];
	return after === undefined || after === " " || after === "\t" || after === "\n" || after === "\r";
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
