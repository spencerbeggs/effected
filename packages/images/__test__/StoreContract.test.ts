import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, describe, it } from "@effect/vitest";
import * as SqlCache from "@effected/store/SqlCache";
import { TestSqlCache } from "@effected/store/testing";
import { Duration, Effect, Layer, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import * as ImageBackend from "../src/ImageBackend.js";
import * as ImageCache from "../src/ImageCache.js";
import * as ImageCacheKey from "../src/ImageCacheKey.js";
import { counting, fixture } from "./helpers.js";

const KEY = "b".repeat(64);
const PNG = fixture("png.png");

// The compile-time contract: this line compiles only while store's SqlCache.Shape satisfies ImageBackend.Source.
export const storeBacked = ImageBackend.layerFromService(SqlCache.SqlCache).pipe(
	Layer.provide(TestSqlCache.layerMemory()),
);

const getFailure = new SqlCache.CacheError({ operation: "get", cause: new Error("disk gone") });
const setFailure = new SqlCache.CacheError({ operation: "set", cause: new Error("disk full") });
const failing = ImageBackend.layerFromService(SqlCache.SqlCache).pipe(
	Layer.provide(
		Layer.succeed(SqlCache.SqlCache, {
			get: () => Effect.fail(getFailure),
			set: () => Effect.fail(setFailure),
		} as unknown as SqlCache.Shape),
	),
);

describe("ImageBackend.layerFromService(SqlCache): the store contract", () => {
	it.effect("round-trips through a real SqlCache, recording the tag", () =>
		Effect.gen(function* () {
			const images = yield* ImageBackend.ImageBackend;
			yield* images.set({ key: KEY, value: PNG, contentType: "image/png", tags: ["og"] });
			const stored = yield* images.get(KEY);
			assert.isTrue(Option.isSome(stored));
			if (Option.isSome(stored)) {
				assert.deepStrictEqual(stored.value, { value: PNG, contentType: "image/png" });
			}
			const cache = yield* SqlCache.SqlCache;
			const entry = yield* cache.get(KEY);
			assert.isTrue(Option.isSome(entry) && entry.value.tags.includes("og"));
		}).pipe(
			Effect.provide(Layer.provideMerge(ImageBackend.layerFromService(SqlCache.SqlCache), TestSqlCache.layerMemory())),
		),
	);

	it.effect("wraps a get failure as ImageBackendError, preserving the cause instance and key", () =>
		Effect.gen(function* () {
			const images = yield* ImageBackend.ImageBackend;
			const error = yield* Effect.flip(images.get(KEY));
			assert.instanceOf(error, ImageBackend.ImageBackendError);
			assert.strictEqual(error.operation, "get");
			assert.strictEqual(error.reason, "backend");
			assert.strictEqual(error.key, KEY);
			assert.strictEqual(error.cause, getFailure);
		}).pipe(Effect.provide(failing)),
	);

	it.effect("wraps a set failure as ImageBackendError, preserving the cause instance and key", () =>
		Effect.gen(function* () {
			const images = yield* ImageBackend.ImageBackend;
			const error = yield* Effect.flip(images.set({ key: KEY, value: PNG, contentType: "image/png" }));
			assert.instanceOf(error, ImageBackend.ImageBackendError);
			assert.strictEqual(error.operation, "set");
			assert.strictEqual(error.reason, "backend");
			assert.strictEqual(error.key, KEY);
			assert.strictEqual(error.cause, setFailure);
		}).pipe(Effect.provide(failing)),
	);
});

describe("ImageCache over store's SqlCache", () => {
	const layer = ImageCache.layer.pipe(
		Layer.provide(ImageBackend.layerFromService(SqlCache.SqlCache)),
		Layer.provide(TestSqlCache.layerMemory({ defaultTtl: Duration.minutes(5) })),
		Layer.merge(NodeCrypto.layerDigest),
	);

	it.effect("hits within the TTL and regenerates after it expires", () =>
		Effect.gen(function* () {
			const cache = yield* ImageCache.ImageCache;
			const key = yield* ImageCacheKey.fromParams(
				Schema.Struct({ name: Schema.String }),
				{ name: "pkg" },
				{ salt: "og-v1", namespace: "og" },
			);
			const gen = counting(PNG);
			assert.isFalse((yield* cache.getOrGenerate(key, gen.generate)).hit);
			assert.isTrue((yield* cache.getOrGenerate(key, gen.generate)).hit);
			yield* TestClock.adjust(Duration.minutes(6));
			assert.isFalse((yield* cache.getOrGenerate(key, gen.generate)).hit);
			assert.strictEqual(gen.calls(), 2);
		}).pipe(Effect.provide(layer)),
	);
});
