import type * as Effect from "effect/Effect";
import * as Metric from "effect/Metric";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag a cache key, a namespace
 * or a digest.
 */

/** The tag keys of the cache instruments. */
const Tag = { hit: "hit" } as const;

/** One cache lookup, by whether a live entry answered it. */
export const cacheLookups = Metric.counter("effected.images.cache.lookups", {
	description: "Cache lookups, by whether a live entry answered",
	attributes: { unit: "{lookup}" },
	incremental: true,
});

/**
 * Counts one lookup that reached an answer.
 *
 * @remarks
 * `hit` is `true` only for a live entry; an absent key, an unreadable stored image and one outside `accept` are all a
 * miss. The update is `Effect<void>`, so it cannot fail or change the lookup's error and requirement types.
 */
export const recordLookup = (hit: boolean): Effect.Effect<void> =>
	Metric.update(Metric.withAttributes(cacheLookups, { [Tag.hit]: hit ? "true" : "false" }), 1);
