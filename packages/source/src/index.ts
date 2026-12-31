/**
 * Source-text positions as plain values, with no dependencies and no IO.
 *
 * {@link LineIndex} is a line table over one text: offset to zero-based
 * `{ line, character }` and back, in UTF-16 code units, with LSP's line
 * terminators by default; {@link SourceIndex} is its public surface as a
 * structural interface, the type to name in a signature so that two
 * installed copies of this package interoperate. {@link SourcePosition}, {@link SourceRange},
 * {@link SourceSpan} and {@link SourceDiagnostic} (with its location) are
 * the structural shapes the kit's format packages already share, so a
 * consumer can be written once over any of them. {@link SourceEdit} applies text
 * edits to a source in one pass. {@link LineDiff} is a pure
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

/** The UTF-8 byte-order mark, over decoded text and over bytes. */
export * as ByteOrderMark from "./ByteOrderMark.js";
/** Levenshtein edit distance and the "did you mean" list. */
export * as EditDistance from "./EditDistance.js";
/** A pure line diff, grouped into unified-diff hunks. */
export * as LineDiff from "./LineDiff.js";
/** The line ending of a whole document: detect it, normalize it and apply it. */
export * as LineEnding from "./LineEnding.js";
/** A line table over one text: offset to line and character, and back. */
export * as LineIndex from "./LineIndex.js";
/** A bounded line splitter over the chunks of a stream. */
export * as LineSplitter from "./LineSplitter.js";
/** The shape of a diagnostic about a source text, and of its location. */
export * as SourceDiagnostic from "./SourceDiagnostic.js";
/** Text edits applied to a source text, in one pass. */
export * as SourceEdit from "./SourceEdit.js";
/** The public surface of a line index, as a structural interface. */
export * as SourceIndex from "./SourceIndex.js";
/** A zero-based line and character, the shape of an LSP `Position`. */
export * as SourcePosition from "./SourcePosition.js";
/** A start offset and a length in UTF-16 code units. */
export * as SourceRange from "./SourceRange.js";
/** Two positions, the shape of an LSP `Range`. */
export * as SourceSpan from "./SourceSpan.js";
/** The characters that are unsafe to print in text from another party. */
export * as TerminalText from "./TerminalText.js";
