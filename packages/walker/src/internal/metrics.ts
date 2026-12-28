import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Metric from "effect/Metric";
import * as Option from "effect/Option";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * This instrument takes no tags: never tag a path, a pattern or a directory name.
 */

/** Entry-count histogram boundaries. */
const ENTRY_BOUNDARIES = [1, 10, 100, 1000, 10000, 100000];

/** How many directory entries one top-level walk visited. */
export const walkEntries = Metric.histogram("effected.walker.walk.entries", {
	description: "Directory entries one top-level walk visited",
	attributes: { unit: "{entry}" },
	boundaries: ENTRY_BOUNDARIES,
});

/**
 * Records one observation of `visited()` when a walk completes.
 *
 * @remarks
 * A walk that finishes, or fails with its typed error, is observed with the entries it read up to that point. An
 * interruption and a defect are not: neither is a completed walk. The update is `Effect<void>` and `Effect.onExit`
 * runs it uninterruptibly, so recording cannot fail, delay an interrupt, or change the walk's error and requirement
 * types.
 */
export const observeWalk =
	(visited: () => number) =>
	<A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.onExit(self, (exit) =>
			Exit.isSuccess(exit) || Option.isSome(Cause.findErrorOption(exit.cause))
				? Metric.update(walkEntries, visited())
				: Effect.void,
		);
