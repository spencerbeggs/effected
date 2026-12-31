import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import type { NodeStore } from "../src/node.js";
import * as Store from "../src/Store.js";
import { TestStore } from "../src/testing.js";

describe("TestStore.layerMemory", () => {
	it.effect("applies the driver options of a production options value, over :memory:", () =>
		Effect.gen(function* () {
			// The one value a program also gives `NodeStore.layer`: its type is wider than the parameter's, so the compiler
			// accepts it, and an option the layer dropped would be dropped in silence.
			const options: NodeStore.Options = {
				filename: "/nowhere/at-all/state.db",
				migrations: [],
				client: { busyTimeout: 1234 },
				checkpointOnClose: true,
				onConnect: (sql) => sql`PRAGMA cache_size = -7777`,
			};
			const pragmas = yield* Effect.gen(function* () {
				const { client } = yield* Store.Store;
				const [cacheSize] = yield* client<{ cache_size: number }>`PRAGMA cache_size`;
				const [busyTimeout] = yield* client<{ timeout: number }>`PRAGMA busy_timeout`;
				const [database] = yield* client<{ file: string }>`PRAGMA database_list`;
				return { cacheSize: cacheSize?.cache_size, busyTimeout: busyTimeout?.timeout, file: database?.file };
			}).pipe(Effect.provide(TestStore.layerMemory(options)));
			assert.deepStrictEqual(pragmas, { cacheSize: -7777, busyTimeout: 1234, file: "" });
		}),
	);
});
