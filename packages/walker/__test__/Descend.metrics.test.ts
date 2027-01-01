import { assert, describe, it } from "@effect/vitest";
import * as GlobPattern from "@effected/glob/GlobPattern";
import { MetricSnapshot } from "@effected/testing";
import { Effect } from "effect";
import * as Descend from "../src/Descend.js";
import { platform } from "./fixtures.js";

/**
 * The walk-size instrument.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const { isolated, histogram } = MetricSnapshot;

const series = (id: string) => Effect.map(MetricSnapshot.series(id), (all) => all.map((entry) => entry.attributes));

const ID = "effected.walker.walk.entries";

const tree = { "/proj/readme.md": "", "/proj/other.txt": "", "/proj/src/a.ts": "", "/proj/src/b.ts": "" };

describe("descend walk metrics", () => {
	it.effect("records one observation per walk, of the entries its directory reads returned", () =>
		isolated(
			Effect.gen(function* () {
				const pattern = yield* GlobPattern.compile("**/*.ts");
				assert.deepStrictEqual(yield* Descend.descend(pattern, { cwd: "/proj" }), ["src/a.ts", "src/b.ts"]);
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
				yield* Descend.descend(pattern, { cwd: "/proj" });
				yield* Descend.descendEntries(pattern, { cwd: "/proj" });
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
				yield* Descend.descend(pattern, { cwd: "/proj" });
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
				const error = yield* Effect.flip(Descend.descend(pattern, { cwd: "/proj" }));
				assert.strictEqual(error._tag, "DescendError");
				const state = yield* histogram(ID);
				assert.strictEqual(state.count, 1);
			}).pipe(Effect.provide(platform(tree, { unreadable: new Set(["/proj/src"]) }))),
		),
	);
});
