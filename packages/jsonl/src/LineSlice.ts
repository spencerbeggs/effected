/**
 * One candidate line of a JSONL journal, located in the source by byte.
 *
 * @packageDocumentation
 */

export { LineSlice } from "./internal/lineSlice.js";

/**
 * Where an envelope's line sits in the journal, in UTF-8 bytes.
 *
 * All an envelope keeps of its source line: enough to resume from (`end`) or
 * to go back and read the line again (`offset`). The line's text is not kept —
 * the envelope already holds its decoded payload, and a second copy of every
 * payload as raw JSON would double what a buffered stream holds. Errors keep
 * the full {@link (LineSlice:type)}, because there the text is the evidence.
 *
 * @public
 */
export interface LinePosition {
	/** Byte offset of the line's first content byte. */
	readonly offset: number;
	/**
	 * Byte offset just past the line's terminator — where the next line begins.
	 * Persist this and pass it back as a slice's `cursor` to resume.
	 */
	readonly end: number;
}
