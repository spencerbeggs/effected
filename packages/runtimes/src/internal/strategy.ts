// The three cache strategies, parameterized once.
//
// The strategy is a property of *how the index is populated*, not of which
// runtime it holds, so it is one function per strategy taking a loader.
//
// Each is typed exactly, which is the point: `offline` requires nothing and
// cannot fail, `auto` requires the feed but still cannot fail, and only `fresh`
// carries a `FreshnessError`. A single function switching on a kind would union
// all three channels together and force every layer to advertise failures it
// cannot have.

import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import type { JsRuntime } from "../JsRuntime.js";
import type { ReleaseIndex, Versioned } from "./releaseIndex.js";
import { FreshnessError } from "./resolvedVersions.js";
import { Attr } from "./telemetry.js";

/** Which strategy a layer implements. */
export type StrategyKind = "auto" | "fresh" | "offline";

/**
 * Load the bundled snapshot. No IO, no failure, no requirements.
 */
export const populateOffline = <R extends Versioned>(
	index: ReleaseIndex<R>,
	offline: Effect.Effect<ReadonlyArray<R>>,
): Effect.Effect<void> => offline.pipe(Effect.flatMap((releases) => index.load(releases, "cache")));

/**
 * Live data or a typed failure.
 *
 * The caller chose this strategy to say that a snapshot is not an acceptable
 * substitute, so the feed's failure becomes theirs.
 */
export const populateFresh = <R extends Versioned, E, RIn>(
	index: ReleaseIndex<R>,
	runtime: JsRuntime,
	live: Effect.Effect<ReadonlyArray<R>, E, RIn>,
): Effect.Effect<void, FreshnessError, RIn> =>
	live.pipe(
		Effect.mapError((cause) => new FreshnessError({ runtime, cause })),
		Effect.flatMap((releases) => index.load(releases, "api")),
	);

/**
 * Try the live feed; fall back to the bundled snapshot.
 *
 * The fallback is **visible**: provenance becomes `"cache"` and a warning is
 * logged, so a caller can tell a live answer from a stale one served after a
 * network failure.
 */
export const populateAuto = <R extends Versioned, E, RIn>(
	index: ReleaseIndex<R>,
	runtime: JsRuntime,
	live: Effect.Effect<ReadonlyArray<R>, E, RIn>,
	offline: Effect.Effect<ReadonlyArray<R>>,
): Effect.Effect<void, never, RIn> =>
	live.pipe(
		Effect.flatMap((releases) => index.load(releases, "api")),
		Effect.catch((error) =>
			Effect.gen(function* () {
				// The failure goes in the entry's cause, which an application's redactor rewrites, never in its message. The
				// runtime is in both the message, for a logger that prints no annotation, and the annotation, for one that
				// filters on it: it is one of three fixed names.
				yield* Effect.logWarning(
					`Live ${runtime} release feed unavailable; falling back to the bundled snapshot`,
					Cause.fail(error),
				).pipe(Effect.annotateLogs(Attr.runtime, runtime));
				const releases = yield* offline;
				yield* index.load(releases, "cache");
			}),
		),
	);
