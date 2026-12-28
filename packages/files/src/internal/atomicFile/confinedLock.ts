import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import { AtomicFileLockConflictError } from "../../AtomicFileLock.js";
import { planConfined, refusing } from "./confinement.js";
import type { Refused } from "./refusal.js";

/**
 * A lock path planned once and checked again by every call that uses it: `withLock`'s lock, and `update`'s.
 *
 * `file` is the path to name in those calls: the lock's real path under `confineTo`. `checkLock` is the whole check,
 * for a look or a create. `checkDirectory` lets a link at the lock path through, for a rename, a link or a remove, which
 * act on an entry and never follow it. Unconfined, `file` is the lock as passed and neither check makes a call.
 * `failed` wraps a filesystem failure or a refusal; `method` and `owned` (the path a conflict reports as its own) name
 * the caller.
 */
export const confineLock = Effect.fnUntraced(function* <E>(
	fs: FileSystem.FileSystem,
	path: Path.Path,
	lock: string,
	confineTo: string | undefined,
	{
		failed,
		method,
		owned,
	}: {
		readonly failed: (cause: PlatformError.PlatformError) => E;
		readonly method: "update" | "withLock";
		readonly owned: string;
	},
) {
	if (confineTo === undefined) {
		const unchecked: Effect.Effect<void, E | AtomicFileLockConflictError> = Effect.void;
		return { file: lock, checkLock: unchecked, checkDirectory: Effect.void as Effect.Effect<void, E> };
	}
	const plan = yield* Effect.mapError(planConfined(fs, path, lock, confineTo, false), failed);
	const refuseLock = (refusal: Refused) =>
		Effect.mapError(refusing(fs, path, plan.realRoot, lock, refusal, method), failed);
	const check = Effect.mapError(plan.check, failed);
	const checkLock = Effect.flatMap(check, ({ refusal }): Effect.Effect<void, E | AtomicFileLockConflictError> => {
		if (refusal === undefined) return Effect.void;
		// A link at the lock path is the lock path's own entry, not an escape: the same answer as without confineTo.
		return refusal.reason === "linked-target"
			? Effect.fail(AtomicFileLockConflictError.make({ path: owned, lock, entry: "SymbolicLink" }))
			: refuseLock(refusal);
	});
	const checkDirectory = Effect.flatMap(
		check,
		({ refusal }): Effect.Effect<void, E> =>
			refusal === undefined || refusal.reason === "linked-target" ? Effect.void : refuseLock(refusal),
	);
	return { file: plan.final, checkLock, checkDirectory };
});
