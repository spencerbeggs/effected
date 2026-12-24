// The call shapes of `ActionCache.save`. `tsc --noEmit` is what checks them; the one runtime test keeps the file collected.

import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect } from "effect";
import type { ActionCacheOptions, ActionCacheRestoreOptions, ActionCacheSaveOptions } from "../src/index.js";
import { ActionCache, CacheKey } from "../src/index.js";

describe("ActionCache.save's options", () => {
	it.effect("every call shape compiles, and a double that takes only the time bounds still fits", () =>
		Effect.gen(function* () {
			const cache = yield* ActionCache;
			const key = CacheKey.of("Linux", "store", "abc");
			const bounds: ActionCacheOptions = { timeout: "1 minute" };
			const answers = yield* Effect.all([
				cache.save(["x"], "k"),
				cache.save(["x"], key),
				cache.save(["x"], "k", undefined),
				cache.save(["x"], "k", { timeout: "1 minute", requestTimeout: "5 seconds", stallTimeout: "1 minute" }),
				cache.save(["x"], key, bounds),
				cache.save(["x"], "k", { restoreKeys: ["k-"] }),
				cache.save(["x"], "k", { restoreKeys: key.restoreKeys, timeout: "1 minute" }),
				cache.save(["x"], "k", { restoreKeys: undefined }),
			]);
			assert.lengthOf(answers, 8);
			// One rule, so one type: a caller hands both calls the same options object.
			assertSame<ActionCacheSaveOptions["restoreKeys"], ActionCacheRestoreOptions["restoreKeys"]>();
			const shared: ActionCacheRestoreOptions = { restoreKeys: ["k-"] };
			yield* cache.save(["x"], "k", shared);
		}).pipe(
			Effect.provide(
				ActionCache.layerTest({
					save: (_paths: ReadonlyArray<string>, _key: string | CacheKey, _options?: ActionCacheOptions) =>
						Effect.succeed("written"),
				}),
			),
		),
	);
});
