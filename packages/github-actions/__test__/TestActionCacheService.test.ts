import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import type { TestActionCacheServiceShape } from "../src/index.js";
import { ActionCache, ActionEnvironment, CacheKey, TestActionCacheService } from "../src/index.js";

/** The live cache over the double: real path resolution, real `tar`, real Twirp and blob transfer. */
const liveOver = (service: TestActionCacheServiceShape) =>
	ActionCache.layer.pipe(
		Layer.provide(Layer.mergeAll(ActionEnvironment.layerTest(service.env), service.httpClient, NodeServices.layer)),
	);

/** A scratch directory holding one file, removed when the test ends. */
const withStore = <A, E, R>(use: (store: string) => Effect.Effect<A, E, R>) =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const store = mkdtempSync(join(tmpdir(), "effected-test-cache-service-"));
			writeFileSync(join(store, "a.txt"), "first");
			return store;
		}),
		use,
		(store) => Effect.sync(() => rmSync(store, { recursive: true, force: true })),
	);

const json = (body: unknown) => JSON.stringify(body);

describe("TestActionCacheService under the live ActionCache", () => {
	it.live("a save, a second save of the same key, and an exact restore", () =>
		withStore((store) =>
			Effect.gen(function* () {
				const service = yield* TestActionCacheService.make();
				return yield* Effect.gen(function* () {
					const cache = yield* ActionCache;
					assert.strictEqual(yield* cache.save([store], "store-linux-abc"), "written");
					assert.strictEqual(yield* cache.save([store], "store-linux-abc"), "exists");
					rmSync(store, { recursive: true, force: true });
					const hit = yield* cache.restore([store], "store-linux-abc");
					assert.isTrue(Option.isSome(hit));
					if (Option.isNone(hit)) return;
					assert.isTrue(hit.value.exact);
					assert.deepStrictEqual(hit.value.matchedKey, Option.some("store-linux-abc"));
					assert.strictEqual(readFileSync(join(store, "a.txt"), "utf8"), "first");
					assert.deepStrictEqual(
						service.calls(),
						["CreateCacheEntry", "FinalizeCacheEntryUpload", "CreateCacheEntry", "GetCacheEntryDownloadURL"],
						"the second save stops at the 409",
					);
					const [entry] = service.entries();
					assert.isTrue(entry?.finalized);
					assert.isAbove(entry?.size ?? 0, 0);
				}).pipe(Effect.provide(liveOver(service)));
			}),
		),
	);

	it.live("two entries in one job, and a partial hit on a restore key names the newest", () =>
		withStore((store) =>
			Effect.gen(function* () {
				const service = yield* TestActionCacheService.make();
				return yield* Effect.gen(function* () {
					const cache = yield* ActionCache;
					assert.strictEqual(yield* cache.save([store], CacheKey.of("store", "linux", "one")), "written");
					writeFileSync(join(store, "a.txt"), "second");
					assert.strictEqual(yield* cache.save([store], CacheKey.of("store", "linux", "two")), "written");
					assert.lengthOf(service.entries(), 2);
					writeFileSync(join(store, "a.txt"), "overwritten");
					// The primary key is absent; its restore ladder prefix-matches both, and the newest wins.
					const hit = yield* cache.restore([store], CacheKey.of("store", "linux", "three"));
					assert.isTrue(Option.isSome(hit));
					if (Option.isNone(hit)) return;
					assert.isFalse(hit.value.exact);
					assert.deepStrictEqual(hit.value.matchedKey, Option.some(CacheKey.of("store", "linux", "two").key));
					assert.strictEqual(readFileSync(join(store, "a.txt"), "utf8"), "second");
				}).pipe(Effect.provide(liveOver(service)));
			}),
		),
	);

	it.live("a miss, and a forced miss that then saves into a taken key answers exists", () =>
		withStore((store) =>
			Effect.gen(function* () {
				const service = yield* TestActionCacheService.make();
				return yield* Effect.gen(function* () {
					const cache = yield* ActionCache;
					assert.isTrue(Option.isNone(yield* cache.restore([store], "never-saved")));
					assert.strictEqual(yield* cache.save([store], "k"), "written");
					service.missNextLookups(1);
					assert.isTrue(Option.isNone(yield* cache.restore([store], "k")), "another job's save is not seen");
					assert.strictEqual(yield* cache.save([store], "k"), "exists");
					assert.isTrue(Option.isSome(yield* cache.restore([store], "k")), "the forced miss was one lookup");
				}).pipe(Effect.provide(liveOver(service)));
			}),
		),
	);

	it.live("a different path list is a different version: the entry is not found", () =>
		withStore((store) =>
			Effect.gen(function* () {
				const service = yield* TestActionCacheService.make();
				const other = join(store, "other");
				mkdirSync(other);
				return yield* Effect.gen(function* () {
					const cache = yield* ActionCache;
					assert.strictEqual(yield* cache.save([store], "k"), "written");
					assert.isTrue(Option.isNone(yield* cache.restore([other], "k")));
				}).pipe(Effect.provide(liveOver(service)));
			}),
		),
	);
});

