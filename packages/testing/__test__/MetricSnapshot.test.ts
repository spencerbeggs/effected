import { assert, it } from "@effect/vitest";
import { Effect, Exit, Metric } from "effect";
import { MetricSnapshot } from "../src/MetricSnapshot.js";

const jobs = Metric.counter("test.jobs", { attributes: { unit: "{job}" }, incremental: true });
const sizes = Metric.histogram("test.sizes", { boundaries: [1, 10] });

it.effect("series answers each series of one instrument with its attributes and state", () =>
	Effect.gen(function* () {
		yield* Metric.update(Metric.withAttributes(jobs, { outcome: "ok" }), 2);
		yield* Metric.update(Metric.withAttributes(jobs, { outcome: "error" }), 1);
		yield* Metric.update(sizes, 5);
		assert.deepStrictEqual<unknown>(yield* MetricSnapshot.series("test.jobs"), [
			{ attributes: { unit: "{job}", outcome: "ok" }, state: { count: 2, incremental: true } },
			{ attributes: { unit: "{job}", outcome: "error" }, state: { count: 1, incremental: true } },
		]);
		assert.deepStrictEqual(yield* MetricSnapshot.series("test.absent"), []);
	}).pipe(MetricSnapshot.isolated),
);

it.effect("isolated starts from an empty registry on every run", () =>
	Effect.gen(function* () {
		const once = Effect.andThen(Metric.update(jobs, 1), MetricSnapshot.series("test.jobs")).pipe(
			MetricSnapshot.isolated,
		);
		const first = yield* once;
		const second = yield* once;
		assert.deepStrictEqual<unknown>(
			[first, second].map((series) => series.map((entry) => entry.state)),
			[[{ count: 1, incremental: true }], [{ count: 1, incremental: true }]],
		);
	}),
);

it.effect("histogram answers the state, and fails the test for a missing or other-typed instrument", () =>
	Effect.gen(function* () {
		yield* Metric.update(sizes, 5);
		yield* Metric.update(jobs, 1);
		const state = yield* MetricSnapshot.histogram("test.sizes");
		assert.strictEqual(state.count, 1);
		assert.strictEqual(state.sum, 5);
		for (const id of ["test.absent", "test.jobs"]) {
			const exit = yield* Effect.exit(MetricSnapshot.histogram(id));
			assert.isTrue(Exit.hasDies(exit), id);
		}
	}).pipe(MetricSnapshot.isolated),
);
