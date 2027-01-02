// A lock in memory that is as weak as the one on disk: a day after it was taken, or a day before by a clock that was set
// back, whoever asks next gets it, and its holder is not told.
import { Clock, Effect } from "effect";
import { TokenStore } from "../../src/node.js";

const DAY = 24 * 3_600_000;

/** One lock. With `works: false` it lets everybody in at once. */
export const agedLock = ({ works = true }: { readonly works?: boolean } = {}) => {
	let holder: { readonly at: number; readonly owner: object } | undefined;
	/** Asks each second for 90 seconds. `released` runs before the lock is given back. */
	const withLock = <A, E, R>(
		effect: Effect.Effect<A, E, R>,
		{ owner = {}, released = Effect.void }: { readonly owner?: object; readonly released?: Effect.Effect<void> } = {},
	) =>
		Effect.acquireUseRelease(
			Effect.interruptible(
				Effect.gen(function* () {
					for (let tries = 0; tries < 90; tries++) {
						const at = yield* Clock.currentTimeMillis;
						if (!works || holder === undefined || Math.abs(at - holder.at) >= DAY) {
							const mine = { at, owner };
							holder = mine;
							return mine;
						}
						yield* Effect.sleep("1 second");
					}
					return yield* TokenStore.TokenStoreError.make({ reason: "busy", message: "somebody has the lock" });
				}),
			),
			() => effect,
			(mine) =>
				Effect.andThen(
					released,
					Effect.sync(() => {
						if (holder === mine) holder = undefined;
					}),
				),
		);
	return {
		withLock,
		isHeld: () => holder !== undefined,
		/** Frees the lock of a holder that died, and answers whether it had it. */
		free: (owner: object) => {
			const had = holder?.owner === owner;
			if (had) holder = undefined;
			return had;
		},
	};
};