describe("TestActionCacheService.handle", () => {
	const ORIGIN = "http://127.0.0.1:4567";
	const twirp = (service: TestActionCacheServiceShape, method: string, body: unknown, token?: string) =>
		service.handle(
			new Request(`${ORIGIN}/twirp/github.actions.results.api.v1.CacheService/${method}`, {
				method: "POST",
				headers: { authorization: `Bearer ${token ?? service.env.ACTIONS_RUNTIME_TOKEN}` },
				body: json(body),
			}),
		);

	/** Reserve `k@v` and read the upload url the service answered with. */
	const createEntry = (service: TestActionCacheServiceShape) =>
		Effect.flatMap(twirp(service, "CreateCacheEntry", { key: "k", version: "v" }), (response) =>
			Effect.promise(() => response.json() as Promise<{ readonly signedUploadUrl: string }>),
		);

	it.effect("envFor points both variables at a server's origin, and urls are built on the request's origin", () =>
		Effect.gen(function* () {
			const service = yield* TestActionCacheService.make();
			assert.deepStrictEqual(service.envFor(`${ORIGIN}/some/path?q=1`), {
				ACTIONS_RESULTS_URL: `${ORIGIN}/`,
				ACTIONS_RUNTIME_TOKEN: service.env.ACTIONS_RUNTIME_TOKEN,
			});
			const created = yield* createEntry(service);
			assert.isTrue(created.signedUploadUrl.startsWith(`${ORIGIN}/blob/`));
		}),
	);

	it.effect("a wrong bearer is 401 and records no call; an unknown method is 404", () =>
		Effect.gen(function* () {
			const service = yield* TestActionCacheService.make();
			assert.strictEqual((yield* twirp(service, "CreateCacheEntry", { key: "k", version: "v" }, "nope")).status, 401);
			assert.deepStrictEqual(service.calls(), []);
			assert.strictEqual((yield* twirp(service, "DeleteCacheEntry", {})).status, 404);
			assert.strictEqual((yield* service.handle(new Request(`${ORIGIN}/elsewhere`))).status, 404);
		}),
	);

	it.effect("a block upload and its block list assemble the archive, and only a signed url reads it", () =>
		Effect.gen(function* () {
			const service = yield* TestActionCacheService.make();
			const created = yield* createEntry(service);
			const url = new URL(created.signedUploadUrl);
			const put = (params: Record<string, string>, body: string, headers: Record<string, string> = {}) => {
				const target = new URL(url);
				for (const [name, value] of Object.entries(params)) target.searchParams.set(name, value);
				return service.handle(new Request(target, { method: "PUT", body, headers }));
			};
			// A single shot without its blob type is refused, as the storage service refuses it.
			assert.strictEqual((yield* put({}, "whole")).status, 400);
			assert.strictEqual((yield* put({ comp: "block", blockid: "QQ==" }, "hello ")).status, 201);
			assert.strictEqual((yield* put({ comp: "block", blockid: "Qg==" }, "world")).status, 201);
			const list =
				"<?xml version='1.0' encoding='utf-8'?><BlockList><Latest>QQ==</Latest><Latest>Qg==</Latest></BlockList>";
			assert.strictEqual((yield* put({ comp: "blocklist" }, list)).status, 201);
			// Not readable until finalized.
			assert.strictEqual((yield* service.handle(new Request(url))).status, 404);
			const finalized = yield* twirp(service, "FinalizeCacheEntryUpload", { key: "k", version: "v", size_bytes: "11" });
			assert.strictEqual(finalized.status, 200);
			const got = yield* service.handle(new Request(url));
			assert.strictEqual(yield* Effect.promise(() => got.text()), "hello world");
			const unsigned = new URL(url);
			unsigned.search = "";
			assert.strictEqual((yield* service.handle(new Request(unsigned))).status, 403);
			assert.deepStrictEqual(service.entries(), [{ key: "k", version: "v", finalized: true, size: 11 }]);
		}),
	);
});
