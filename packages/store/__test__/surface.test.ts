import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Index from "../src/index.js";
import * as Node from "../src/node.js";
import * as SqlCache from "../src/SqlCache.js";
import * as Store from "../src/Store.js";
import * as Testing from "../src/testing.js";
import * as Utf8Bytes from "../src/Utf8Bytes.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("each module exports its members", () => {
		assert.deepStrictEqual(keys(Store), [
			"MigrationStatus",
			"Store",
			"StoreError",
			"StoreMigrationError",
			"fromMigratorRecord",
			"layer",
			"layerSqlClient",
		]);
		assert.deepStrictEqual(keys(SqlCache), [
			"CacheError",
			"Entry",
			"Event",
			"EventPayload",
			"SqlCache",
			"degrading",
			"layer",
			"through",
			"throughVerbose",
		]);
		assert.deepStrictEqual(keys(Utf8Bytes), ["FromString"]);
	});

	it("the index lists the three modules", () => {
		assert.deepStrictEqual(keys(Index), ["SqlCache", "Store", "Utf8Bytes"]);
		assert.strictEqual(Index.Store, Store);
		assert.strictEqual(Index.SqlCache, SqlCache);
		assert.strictEqual(Index.Utf8Bytes, Utf8Bytes);
	});

	it("./node and ./testing list the layers that open SQLite", () => {
		assert.deepStrictEqual(keys(Node), ["NodeSqlCache", "NodeStore"]);
		assert.deepStrictEqual(keys(Node.NodeStore), ["layer", "layerAs", "migrateOnce"]);
		assert.deepStrictEqual(keys(Node.NodeSqlCache), ["layer", "layerAs"]);
		assert.deepStrictEqual(keys(Testing), ["TestSqlCache", "TestStore"]);
		assert.deepStrictEqual(keys(Testing.TestStore), ["layerMemory"]);
		assert.deepStrictEqual(keys(Testing.TestSqlCache), ["layerMemory"]);
	});
});

describe("the identifiers a program can have stored or matched", () => {
	it("keeps the service keys", () => {
		assert.strictEqual(Store.Store.key, "@effected/store/Store");
		assert.strictEqual(SqlCache.SqlCache.key, "@effected/store/Cache");
	});

	it("keeps the schema identifiers", () => {
		assert.strictEqual(Store.MigrationStatus.identifier, "StoreMigrationStatus");
		assert.strictEqual(SqlCache.Entry.identifier, "CacheEntry");
		assert.strictEqual(SqlCache.Event.identifier, "CacheEvent");
	});

	it("names every error's identifier and tag after its class", () => {
		const storeError = new Store.StoreError({ operation: "setup", cause: "c" });
		const migrationError = new Store.StoreMigrationError({ direction: "up", id: 1, name: "n", cause: "c" });
		const cacheError = new SqlCache.CacheError({ operation: "get", key: "k", cause: "c" });
		assert.strictEqual(Store.StoreError.identifier, "StoreError");
		assert.strictEqual(Store.StoreMigrationError.identifier, "StoreMigrationError");
		assert.strictEqual(SqlCache.CacheError.identifier, "CacheError");
		assert.strictEqual(storeError._tag, "StoreError");
		assert.strictEqual(migrationError._tag, "StoreMigrationError");
		assert.strictEqual(cacheError._tag, "CacheError");
	});

	it("tags the events as they were", () => {
		const encoded = Schema.encodeSync(SqlCache.Event)(
			SqlCache.Event.make({
				timestamp: DateTime.makeUnsafe(0),
				event: { _tag: "Miss", key: "k" },
			}),
		);
		assert.deepStrictEqual(encoded.event, { _tag: "Miss", key: "k" });
		assert.isTrue(Option.isNone(Schema.decodeUnknownOption(SqlCache.EventPayload)({ _tag: "Unknown", key: "k" })));
	});
});
