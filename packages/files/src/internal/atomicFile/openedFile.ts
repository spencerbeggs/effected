// Whether the file a confined call opened is the one its check was about: compared
// with the entry at its path, and with what the platform says it is. Also the one
// more attempt a read makes when its file was replaced during it.

import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type { AtomicFileLinkLeads } from "../../AtomicFileConfinement.js";
import { truePathOf } from "../openFile.js";
import { absentAsNone, lstatOrAbsent } from "./absent.js";
import { inside, lexicalUnder } from "./confinement.js";
import type { Refused } from "./refusal.js";
import { refuse } from "./refusal.js";

/** A read's refusal that `twiceIfReplaced` may answer with another attempt, which never leaves the read that made it. */
export class Replaced<E> {
	constructor(readonly error: E) {}
}

/** Fails with a refusal, if there is one, marked `Replaced` when a read may try again. */
export const settle = <E>(
	refusal: Refused | undefined,
	fail: (refusal: Refused) => Effect.Effect<never, E>,
): Effect.Effect<void, E | Replaced<E>> => {
	if (refusal === undefined) return Effect.void;
	return refusal.replaced ? Effect.mapError(fail(refusal), (error) => new Replaced(error)) : fail(refusal);
};

/**
 * A confined read, run whole once more when its file was replaced during it. Nothing of the first attempt is kept: its
 * handle is closed and its bytes were never answered. A second replacement is the refusal; any other failure is final.
 */
export const twiceIfReplaced = <A, E, R>(attempt: Effect.Effect<A, E | Replaced<E>, R>): Effect.Effect<A, E, R> =>
	attempt.pipe(
		Effect.catch((error) => (error instanceof Replaced ? attempt : Effect.fail(error))),
		Effect.mapError((error) => (error instanceof Replaced ? error.error : error)),
	);

/**
 * The target resolved to `again` after the read, not to `real`. What stands at the path now is a link unless
 * `again` is the target's own place under the root's real path (or, outside the root as passed, its own path).
 */
const resolvedAgain = (
	path: Path.Path,
	confineTo: string,
	plan: { readonly realRoot: string; readonly absolute: string },
	real: string,
	again: string,
): Refused => ({
	reason: "changed",
	description: `the target resolved to ${real} for the read and to ${again} after it`,
	linkLeads: leadsNow(path, confineTo, plan, again),
});

/** `linkLeads` of a target that resolves to `now`: none when that is its own place, so no link is on the way. */
const leadsNow = (
	path: Path.Path,
	confineTo: string,
	plan: { readonly realRoot: string; readonly absolute: string },
	now: string,
): AtomicFileLinkLeads | undefined =>
	now === (lexicalUnder(path, confineTo, plan.realRoot, plan.absolute) ?? plan.absolute)
		? undefined
		: inside(path, plan.realRoot, now) === undefined
			? "outside"
			: "inside";

/** The refusal of a file replaced or removed while it was open, which a read answers with one more attempt. */
const REPLACED: Refused = {
	reason: "changed",
	description: "the file that was opened is not the one at the path",
	replaced: true,
};

/**
 * The refusal when the entry at a path (`named`, `undefined` when nothing is there) is not the file that was opened, by
 * device and inode number. An inode number that is absent, or `0`, which a file system without them reports, compares
 * nothing: that is refused too, since "cannot tell" must never pass for "the same file". Only a mismatch is `replaced`,
 * and not when a link stands there now.
 */
export const replaced = (
	opened: FileSystem.File.Info,
	named: FileSystem.File.Info | undefined,
): Refused | undefined => {
	if (named !== undefined) {
		const numbered = (info: FileSystem.File.Info) => Option.exists(info.ino, (ino) => ino !== 0n);
		if (!numbered(opened) || !numbered(named)) {
			return {
				reason: "changed",
				description:
					"the file that was opened cannot be compared with the one at the path: the file system gives no inode number",
			};
		}
		if (opened.dev === named.dev && Option.getOrUndefined(opened.ino) === Option.getOrUndefined(named.ino)) {
			return undefined;
		}
	}
	return named?.type === "SymbolicLink" ? { reason: REPLACED.reason, description: REPLACED.description } : REPLACED;
};

/**
 * What moved under a `links: "resolve"` read, or `undefined`: the target must resolve to the same real path again, and
 * the entry there must be the file that was opened (not asked when no handle was). A target that no longer resolves has
 * nothing at its path, as when it is removed: `replaced`, so the next attempt says what is there. One that resolves to
 * another path is not, whether or not it is inside the root: a link on the way was put there, moved or taken away.
 */
export const movedSince = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	confineTo: string,
	plan: { readonly realRoot: string; readonly absolute: string; readonly real: string },
	opened: FileSystem.File.Info | undefined,
): Effect.Effect<Refused | undefined, PlatformError.PlatformError> =>
	Effect.gen(function* () {
		const again = Option.getOrUndefined(yield* absentAsNone(fs.realPath(plan.absolute)));
		if (again === undefined) return REPLACED;
		if (again !== plan.real) return resolvedAgain(path, confineTo, plan, plan.real, again);
		if (opened === undefined) return undefined;
		const refusal = replaced(opened, yield* lstatOrAbsent(fs, plan.real));
		return refusal && { ...refusal, linkLeads: leadsNow(path, confineTo, plan, again) };
	});

/**
 * Refuses an open temp that is not the entry at its own path, before anything is written to it: the directory it was
 * opened through is not the one that was checked.
 */
export const checkTemp = (
	fs: FileSystem.FileSystem,
	handle: FileSystem.File,
	temp: string,
	named: { readonly target: string; readonly method: string },
): Effect.Effect<void, PlatformError.PlatformError> =>
	Effect.gen(function* () {
		const refusal = replaced(yield* handle.stat, yield* lstatOrAbsent(fs, temp));
		if (refusal !== undefined) return yield* Effect.fail(refuse(named.target, refusal, named.method));
	});

/**
 * Refuses an open file that the platform says is outside the root: the one check that sees a directory above the file
 * swapped for a link before the `open`, back for every check and again for the comparison with the entry at the path
 * (`replaced`), which nothing else sees. Only Linux answers, so anywhere else it passes. The kernel marks a file
 * replaced since the `open` ` (deleted)` at the end of its path, which is still inside. An answer that is no absolute
 * path is refused: nothing shows it to be inside.
 */
export const checkOpened = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	handle: FileSystem.File,
	realRoot: string,
	named: { readonly target: string; readonly confineTo: string; readonly method: string },
): Effect.Effect<void, PlatformError.PlatformError> =>
	Effect.flatMap(truePathOf(fs, handle), (answer) =>
		Option.isNone(answer) || (path.isAbsolute(answer.value) && inside(path, realRoot, answer.value) !== undefined)
			? Effect.void
			: Effect.fail(
					refuse(
						named.target,
						{
							reason: "opened-outside",
							description: `the open file is ${answer.value}, outside confineTo (${named.confineTo})`,
							linkLeads: "outside",
						},
						named.method,
					),
				),
	);
