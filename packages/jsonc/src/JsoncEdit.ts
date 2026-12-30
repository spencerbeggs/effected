/**
 * The text edits of the package: the edit itself, the range and the options an edit entry point takes, and
 * {@link JsoncEdit.applyAll}.
 *
 * An edit replaces `length` characters at `offset` with `content`. Applying edits instead of writing a value back out
 * is what keeps comments and white space.
 *
 * @packageDocumentation
 */

// `JsoncEdit`, `Range` and `FormattingOptions` here, and `Path` and `Segment`
// of `JsoncNode.ts`, are bound by the parity convention of the format packages:
// their yaml, toml and markdown counterparts are structurally identical (same
// field names, types, optionality and semantics) so consumer code can be
// written once over "a document codec's Edit/Range/Path".

import * as Schema from "effect/Schema";

/**
 * A range within a JSONC document, expressed as a zero-based character
 * `offset` and a `length` in UTF-16 code units. Pass to `JsoncFormat.format`
 * to restrict formatting to a region.
 *
 * @public
 */
export class Range extends Schema.Class<Range>("JsoncRange")({
	offset: Schema.Number,
	length: Schema.Number,
}) {}

/**
 * Options controlling JSONC formatting. All fields are omissible.
 *
 * - `tabSize` — the indent width in columns when `insertSpaces` is `true`.
 *   Defaults to `2`.
 * - `insertSpaces` — indent with spaces (`tabSize` of them) when `true`, or a
 *   single tab character when `false`. Defaults to `true`.
 * - `eol` — the line-ending string inserted between formatted tokens.
 *   `JsoncFormat.format` defaults it to the most common break of the whole document
 *   (a tie goes to `"\n"`, then `"\r\n"`; `"\n"` when it has none).
 *   `JsoncFormat.modify` takes the document's first break.
 * - `insertFinalNewline` — append `eol` at the end of the document if it
 *   doesn't already end with one. Defaults to `false`.
 * - `keepLines` — preserve existing line breaks (including blank lines)
 *   between tokens instead of collapsing each gap to the canonical single
 *   `eol`. Defaults to `false`.
 *
 * @public
 */
export class FormattingOptions extends Schema.Class<FormattingOptions>("JsoncFormattingOptions")({
	tabSize: Schema.optionalKey(Schema.Number),
	insertSpaces: Schema.optionalKey(Schema.Boolean),
	eol: Schema.optionalKey(Schema.String),
	insertFinalNewline: Schema.optionalKey(Schema.Boolean),
	keepLines: Schema.optionalKey(Schema.Boolean),
}) {}

/**
 * Formatting options accepted at call sites: either a
 * {@link JsoncEdit.FormattingOptions} instance or a plain literal with the same
 * fields (the two are structurally interchangeable — only the option fields
 * are read). A caller can pass `{ insertSpaces: false, tabSize: 2 }` without constructing
 * the class. `JsoncEdit.FormattingOptions` remains the canonical decoded form.
 *
 * @public
 */
export type FormattingOptionsLike =
	| FormattingOptions
	| {
			readonly tabSize?: number;
			readonly insertSpaces?: boolean;
			readonly eol?: string;
			readonly insertFinalNewline?: boolean;
			readonly keepLines?: boolean;
	  };

/**
 * A non-mutating text edit: replace the span `[offset, offset + length)` with
 * `content`. Set `length` to `0` to insert, `content` to `""` to delete.
 *
 * @public
 */
export class JsoncEdit extends Schema.Class<JsoncEdit>("JsoncEdit")({
	offset: Schema.Number,
	length: Schema.Number,
	content: Schema.String,
}) {}

/**
 * Apply `edits` to `text`, producing a new string. The offset of each
 * edit is one of `text`, whatever the other edits do; the input `edits` array
 * is not mutated. Of two edits at one offset, the one given last is written
 * first. Overlapping edits are a programmer error and throw
 * as a defect — `JsoncFormat` never produces them.
 *
 * @param text - The source text to edit.
 * @param edits - The edits to apply, in any order.
 * @returns The edited text.
 *
 * @public
 */
export function applyAll(text: string, edits: ReadonlyArray<JsoncEdit>): string {
	const sorted = [...edits].sort((a, b) => b.offset - a.offset);
	for (let i = 0; i + 1 < sorted.length; i++) {
		const upper = sorted[i];
		const lower = sorted[i + 1];
		if (lower.offset + lower.length > upper.offset) {
			throw new Error(
				`JsoncEdit.applyAll received overlapping edits at offsets ${lower.offset} and ${upper.offset} — overlapping edits are a programmer error`,
			);
		}
	}
	// One pass from the start of the text: an edit costs its own length, however many there are.
	const parts: Array<string> = [];
	let end = 0;
	for (const { offset, length, content } of sorted.reverse()) {
		parts.push(text.substring(end, offset), content);
		end = offset + length;
	}
	return parts.join("") + text.substring(end);
}
