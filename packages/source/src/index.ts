/**
 * Source-text positions as plain values, with no dependencies and no IO.
 *
 * {@link LineIndex} is a line table over one text: offset to zero-based
 * `{ line, character }` and back, in UTF-16 code units, with LSP's line
 * terminators by default; {@link SourceIndex} is its public surface as a
 * structural interface, the type to name in a signature so that two
 * installed copies of this package interoperate. {@link SourcePosition}, {@link SourceRange},
 * {@link SourceSpan}, {@link SourceLocation} and {@link SourceDiagnostic} are
 * the structural shapes the kit's format packages already share, so a
 * consumer can be written once over any of them. {@link LineDiff} is a pure
 * line diff grouped into unified-diff hunks. {@link EditDistance} is a pure
 * Levenshtein distance and "did you mean" list. {@link LineSplitter} splits the
 * chunks of a stream into lines under a limit, as a push machine with no stream
 * library. {@link TerminalText} is the table of characters that are unsafe to
 * print in text from another party. {@link ByteOrderMark} is the UTF-8
 * byte-order mark, over decoded text and over bytes. {@link LineEnding} is the
 * line ending of a whole document: detect it, normalize it and apply it.
 *
 * @packageDocumentation
 */

export { ByteOrderMark, type ByteOrderMarkSplit } from "./ByteOrderMark.js";
export { EditDistance, type EditDistanceSuggestOptions } from "./EditDistance.js";
export {
	LineDiff,
	type LineDiffHunk,
	type LineDiffLine,
	type LineDiffOptions,
} from "./LineDiff.js";
export { type DocumentLineEnding, LineEnding } from "./LineEnding.js";
export { type LineBreaks, LineIndex, type LineIndexOptions } from "./LineIndex.js";
export {
	type ChunkSplitter,
	type LineNotUtf8,
	type LineOverflow,
	LineSplitter,
	type LineSplitterOptions,
	type LineSplitterReportOptions,
	type LineSplitterStrictOptions,
	type LineSplitterTruncateOptions,
} from "./LineSplitter.js";
export type { SourceDiagnostic, SourceLocation } from "./SourceDiagnostic.js";
export type { SourceIndex } from "./SourceIndex.js";
export type { SourcePosition } from "./SourcePosition.js";
export type { SourceRange } from "./SourceRange.js";
export type { SourceSpan } from "./SourceSpan.js";
export { TerminalText } from "./TerminalText.js";
