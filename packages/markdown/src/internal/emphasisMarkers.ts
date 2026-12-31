// Changing `*` to `_` and back in the text of a leaf block.
//
// Whether a run of markers opens or closes depends on the characters beside it
// and on every other run in the block, so no rule about one node can say that a
// changed marker is safe. A marker is as long after the change as before, so
// the changed text is read again by the inline pass over the same segments, and
// the answer is a comparison of two trees.

import type { BlockPassResult } from "./blockParser.js";
import type { RawInlineSlice } from "./blockTypes.js";
import { isGuardExceeded } from "./carriers.js";
import { parseInlines } from "./inlineParser.js";
import type { Emphasis, EmphasisChar, PhrasingContent, Strong } from "./node.js";
import type { Dialect } from "./parsePass.js";

/** Emphasis whose markers are to change: the offsets in the source of its first and last marker character. */
export interface MarkerChange {
	readonly node: Emphasis | Strong;
	/** How many characters each of the two markers has. */
	readonly width: number;
	readonly open: number;
	readonly close: number;
}

/** A tree of inline nodes with no positions and no marker spelling. */
const readingOf = (children: ReadonlyArray<PhrasingContent>): string =>
	JSON.stringify(children, (key, value: unknown) => (key === "position" || key === "markerChar" ? undefined : value));

const isMarker = (char: string | undefined): boolean => char === "*" || char === "_";

/** Whether no other marker character touches either marker, on the outside or the inside. */
const standsAlone = (source: string, { open, close, width }: MarkerChange): boolean =>
	!isMarker(source[open - 1]) &&
	!isMarker(source[open + width]) &&
	!isMarker(source[close - 1]) &&
	!isMarker(source[close + width]);

/**
 * Those of `changes`, all in `leaf`, that can be made together and leave its content the same: all of them, else those
 * that touch no other marker, else none.
 */
export const safeMarkerChanges = (
	source: string,
	leaf: RawInlineSlice,
	changes: ReadonlyArray<MarkerChange>,
	target: EmphasisChar,
	pass: BlockPassResult,
	dialect: Dialect,
): ReadonlyArray<MarkerChange> => {
	const before = readingOf(leaf.parent.children);
	const holds = (chosen: ReadonlyArray<MarkerChange>): boolean => {
		const at = new Set(
			chosen.flatMap(({ open, close, width }) =>
				Array.from({ length: width }, (_, index) => [open + index, close + index]).flat(),
			),
		);
		const chars = leaf.text.split("");
		for (const { textOffset, sourceOffset, length } of leaf.segments) {
			for (let index = 0; index < length; index += 1) {
				if (at.has(sourceOffset + index)) chars[textOffset + index] = target;
			}
		}
		try {
			const changed = { text: chars.join(""), startOffset: leaf.startOffset, segments: leaf.segments };
			const position = leaf.parent.position;
			return before === readingOf(parseInlines(changed, pass.refmap, () => position, dialect, pass.footnoteLabels));
		} catch (caught) {
			if (isGuardExceeded(caught)) return false;
			throw caught;
		}
	};
	if (changes.length === 0 || holds(changes)) return changes;
	const alone = changes.filter((change) => standsAlone(source, change));
	return alone.length > 0 && alone.length < changes.length && holds(alone) ? alone : [];
};
