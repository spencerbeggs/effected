// Which edits of a set a text can take and still read as it does: shared by the linter, which applies its fixes with it,
// and by the formatter, which writes the entries within a range with it.

/**
 * The most trials one {@link settleEdits} call spends deciding which edits to
 * keep. It bounds the work on input built to make every edit change the
 * value: past it, the edits not yet checked are `"unverified"`.
 */
const MAX_TRIALS = 128;

/** The edits kept of a set, in its order, and the verdict on each edit of it. */
export interface SettledEdits<E> {
	readonly kept: ReadonlyArray<E>;
	readonly verdicts: ReadonlyArray<"applied" | "value-change" | "unverified">;
}

/**
 * Decide which of `edits` (non-overlapping, in offset order, positioned
 * against one text) to keep so that `accepts` holds for the kept set. One
 * trial takes every edit; when `accepts` refuses that, the set is halved and
 * each half tried on top of what is already kept, down to the single edits it
 * refuses. Every trial takes a subset of the edits of the ORIGINAL text, so
 * no position is ever re-derived, and the kept set is always one a trial
 * verified.
 *
 * Trials are at most `min(2n - 1, MAX_TRIALS)` for `n` edits, and about
 * `1 + 2 * d * log2(n)` when `d` of them are refused.
 *
 * `@effected/markdown` holds a copy of this search
 * (`src/internal/lint/content.ts`), because its root may not reach this package.
 * `__test__/settle-fixes-copies.test.ts` at the workspace root holds the two
 * to one behaviour: change both.
 */
export const settleEdits = <E>(
	edits: ReadonlyArray<E>,
	accepts: (tried: ReadonlyArray<E>) => boolean,
): SettledEdits<E> => {
	const verdicts: Array<"applied" | "value-change" | "unverified"> = edits.map(() => "unverified");
	const kept: Array<E> = [];
	let trials = 0;
	// Answers whether the whole block was kept. `knownRefused` skips the trial
	// for a block already known to be refused on top of `kept`.
	const settle = (from: number, to: number, knownRefused: boolean): boolean => {
		if (!knownRefused) {
			if (trials >= MAX_TRIALS) return false;
			trials++;
			const block = edits.slice(from, to);
			if (accepts([...kept, ...block])) {
				for (const edit of block) kept.push(edit); // A spread takes too few arguments for a long text.
				verdicts.fill("applied", from, to);
				return true;
			}
		}
		if (to - from === 1) {
			verdicts[from] = "value-change";
			return false;
		}
		const middle = (from + to) >>> 1;
		// With the left half kept whole, `kept` plus the right half is the very
		// set that just failed, so the right half needs no trial of its own.
		settle(middle, to, settle(from, middle, false));
		return false;
	};
	settle(0, edits.length, false);
	return { kept, verdicts };
};
