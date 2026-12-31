/**
 * Text edits over a source text: replacing `length` code units at `offset` with `content`.
 *
 * The edit is a structural shape, so the edit classes of `@effected/jsonc`, `@effected/yaml`, `@effected/toml` and
 * `@effected/markdown` are edits here as they are.
 *
 * @packageDocumentation
 */

/**
 * Apply `edits` to `text`, producing a new string. Each edit replaces the `length` UTF-16 code units at `offset` with
 * `content`, where `offset` is one of `text`, whatever the other edits do. The input `edits` array is not mutated. Of
 * two edits at one offset, the one given last is written first. An edit outside the text, and edits that overlap, are
 * refused with a thrown `Error`. The cost grows with the length of the text and with sorting the edits, not with their
 * number times the length.
 *
 * Each edit must lie inside the text: `offset` and `length` integers of zero or more, and `offset + length` no more
 * than `text.length`. An insertion at `text.length` lies inside it. An edit computed against another version of the
 * text is the usual way to break this.
 *
 * An edit outside the text and edits that overlap are programmer errors: each throws an `Error` whose message begins
 * with `label`. Every edit is checked to lie inside the text, in the order given, before any two are compared.
 *
 * @param text - The source text to edit.
 * @param edits - The edits to apply, in any order.
 * @param label - The name of the calling operation, which begins the message of either refusal.
 * @returns The edited text.
 *
 * @public
 */
export function applyAll(
	text: string,
	edits: ReadonlyArray<{ readonly offset: number; readonly length: number; readonly content: string }>,
	label: string,
): string {
	for (const { offset, length } of edits) {
		if (
			!Number.isInteger(offset) ||
			!Number.isInteger(length) ||
			offset < 0 ||
			length < 0 ||
			offset + length > text.length
		) {
			throw new Error(
				`${label} received an edit outside the text at offset ${offset} with length ${length}; the text has length ${text.length}`,
			);
		}
	}
	const sorted = [...edits].sort((a, b) => b.offset - a.offset);
	for (let i = 0; i + 1 < sorted.length; i++) {
		const upper = sorted[i];
		const lower = sorted[i + 1];
		if (lower.offset + lower.length > upper.offset) {
			throw new Error(
				`${label} received overlapping edits at offsets ${lower.offset} and ${upper.offset} — overlapping edits are a programmer error`,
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
