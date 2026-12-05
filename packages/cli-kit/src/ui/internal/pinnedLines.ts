/**
 * How many lines of a pinned block are drawn, and how many are left out.
 *
 * @remarks
 * What a widget reports of a block it pinned (a `MultiSelect` footer, a `Confirm` detail): `shown` lines were drawn
 * as given, in order from the first (or from `first`, in a block the widget scrolls), and `more` were not. When
 * `more` is above 0 the widget drew one further row, the count of them or the position, so the block took
 * `shown + 1` rows.
 *
 * A widget reports a fit only once it has drawn a frame. A screen that never mounts (it failed with `NotInteractive`,
 * say) calls no callback, so a caller that must account for every line starts from "none drawn".
 *
 * @public
 */
export interface PinnedFit {
	/** How many of the block's lines are drawn, counted from its first. */
	readonly shown: number;
	/** How many are left out; 0 when the block is drawn whole. */
	readonly more: number;
	/**
	 * The index of the first line drawn, when the widget scrolls the block (a `Confirm` with `requireDetail` whose
	 * detail is cut): the lines drawn are `first` to `first + shown - 1`, and `more` counts the ones above and below.
	 * Absent when the block does not scroll, and the lines drawn then start at the first.
	 */
	readonly first?: number;
}

/**
 * How many of `total` pinned lines fit `limit` rows, and how many are left out.
 *
 * @remarks
 * A block that fits is shown whole. One that does not gives up its last row to a count of what is missing, so
 * `shown + 1 === limit` and `more` is every line not shown: a cut is never silent. A limit under 1 is 1. The caller
 * draws the count with {@link moreLine}.
 *
 * @internal
 */
export const pinnedFit = (total: number, limit: number): PinnedFit => {
	const count = Math.max(0, Math.floor(total));
	const rows = Math.max(1, Math.floor(limit));
	if (count <= rows) return { shown: count, more: 0 };
	return { shown: rows - 1, more: count - (rows - 1) };
};

/**
 * The row that stands for `more` lines a pinned block left out.
 *
 * @internal
 */
export const moreLine = (more: number): string => `${more} more not shown`;
