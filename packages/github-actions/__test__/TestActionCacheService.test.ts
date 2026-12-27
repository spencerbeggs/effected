import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import type { ActionCacheSaveOptions, TestActionCacheServiceEnv, TestActionCacheServiceShape } from "../src/index.js";
import { ActionCache, ActionEnvironment, CacheKey, TestActionCacheService } from "../src/index.js";
import { withoutZstd } from "./helpers/zstdProbe.js";

const hasZstd = ["zstd", "zstdmt", "unzstd"].every(
	(program) => spawnSync(program, ["--version"], { stdio: "ignore" }).status === 0,
);

/** The workspace. Not its real path: on macOS `/var` is a link, so every test here runs under a linked workspace there. */
const TMP = tmpdir();

/** The live cache over the double: real path resolution, real `tar`, real Twirp and blob transfer. */
const liveOver = (
	service: TestActionCacheServiceShape,
	env: TestActionCacheServiceEnv = service.env,
	spawner: typeof withoutZstd = (machine) => machine,
) =>
	ActionCache.layer.pipe(
		Layer.provide(spawner(NodeServices.layer)),
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest({ GITHUB_WORKSPACE: TMP, ...env }),
				service.httpClient,
				NodeServices.layer,
			),
		),
	);

/** A scratch directory holding one file, removed when the test ends. */
const withStore = <A, E, R>(use: (store: string) => Effect.Effect<A, E, R>) =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const store = mkdtempSync(join(TMP, "effected-test-cache-service-"));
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
						[
							"GetCacheEntryDownloadURL",
							"CreateCacheEntry",
							"FinalizeCacheEntryUpload",
							"GetCacheEntryDownloadURL",
							"GetCacheEntryDownloadURL",
						],
						"the second save stops at its lookup",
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
					assert.strictEqual(service.calls().at(-1), "GetCacheEntryDownloadURL", "the save's lookup saw it");
					assert.isTrue(Option.isSome(yield* cache.restore([store], "k")), "the forced miss was one lookup");
					// A save's lookup is one too: missing it is the winner that had not finished yet.
					service.missNextLookups(1);
					assert.strictEqual(yield* cache.save([store], "k"), "exists");
					assert.strictEqual(service.calls().at(-1), "CreateCacheEntry", "the save stopped at the 409");
				}).pipe(Effect.provide(liveOver(service)));
			}),
		),
	);

	// A second entry under the version `restore` asks for after a miss is found by that lookup, and a forced miss spends
	// itself on it. What the double's own documentation says about `1` and `2` is pinned here.
	it.live.skipIf(!hasZstd)("forced misses where a gzip entry is held beside the zstd one", () =>
		withStore((store) =>
			Effect.gen(function* () {
				const service = yield* TestActionCacheService.make();
				// `zstd` is found on `PATH`, which the default test environment leaves out.
				const env = { ...service.env, PATH: process.env.PATH ?? "" };
				const saves = Effect.flatMap(ActionCache, (cache) => cache.save([store], "k"));
				assert.strictEqual(yield* saves.pipe(Effect.provide(liveOver(service, env, withoutZstd))), "written");
				assert.strictEqual(yield* saves.pipe(Effect.provide(liveOver(service, env))), "written");
				yield* Effect.gen(function* () {
					const cache = yield* ActionCache;
					const during = <A, E>(effect: Effect.Effect<A, E>) =>
						Effect.gen(function* () {
							const before = service.calls().length;
							return { answer: yield* effect, calls: service.calls().slice(before) };
						});
					const LOOKUP = "GetCacheEntryDownloadURL";

					service.missNextLookups(1);
					const one = yield* during(cache.restore([store], "k"));
					assert.isFalse(Option.getOrThrow(one.answer).exact, "the second lookup found the gzip entry");
					assert.deepStrictEqual(yield* during(cache.save([store], "k")), { answer: "exists", calls: [LOOKUP] });

					service.missNextLookups(2);
					const two = yield* during(cache.restore([store], "k"));
					assert.isTrue(Option.isNone(two.answer), "the restore spent both");
					assert.deepStrictEqual(two.calls, [LOOKUP, LOOKUP]);
					assert.deepStrictEqual(yield* during(cache.save([store], "k")), { answer: "exists", calls: [LOOKUP] });

					// A call of its own right before the save is the race at the reservation, whatever the restore spent.
					service.missNextLookups(1);
					assert.deepStrictEqual(yield* during(cache.save([store], "k")), {
						answer: "exists",
						calls: [LOOKUP, "CreateCacheEntry"],
					});
				}).pipe(Effect.provide(liveOver(service, env)));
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

describe("TestActionCacheService scopes entries by ref", () => {
	const FEATURE = "refs/heads/feature";
	const SIBLING = "refs/heads/sibling";

	/** Save `content` under `key` from `ref`, then empty the store. */
	const saveFrom = (
		service: TestActionCacheServiceShape,
		ref: string,
		store: string,
		key: string | CacheKey,
		content: string,
	) =>
		Effect.gen(function* () {
			writeFileSync(join(store, "a.txt"), content);
			const saved = yield* Effect.flatMap(ActionCache, (cache) => cache.save([store], key)).pipe(
				Effect.provide(liveOver(service, service.envAt(ref))),
			);
			writeFileSync(join(store, "a.txt"), "emptied");
			return saved;
		});

	/** Restore `key` from `ref`: the key that matched and what landed on disk, or `undefined` for a miss. */
	const restoreFrom = (
		service: TestActionCacheServiceShape,
		ref: string,
		store: string,
		key: string,
		restoreKeys?: ReadonlyArray<string>,
	) =>
		Effect.gen(function* () {
			writeFileSync(join(store, "a.txt"), "emptied");
			const hit = yield* Effect.flatMap(ActionCache, (cache) => cache.restore([store], key, { restoreKeys })).pipe(
				Effect.provide(liveOver(service, service.envAt(ref))),
			);
			return Option.isNone(hit)
				? undefined
				: { matched: Option.getOrUndefined(hit.value.matchedKey), content: readFileSync(join(store, "a.txt"), "utf8") };
		});

	it.live("a ref reads its own entries and the default branch's, never a sibling's", () =>
		withStore((store) =>
			Effect.gen(function* () {
				const service = yield* TestActionCacheService.make();
				assert.strictEqual(service.defaultBranch, "refs/heads/main");
				assert.strictEqual(yield* saveFrom(service, FEATURE, store, "feature-tree", "from feature"), "written");
				assert.strictEqual(yield* saveFrom(service, service.defaultBranch, store, "main-tree", "from main"), "written");

				assert.deepStrictEqual(yield* restoreFrom(service, FEATURE, store, "feature-tree"), {
					matched: "feature-tree",
					content: "from feature",
				});
				assert.isUndefined(yield* restoreFrom(service, SIBLING, store, "feature-tree"), "a sibling ref cannot read it");
				assert.isUndefined(
					yield* restoreFrom(service, service.defaultBranch, store, "feature-tree"),
					"nor can the default branch",
				);
				for (const ref of [FEATURE, SIBLING, service.defaultBranch]) {
					assert.deepStrictEqual(
						yield* restoreFrom(service, ref, store, "main-tree"),
						{ matched: "main-tree", content: "from main" },
						`${ref} reads the default branch`,
					);
				}
				assert.deepStrictEqual(
					service.entries().map(({ key, ref }) => ({ key, ref })),
					[
						{ key: "feature-tree", ref: FEATURE },
						{ key: "main-tree", ref: "refs/heads/main" },
					],
				);
			}),
		),
	);

	it.live("each ref holds its own entry of one key, and its own comes first", () =>
		withStore((store) =>
			Effect.gen(function* () {
				const service = yield* TestActionCacheService.make({ defaultBranch: "refs/heads/trunk" });
				const TRUNK = "refs/heads/trunk";
				assert.strictEqual(yield* saveFrom(service, TRUNK, store, "tree-1", "trunk one"), "written");
				assert.strictEqual(yield* saveFrom(service, TRUNK, store, "tree-2", "trunk two"), "written");
				assert.strictEqual(yield* saveFrom(service, FEATURE, store, "tree-0", "feature older"), "written");
				// The ref's own older entry outranks the default branch's exact one on this key's ladder,
				// so a restore would not have found "tree-1" and the save writes the ref's own.
				const key = CacheKey.of("tree", "1");
				assert.strictEqual(yield* saveFrom(service, FEATURE, store, key, "feature one"), "written");
				assert.strictEqual(
					yield* saveFrom(service, FEATURE, store, key, "again"),
					"exists",
					"the ref's own entry is taken",
				);

				// With no older entry of its own, a ref already restores the default branch's exact entry.
				assert.strictEqual(yield* saveFrom(service, SIBLING, store, key, "sibling one"), "exists");

				assert.strictEqual((yield* restoreFrom(service, FEATURE, store, "tree-1"))?.content, "feature one");
				assert.strictEqual((yield* restoreFrom(service, SIBLING, store, "tree-1"))?.content, "trunk one");
				// The ref's own partial hit outranks the default branch's exact one: the whole search runs per scope.
				assert.deepStrictEqual(yield* restoreFrom(service, FEATURE, store, "tree-2", ["tree-"]), {
					matched: "tree-1",
					content: "feature one",
				});
				assert.deepStrictEqual(yield* restoreFrom(service, SIBLING, store, "tree-2", ["tree-"]), {
					matched: "tree-2",
					content: "trunk two",
				});
			}),
		),
	);

	it.live("a string key saves past the default branch's entry only when it brings the ladder", () =>
		withStore((store) =>
			Effect.gen(function* () {
				const service = yield* TestActionCacheService.make();
				const LADDER = { restoreKeys: ["tree-"] };
				const save = (options?: ActionCacheSaveOptions) =>
					Effect.flatMap(ActionCache, (cache) => cache.save([store], "tree-new", options)).pipe(
						Effect.provide(liveOver(service, service.envAt(FEATURE))),
					);
				assert.strictEqual(yield* saveFrom(service, FEATURE, store, "tree-old", "feature old"), "written");
				assert.strictEqual(yield* saveFrom(service, service.defaultBranch, store, "tree-new", "main new"), "written");
				// What the job sees: its own older entry, found on the ladder before main's exact one.
				assert.strictEqual((yield* restoreFrom(service, FEATURE, store, "tree-new", ["tree-"]))?.matched, "tree-old");

				// The key's text alone finds main's exact entry, and so does an empty ladder.
				assert.strictEqual(yield* save(), "exists");
				assert.strictEqual(yield* save({ restoreKeys: [] }), "exists");
				assert.lengthOf(service.entries(), 2);

				assert.strictEqual(yield* save(LADDER), "written");
				assert.deepInclude(service.entries().at(-1), { key: "tree-new", ref: FEATURE, finalized: true });
				assert.strictEqual((yield* restoreFrom(service, FEATURE, store, "tree-new", ["tree-"]))?.matched, "tree-new");
				assert.strictEqual(yield* save(LADDER), "exists", "the ref's own exact entry comes before the ladder");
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

	it.effect("a ref's token is the bearer with the ref encoded, and the default branch's is the bare one", () =>
		Effect.gen(function* () {
			const service = yield* TestActionCacheService.make();
			assert.strictEqual(service.envAt(service.defaultBranch).ACTIONS_RUNTIME_TOKEN, service.env.ACTIONS_RUNTIME_TOKEN);
			assert.strictEqual(
				service.envFor(ORIGIN, "refs/heads/a b").ACTIONS_RUNTIME_TOKEN,
				`${service.env.ACTIONS_RUNTIME_TOKEN}:refs%2Fheads%2Fa%20b`,
			);
			for (const forged of [`${service.env.ACTIONS_RUNTIME_TOKEN}:`, `${service.env.ACTIONS_RUNTIME_TOKEN}:%E0%A4%A`]) {
				assert.strictEqual((yield* twirp(service, "CreateCacheEntry", { key: "k", version: "v" }, forged)).status, 401);
			}
			assert.strictEqual(
				(yield* twirp(
					service,
					"CreateCacheEntry",
					{ key: "k", version: "v" },
					service.envAt("refs/heads/x").ACTIONS_RUNTIME_TOKEN,
				)).status,
				200,
			);
			assert.deepStrictEqual(
				service.entries().map((entry) => entry.ref),
				["refs/heads/x"],
			);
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
			assert.deepStrictEqual(service.entries(), [
				{ key: "k", ref: "refs/heads/main", version: "v", finalized: true, size: 11 },
			]);
		}),
	);
});
