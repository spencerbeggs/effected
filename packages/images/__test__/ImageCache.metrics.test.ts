import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Layer, Metric, Path, Schema } from "effect";
import { ImageBackend, ImageCache, ImageCacheKey } from "../src/cache.js";
import { fixture } from "./helpers.js";

/**
 * The cache lookup instrument.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

const series = (id: string) =>
	Effect.map(Metric.snapshot, (all) =>
		all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
	);

const lookups = (hit: boolean, count: number) => ({
	attributes: { unit: "{lookup}", hit: String(hit) },
	state: { count, incremental: true },
});

const PNG = fixture("png.png");
const Params = Schema.Struct({ name: Schema.String });
const keyFor = (name: string) => ImageCacheKey.fromParams(Params, { name }, { salt: "og-v1", namespace: "og" });

const live = ImageCache.layer.pipe(
	Layer.provideMerge(ImageBackend.layerDirectory({ directory: "/cache" })),
	Layer.provideMerge(Layer.mergeAll(MemoryFileSystem.layerWith({}), Path.layer, NodeCrypto.layerDigest)),
);

describe("ImageCache lookup metrics", () => {
	it.effect("counts a generated image as a miss and its replay as a hit", () =>
		isolated(
			Effect.gen(function* () {
				const cache = yield* ImageCache;
				const key = yield* keyFor("a");
				yield* cache.getOrGenerate(key, () => Effect.succeed(PNG));
				assert.deepStrictEqual(yield* series("effected.images.cache.lookups"), [lookups(false, 1)]);
				yield* cache.getOrGenerate(key, () => Effect.succeed(PNG));
				yield* cache.getOrGenerate(key, () => Effect.succeed(PNG));
				const all = yield* series("effected.images.cache.lookups");
				assert.strictEqual(all.length, 2);
				assert.deepStrictEqual(
					all.find((entry) => entry.attributes?.hit === "true"),
					lookups(true, 2),
				);
				assert.deepStrictEqual(
					all.find((entry) => entry.attributes?.hit === "false"),
					lookups(false, 1),
				);
			}),
		).pipe(Effect.provide(live)),
	);

	it.effect("counts a stored image outside accept as a miss", () =>
		isolated(
			Effect.gen(function* () {
				const cache = yield* ImageCache;
				const key = yield* keyFor("b");
				yield* cache.getOrGenerate(key, () => Effect.succeed(PNG));
				yield* cache.getOrGenerate(key, () => Effect.succeed(PNG), { accept: ["gif"] }).pipe(Effect.ignore);
				assert.deepStrictEqual(yield* series("effected.images.cache.lookups"), [lookups(false, 2)]);
			}),
		).pipe(Effect.provide(live)),
	);
});
