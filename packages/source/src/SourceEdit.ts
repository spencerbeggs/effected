/**
 * Text edits over a source text: replacing `length` code units at `offset` with `content`.
 *
 * The edit is a structural shape, so the edit classes of `@effected/jsonc`, `@effected/yaml`, `@effected/toml` and
 * `@effected/markdown` are edits here as they are.
 *
 * @packageDocumentation
 */

/**
 * Whether `edit` lies inside `text`: `offset` and `length` are integers of zero or more, and `offset + length` is no
 * more than `text.length`. An insertion at `text.length` lies inside it. Offsets and lengths are UTF-16 code units.
 *
 * {@link applyAll} refuses an edit for which this is `false`. It says nothing about whether two edits overlap.
 *
 * @param text - The text the edit was computed against.
 * @param edit - The `offset` and `length` of the edit.
 * @returns Whether `applyAll` takes the edit, on its own, over `text`.
 *
 * @public
 */
export function isInside(text: string, edit: { readonly offset: number; readonly length: number }): boolean {
	const { offset, length } = edit;
	return (
		Number.isInteger(offset) && Number.isInteger(length) && offset >= 0 && length >= 0 && offset + length <= text.length
	);
}

/**
 * Apply `edits` to `text`, producing a new string. Each edit replaces the `length` UTF-16 code units at `offset` with
 * `content`, where `offset` is one of `text`, whatever the other edits do. The input `edits` array is not mutated. An
 * edit outside the text, and edits that overlap, are refused with a thrown `Error`. The cost grows with the length of
 * the text and with sorting the edits, not with their number times the length.
 *
 * Each edit must lie inside the text, as {@link isInside} answers. An edit computed against another version of the
 * text is the usual way to break this.
 *
 * The order of `edits` matters only among edits at one offset, where the one given last is written first. All of them
 * but the one given first must be insertions, with a `length` of zero. So a replacement and then an insertion at its
 * offset are applied, with the inserted text in front, and the same two the other way round are refused as overlapping.
 *
 * An edit outside the text and edits that overlap are programmer errors: each throws an `Error` whose message begins
 * with `label`. Every edit is checked to lie inside the text, in the order given, before any two are compared.
 *
 * @param text - The source text to edit.
 * @param edits - The edits to apply, in any order but for those at one offset.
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
	for (const edit of edits) {
		if (!isInside(text, edit)) {
			const { offset, length } = edit;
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
