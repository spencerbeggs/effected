import { assert, describe, it } from "@effect/vitest";
import { MetricSnapshot } from "@effected/testing";
import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import * as SqlCache from "../src/SqlCache.js";
import { TestSqlCache } from "../src/testing.js";

/**
 * The cache lookup instrument.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const { isolated, series } = MetricSnapshot;

const lookups = (hit: boolean, count: number) => ({
	attributes: { unit: "{lookup}", hit: String(hit) },
	state: { count, incremental: true },
});

const CacheLive = TestSqlCache.layerMemory();
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("SqlCache lookup metrics", () => {
	it.effect("counts a lookup of an absent key as a miss", () =>
		isolated(
			Effect.gen(function* () {
				const cache = yield* SqlCache.SqlCache;
				yield* cache.get("absent");
				assert.deepStrictEqual(yield* series("effected.store.cache.lookups"), [lookups(false, 1)]);
			}),
		).pipe(Effect.provide(CacheLive)),
	);

	it.effect("counts a lookup of a live entry as a hit, apart from the misses", () =>
		isolated(
			Effect.gen(function* () {
				const cache = yield* SqlCache.SqlCache;
				yield* cache.set({ key: "k", value: bytes("v") });
				yield* cache.get("k");
				yield* cache.get("k");
				yield* cache.get("other");
				const all = yield* series("effected.store.cache.lookups");
				assert.deepStrictEqual(
					all.find((entry) => entry.attributes?.hit === "true"),
					lookups(true, 2),
				);
				assert.deepStrictEqual(
					all.find((entry) => entry.attributes?.hit === "false"),
					lookups(false, 1),
				);
				assert.strictEqual(all.length, 2);
			}),
		).pipe(Effect.provide(CacheLive)),
	);

	it.effect("counts a lookup of an expired entry as a miss", () =>
		isolated(
			Effect.gen(function* () {
				const cache = yield* SqlCache.SqlCache;
				yield* cache.set({ key: "k", value: bytes("v"), ttl: Duration.seconds(1) });
				yield* TestClock.adjust("2 seconds");
				yield* cache.get("k");
				assert.deepStrictEqual(yield* series("effected.store.cache.lookups"), [lookups(false, 1)]);
			}),
		).pipe(Effect.provide(CacheLive)),
	);

	it.effect("does not count a presence check", () =>
		isolated(
			Effect.gen(function* () {
				const cache = yield* SqlCache.SqlCache;
				yield* cache.has("absent");
				assert.deepStrictEqual(yield* series("effected.store.cache.lookups"), []);
			}),
		).pipe(Effect.provide(CacheLive)),
	);
});
