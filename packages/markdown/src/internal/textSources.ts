// Where each character of a text node's value sits in the source.
//
// A text or code-span value is usually its source verbatim, and then
// `position` answers on its own. It is not when the source has a backslash
// escape, a character reference, a `\r\n` or a container prefix on a
// continuation line inside the span. The inline pass knows the exact mapping
// until it merges the runs, so it records those nodes here. A side table keyed
// by node identity, like image descriptions: it describes the source, so it is
// no part of any node's schema, equality or encoded form.

import type { InlineCode, Text } from "../MarkdownNode.js";

/** One run of a node's value. `verbatim` runs map character by character; the others map whole. */
export interface TextRun {
	/** The run's start in the node's value. */
	readonly at: number;
	/** The run's source range, as indices the recorder resolves. */
	readonly start: number;
	readonly end: number;
	readonly verbatim: boolean;
}

/** A half-open source range. */
export interface CharacterSource {
	readonly start: number;
	readonly end: number;
}

interface Recorded {
	readonly runs: ReadonlyArray<TextRun>;
	/** Resolves a run's index to a source offset. */
	readonly offsetAt: (index: number) => number;
}

const recorded = new WeakMap<object, Recorded>();

/** Record the mapping of a node whose value is not its source verbatim. Called by the inline pass. */
export const registerTextSource = (
	node: Text | InlineCode,
	runs: ReadonlyArray<TextRun>,
	offsetAt: (index: number) => number,
): void => {
	recorded.set(node, { runs, offsetAt });
};

/**
 * The source range of the character at `index` of `node`'s value. A node that
 * no parse produced, whose position cannot hold its value verbatim, gives the
 * node's whole range.
 */
export const characterSource = (node: Text | InlineCode, index: number): CharacterSource => {
	const entry = recorded.get(node);
	const start = node.position.start.offset;
	const end = node.position.end.offset;
	if (entry === undefined) {
		// A code span's markers and stripped spaces are the same length on both sides.
		const margin = (end - start - node.value.length) / 2;
		if (margin < 0 || !Number.isInteger(margin) || (node.type === "text" && margin !== 0)) return { start, end };
		return { start: start + margin + index, end: start + margin + index + 1 };
	}
	const { runs, offsetAt } = entry;
	let low = 0;
	let high = runs.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >>> 1;
		if ((runs[middle]?.at ?? 0) <= index) low = middle;
		else high = middle - 1;
	}
	const run = runs[low];
	if (run === undefined) return { start, end };
	const from = run.verbatim ? run.start + (index - run.at) : run.start;
	const to = run.verbatim ? from : Math.max(run.start, run.end - 1);
	return { start: offsetAt(from), end: offsetAt(to) + 1 };
};
