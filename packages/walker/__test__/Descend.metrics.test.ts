import { assert, describe, it } from "@effect/vitest";
import { GlobPattern } from "@effected/glob";
import { Effect, Metric } from "effect";
import { descend, descendEntries } from "../src/Descend.js";
import { platform } from "./fixtures.js";

/**
 * The walk-size instrument.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

const series = (id: string) =>
	Effect.map(Metric.snapshot, (all) => all.filter((entry) => entry.id === id).map((entry) => entry.attributes));

const histogram = (id: string) =>
	Effect.map(Metric.snapshot, (all) => {
		const entry = all.find((candidate) => candidate.id === id);
		if (entry === undefined || entry.type !== "Histogram") return assert.fail(`no histogram ${id}`);
		return entry.state;
	});

const ID = "effected.walker.walk.entries";

const tree = { "/proj/readme.md": "", "/proj/other.txt": "", "/proj/src/a.ts": "", "/proj/src/b.ts": "" };

describe("descend walk metrics", () => {
	it.effect("records one observation per walk, of the entries its directory reads returned", () =>
		isolated(
			Effect.gen(function* () {
				const pattern = yield* GlobPattern.compile("**/*.ts");
				assert.deepStrictEqual(yield* descend(pattern, { cwd: "/proj" }), ["src/a.ts", "src/b.ts"]);
				const state = yield* histogram(ID);
				assert.strictEqual(state.count, 1);
				// /proj holds readme.md, other.txt and src; src holds a.ts and b.ts.
				assert.strictEqual(state.sum, 5);
				assert.deepStrictEqual(yield* series(ID), [{ unit: "{entry}" }]);
			}).pipe(Effect.provide(platform(tree))),
		),
	);

	it.effect("records a second walk as a second observation, through descendEntries too", () =>
		isolated(
			Effect.gen(function* () {
				const pattern = yield* GlobPattern.compile("**/*.ts");
				yield* descend(pattern, { cwd: "/proj" });
				yield* descendEntries(pattern, { cwd: "/proj" });
				const state = yield* histogram(ID);
				assert.strictEqual(state.count, 2);
				assert.strictEqual(state.sum, 10);
			}).pipe(Effect.provide(platform(tree))),
		),
	);

	it.effect("observes a literal walk that reads no directory as zero entries", () =>
		isolated(
			Effect.gen(function* () {
				const pattern = yield* GlobPattern.compile("readme.md");
				yield* descend(pattern, { cwd: "/proj" });
				const state = yield* histogram(ID);
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 0);
			}).pipe(Effect.provide(platform(tree))),
		),
	);

	it.effect("observes a walk that fails with its typed error", () =>
		isolated(
			Effect.gen(function* () {
				const pattern = yield* GlobPattern.compile("**/*.ts");
				const error = yield* Effect.flip(descend(pattern, { cwd: "/proj" }));
				assert.strictEqual(error._tag, "DescendError");
				const state = yield* histogram(ID);
				assert.strictEqual(state.count, 1);
			}).pipe(Effect.provide(platform(tree, { unreadable: new Set(["/proj/src"]) }))),
		),
	);
});
