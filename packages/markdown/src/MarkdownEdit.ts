/**
 * The text edit, the range and the path an edit entry point takes, and what applies edits.
 *
 * @packageDocumentation
 */

// The non-mutating text-edit vocabulary shared by the formatter and the
// modifier: MarkdownEdit, Range, Path and Segment.
//
// Edits describe replacements as `offset`/`length`/`content`; splicing each at
// its offset in the original text is byte-minimal and preserves everything
// outside the spliced spans — the offset-splice editing model chosen over a
// lossless CST (nobody in the ecosystem ships one; positional splicing is the
// remark maintainers' own recommendation).
//
// `MarkdownEdit`, `MarkdownEdit.Range`, `MarkdownEdit.Path` and `MarkdownEdit.Segment` are
// bound by the jsonc/yaml/toml parity convention: they are structurally
// identical to their `Jsonc*`, `Yaml*` and `Toml*` counterparts (same field
// names, types and semantics) so consumer code can be written once over "a
// document codec's Edit/Range/Path". All four packages share one `applyAll`,
// which rejects an edit outside the text, and overlapping edits, as a thrown
// defect. The formatter and modifier produce neither, so it fires only on a
// hand-constructed edit array or on edits applied to another version of the
// text, both programmer errors worth surfacing.
// The `format` range-filter posture still diverges: this module and toml use
// owning-node/expression intersection, yaml requires edits fully within range.

import * as SourceEdit from "@effected/source/SourceEdit";
import * as Schema from "effect/Schema";

/**
 * A single path segment: a `number` for child indices in the node tree, or a
 * `string` for named addressing (reserved, e.g. for definition identifiers).
 *
 * @public
 */
export type Segment = string | number;

/**
 * An ordered sequence of {@link MarkdownEdit.Segment} values describing a location
 * within a markdown document tree.
 *
 * @public
 */
export type Path = ReadonlyArray<Segment>;

/**
 * A range within a markdown document, expressed as a zero-based character
 * `offset` and a `length` in UTF-16 code units. Pass to `MarkdownFormat.format`
 * to restrict formatting to a region.
 *
 * @public
 */
export class Range extends Schema.Class<Range>("MarkdownRange")({
	offset: Schema.Number,
	length: Schema.Number,
}) {}

/**
 * A non-mutating text edit: replace the span `[offset, offset + length)` with
 * `content`. Set `length` to `0` to insert, `content` to `""` to delete.
 *
 * @remarks
 * Structurally identical to `@effected/jsonc`'s, `@effected/yaml`'s and
 * `@effected/toml`'s edit shapes (same field names, types and semantics) per
 * the cross-package parity convention, so consumer code can be written once
 * over "a document codec's Edit/Range/Path".
 *
 * @public
 */
export class MarkdownEdit extends Schema.Class<MarkdownEdit>("MarkdownEdit")({
	offset: Schema.Number,
	length: Schema.Number,
	content: Schema.String,
}) {}

/**
 * Apply `edits` to `text`, producing a new string. The offset of each edit
 * is one of `text`, whatever the other edits do; the input `edits` array is
 * not mutated. Of two edits at one offset, the one given last is written
 * first. Every edit lies inside `text`: an `offset` and a `length` that are
 * integers of zero or more, ending at `text.length` at most. An edit outside
 * it, and edits that overlap, are programmer errors and throw as a defect —
 * `MarkdownFormat` never produces either.
 *
 * @param text - The source text to edit.
 * @param edits - The edits to apply, in any order.
 * @returns The edited text.
 *
 * @public
 */
export function applyAll(text: string, edits: ReadonlyArray<MarkdownEdit>): string {
	return SourceEdit.applyAll(text, edits, "MarkdownEdit.applyAll");
}
