/**
 * The line ending of a whole document. A break is CRLF, LF or a bare CR; a CRLF pair is one break, never a CR and an
 * LF. U+2028 and U+2029 are not breaks.
 *
 * A document's ending is its most common break. A tie goes to LF, then CRLF. A document with no break is LF.
 *
 * To rewrite part of a document and keep its ending, take {@link LineEnding.detect} of the original and pass the new
 * text through {@link LineEnding.apply}. To compare two texts whatever their endings, {@link LineEnding.normalize}
 * both.
 *
 * @packageDocumentation
 */

/**
 * A line ending a document can be written with.
 *
 * @public
 */
export type DocumentLineEnding = "\n" | "\r\n" | "\r";

// `\r\n` first, so a CRLF pair is one break and never a CR and an LF.
const lineBreak = /\r\n?|\n/g;

/**
 * The most common break in `text`: a tie goes to LF, then CRLF, and a text with no break is LF.
 *
 * @public
 */
export function detect(text: string): DocumentLineEnding {
	let lf = 0;
	let crlf = 0;
	let cr = 0;
	for (const [found] of text.matchAll(lineBreak)) {
		if (found === "\n") lf++;
		else if (found === "\r") cr++;
		else crlf++;
	}
	if (lf >= crlf && lf >= cr) return "\n";
	return crlf >= cr ? "\r\n" : "\r";
}

/**
 * `text` with every break as `\n`.
 *
 * @public
 */
export function normalize(text: string): string {
	return apply(text, "\n");
}

/**
 * `text` with every break as `ending`.
 *
 * @public
 */
export function apply(text: string, ending: DocumentLineEnding): string {
	return text.replace(lineBreak, ending);
}
