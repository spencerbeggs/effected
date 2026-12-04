import { assert, describe, it } from "@effect/vitest";
import { Duration, Effect, Metric } from "effect";
import { TestClock } from "effect/testing";
import { Cache } from "../src/index.js";

/**
 * The cache lookup instrument.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

/** The snapshot entries of one instrument, as attributes and state. */
const series = (id: string) =>
	Effect.map(Metric.snapshot, (all) =>
		all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
	);

const lookups = (hit: boolean, count: number) => ({
	attributes: { unit: "{lookup}", hit: String(hit) },
	state: { count, incremental: true },
});

const CacheLive = Cache.layerTest();
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("Cache lookup metrics", () => {
	it.effect("counts a lookup of an absent key as a miss", () =>
		isolated(
			Effect.gen(function* () {
				const cache = yield* Cache;
				yield* cache.get("absent");
				assert.deepStrictEqual(yield* series("effected.store.cache.lookups"), [lookups(false, 1)]);
			}),
		).pipe(Effect.provide(CacheLive)),
	);

	it.effect("counts a lookup of a live entry as a hit, apart from the misses", () =>
		isolated(
			Effect.gen(function* () {
				const cache = yield* Cache;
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
				const cache = yield* Cache;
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
				const cache = yield* Cache;
				yield* cache.has("absent");
				assert.deepStrictEqual(yield* series("effected.store.cache.lookups"), []);
			}),
		).pipe(Effect.provide(CacheLive)),
	);
});
