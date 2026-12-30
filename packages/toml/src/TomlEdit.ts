/**
 * The text edit, the range and the path every edit entry point of the package speaks in, and
 * {@link TomlEdit.applyAll}.
 *
 * An edit replaces `length` characters at `offset` with `content`. Applying edits instead of writing a value back out
 * is what keeps comments and layout.
 *
 * @packageDocumentation
 */

// `TomlEdit`, `Range`, `Path` and `Segment` are bound by the parity convention
// of the format packages: their jsonc, yaml and markdown counterparts are
// structurally identical (same field names, types and semantics) so consumer
// code can be written once over "a document codec's Edit/Range/Path".

import * as Schema from "effect/Schema";

/**
 * A single path segment: a `string` for table keys or a `number` for array
 * and array-of-tables indices.
 *
 * @public
 */
export type Segment = string | number;

/**
 * An ordered sequence of {@link TomlEdit.Segment} values describing a location
 * within a TOML document's semantic tree.
 *
 * @public
 */
export type Path = ReadonlyArray<Segment>;

/**
 * A range within a TOML document, expressed as a zero-based character
 * `offset` and a `length` in UTF-16 code units. Pass to `TomlFormat.format`
 * to restrict formatting to the expressions intersecting a region.
 *
 * @public
 */
export class Range extends Schema.Class<Range>("TomlRange")({
	offset: Schema.Number,
	length: Schema.Number,
}) {}

/**
 * A non-mutating text edit: replace the span `[offset, offset + length)` with
 * `content`. Set `length` to `0` to insert, `content` to `""` to delete.
 *
 * @remarks
 * Structurally identical to the edit shapes of `@effected/jsonc`,
 * `@effected/yaml` and `@effected/markdown` (same field names, types and
 * semantics), so consumer code can be written once over "a document codec's
 * Edit/Range/Path".
 *
 * @public
 */
export class TomlEdit extends Schema.Class<TomlEdit>("TomlEdit")({
	offset: Schema.Number,
	length: Schema.Number,
	content: Schema.String,
}) {}

/**
 * Apply `edits` to `text`, producing a new string. The offset of each
 * edit is one of `text`, whatever the other edits do; the input `edits` array
 * is not mutated. Of two edits at one offset, the one given last is written
 * first. Overlapping edits are a programmer error and throw
 * as a defect — `TomlFormat` never produces them.
 *
 * @param text - The source text to edit.
 * @param edits - The edits to apply, in any order.
 * @returns The edited text.
 *
 * @public
 */
export function applyAll(text: string, edits: ReadonlyArray<TomlEdit>): string {
	const sorted = [...edits].sort((a, b) => b.offset - a.offset);
	for (let i = 0; i + 1 < sorted.length; i++) {
		const upper = sorted[i];
		const lower = sorted[i + 1];
		if (lower.offset + lower.length > upper.offset) {
			throw new Error(
				`TomlEdit.applyAll received overlapping edits at offsets ${lower.offset} and ${upper.offset} — overlapping edits are a programmer error`,
			);
		}
	}
	// One pass from the start of the text: an edit costs its own length, however many there are.
	const parts: Array<string> = [];
	let end = 0;
	for (const { offset, length, content } of sorted.reverse()) {
		parts.push(text.slice(end, offset), content);
		end = offset + length;
	}
	return parts.join("") + text.slice(end);
}
