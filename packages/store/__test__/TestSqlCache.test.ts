import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import type { NodeSqlCache } from "../src/node.js";
import * as SqlCache from "../src/SqlCache.js";
import { TestSqlCache } from "../src/testing.js";

describe("TestSqlCache.layerMemory", () => {
	it.effect("applies the driver options of a production options value, over :memory:", () =>
		Effect.gen(function* () {
			const seen: Array<unknown> = [];
			// As in TestStore.test.ts: a wider options value compiles, so a dropped option would be dropped in silence.
			const options: NodeSqlCache.Options = {
				filename: "/nowhere/at-all/cache.db",
				client: { busyTimeout: 1234 },
				checkpointOnClose: true,
				onConnect: (sql) => Effect.map(sql`PRAGMA busy_timeout`, (rows) => seen.push(...rows)),
			};
			const degraded = yield* Effect.map(SqlCache.SqlCache, (cache) => cache.degraded).pipe(
				Effect.provide(TestSqlCache.layerMemory(options)),
			);
			assert.isFalse(degraded);
			assert.deepStrictEqual(seen, [{ timeout: 1234 }]);
		}),
	);
});
