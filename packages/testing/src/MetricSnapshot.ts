import { fail } from "node:assert/strict";
import * as Effect from "effect/Effect";
import * as Metric from "effect/Metric";

/**
 * One series of an instrument, as {@link MetricSnapshot.series} answers it.
 *
 * @public
 */
export interface MetricSeries {
	/** The series' attributes, the instrument's own and those added with `Metric.withAttributes`. Values are strings. */
	readonly attributes: Metric.Metric.AttributeSet | undefined;
	/** The series' state: a counter's `count`, a gauge's `value`, a histogram's buckets, `count`, `sum`, `min` and `max`. */
	readonly state: Metric.Metric.Snapshot["state"];
}

/**
 * Reads the metrics a program recorded, so a test can assert on them. Imported from `@effected/plugin/testing`.
 *
 * @remarks
 * The default `Metric.MetricRegistry` is one process-wide map, so a value read from it carries every earlier test's
 * updates. A test wraps the whole program, the reads included, in {@link MetricSnapshot.isolated}.
 *
 * It runs on the `effect` the test itself imports, so it reads the registry that copy of `effect` updates.
 *
 * @example
 * ```ts
 * import { assert, it } from "@effect/vitest";
 * import { MetricSnapshot } from "@effected/plugin/testing";
 * import { Effect, Metric } from "effect";
 *
 * const jobs = Metric.counter("myapp.jobs", { attributes: { unit: "{job}" }, incremental: true });
 *
 * it.effect("counts the job", () =>
 *   Effect.gen(function* () {
 *     yield* Metric.update(Metric.withAttributes(jobs, { outcome: "ok" }), 1);
 *     assert.deepStrictEqual<unknown>(yield* MetricSnapshot.series("myapp.jobs"), [
 *       { attributes: { unit: "{job}", outcome: "ok" }, state: { count: 1, incremental: true } },
 *     ]);
 *   }).pipe(MetricSnapshot.isolated),
 * );
 * ```
 *
 * @public
 */
export class MetricSnapshot {
	/** Runs `effect` against a fresh, empty metric registry. The reads must run inside it too. */
	static readonly isolated = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.suspend(() => Effect.provideService(effect, Metric.MetricRegistry, new Map()));

	/** Every series of the instrument `id` in the current registry, in snapshot order, and `[]` when there is none. */
	static readonly series = (id: string): Effect.Effect<ReadonlyArray<MetricSeries>> =>
		Effect.map(Metric.snapshot, (all) =>
			all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
		);

	/**
	 * The state of the first series of the histogram `id`. Throws, failing the test, when the instrument has no series
	 * or its first series is not a histogram.
	 */
	static readonly histogram = (id: string): Effect.Effect<Metric.HistogramState> =>
		Effect.map(Metric.snapshot, (all) => {
			const entry = all.find((candidate) => candidate.id === id);
			if (entry === undefined || entry.type !== "Histogram") return fail(`no histogram ${id}`);
			return entry.state;
		});
}
