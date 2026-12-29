/**
 * The text edit, the range and the path every edit entry point of the package speaks in, and
 * {@link YamlEdit.applyAll}.
 *
 * An edit replaces `length` characters at `offset` with `content`. Applying edits instead of writing a value back out
 * is what keeps comments and layout.
 *
 * @packageDocumentation
 */

import type { YamlEdit } from "./internal/edit.js";

export type { Path, Segment } from "./internal/edit.js";
export { Range, YamlEdit } from "./internal/edit.js";

/**
 * Apply `edits` to `text`, producing a new string. Edits are applied in
 * reverse-offset order so earlier offsets stay valid; the input `edits`
 * array is not mutated. Overlapping edits are a programmer error and throw
 * as a defect — `YamlFormat` never produces them.
 *
 * @param text - The source text to edit.
 * @param edits - The edits to apply, in any order.
 * @returns The edited text.
 *
 * @public
 */
export function applyAll(text: string, edits: ReadonlyArray<YamlEdit>): string {
	const sorted = [...edits].sort((a, b) => b.offset - a.offset);
	for (let i = 0; i + 1 < sorted.length; i++) {
		const upper = sorted[i];
		const lower = sorted[i + 1];
		if (lower.offset + lower.length > upper.offset) {
			throw new Error(
				`YamlEdit.applyAll received overlapping edits at offsets ${lower.offset} and ${upper.offset} — overlapping edits are a programmer error`,
			);
		}
	}
	let result = text;
	for (const edit of sorted) {
		result = result.substring(0, edit.offset) + edit.content + result.substring(edit.offset + edit.length);
	}
	return result;
}
