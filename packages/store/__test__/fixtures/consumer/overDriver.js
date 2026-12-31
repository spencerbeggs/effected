// The same service over the SQLite driver: through the package's Node entry, then through its test entry. It prints
// how many rows each database holds after one insert.
import { Store } from "@effected/store";
import { NodeStore } from "@effected/store/node";
import { TestStore } from "@effected/store/testing";
import * as Effect from "effect/Effect";

const migrations = [{ id: 1, name: "notes", up: (sql) => sql`CREATE TABLE notes (body TEXT)` }];
const rows = Effect.gen(function* () {
	const { client } = yield* Store.Store;
	yield* client`INSERT INTO notes (body) VALUES ('one')`;
	return (yield* client`SELECT body FROM notes`).length;
});

const node = await Effect.runPromise(Effect.provide(rows, NodeStore.layer({ filename: "state.db", migrations })));
const testing = await Effect.runPromise(Effect.provide(rows, TestStore.layerMemory({ migrations })));
process.stdout.write(JSON.stringify({ node, testing }));
