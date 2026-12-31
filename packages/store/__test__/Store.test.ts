import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, assert, describe, it, layer } from "@effect/vitest";
import { Cause, Effect, Exit, Layer } from "effect";
import { NodeSqlCache, NodeStore } from "../src/node.js";
import * as SqlCache from "../src/SqlCache.js";
import * as Store from "../src/Store.js";
import { TestStore } from "../src/testing.js";

// The callbacks return the raw statement effects (whose values are rows, not
// void): the engine discards them, so no Effect.asVoid ceremony is needed.
const createNotes: Store.Migration = {
	id: 1,
	name: "create-notes",
	up: (sql) => sql`CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)`,
	down: (sql) => sql`DROP TABLE notes`,
};

// Order-observable: inserting requires the table migration 1 creates, so a
// runner applying by list position (2 before 1) fails with a SqlError.
const seedNotes: Store.Migration = {
	id: 2,
	name: "seed-notes",
	up: (sql) => sql`INSERT INTO notes (body) VALUES ('seeded')`,
	down: (sql) => sql`DELETE FROM notes`,
};

// No `down` on purpose: rollback must skip it but still remove its ledger row.
const addIndex: Store.Migration = {
	id: 3,
	name: "add-index",
	up: (sql) => sql`CREATE INDEX idx_notes_body ON notes (body)`,
};

const acquireStore = Effect.gen(function* () {
	return yield* Store.Store;
});

describe("Store", () => {
	// Migrations listed out of id order: the sort is load-bearing.
	layer(TestStore.layerMemory({ migrations: [seedNotes, createNotes, addIndex] }))((it) => {
		it.effect("construction applies all migrations in id order", () =>
			Effect.gen(function* () {
				const store = yield* Store.Store;
				const rows = yield* store.client<{ body: string }>`SELECT body FROM notes`;
				assert.deepStrictEqual(
					rows.map((row) => row.body),
					["seeded"],
				);
			}),
		);

		it.effect("status reports every migration applied", () =>
			Effect.gen(function* () {
				const store = yield* Store.Store;
				const status = yield* store.status;
				assert.deepStrictEqual(
					status.map((entry) => [entry.id, entry.name, entry.appliedAt !== undefined]),
					[
						[1, "create-notes", true],
						[2, "seed-notes", true],
						[3, "add-index", true],
					],
				);
			}),
		);

		it.effect("migrate after construction applies nothing", () =>
			Effect.gen(function* () {
				const store = yield* Store.Store;
				const result = yield* store.migrate;
				assert.deepStrictEqual(result, { applied: [], rolledBack: [] });
			}),
		);
	});

	layer(TestStore.layerMemory({ migrations: [createNotes, seedNotes, addIndex] }))((it) => {
		it.effect("rollback unwinds past toId newest first, then migrate re-applies", () =>
			Effect.gen(function* () {
				const store = yield* Store.Store;

				// Boundary: the target sits beyond one migration, so rollback(2)
				// must unwind ONLY migration 3.
				const partial = yield* store.rollback(2);
				assert.deepStrictEqual(partial.rolledBack, [{ id: 3, name: "add-index" }]);

				const rest = yield* store.rollback(0);
				assert.deepStrictEqual(rest.rolledBack, [
					{ id: 2, name: "seed-notes" },
					{ id: 1, name: "create-notes" },
				]);

				const status = yield* store.status;
				assert.deepStrictEqual(
					status.map((entry) => entry.appliedAt !== undefined),
					[false, false, false],
				);

				const reapplied = yield* store.migrate;
				assert.deepStrictEqual(
					reapplied.applied.map((entry) => entry.id),
					[1, 2, 3],
				);
			}),
		);
	});

	layer(TestStore.layerMemory({ migrations: [createNotes, seedNotes, addIndex] }))((it) => {
		it.effect("a migration without down is skipped over but leaves the ledger row removed", () =>
			Effect.gen(function* () {
				const store = yield* Store.Store;
				const result = yield* store.rollback(2);
				assert.deepStrictEqual(result.rolledBack, [{ id: 3, name: "add-index" }]);
				// The index survives (no down ran), but the ledger row is gone.
				const status = yield* store.status;
				assert.strictEqual(status.find((entry) => entry.id === 3)?.appliedAt, undefined);
				const indexes = yield* store.client<{ name: string }>`
					SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_notes_body'
				`;
				assert.lengthOf(indexes, 1);
			}),
		);

		it.effect("rollback dies on NaN, fractional and negative toId", () =>
			Effect.gen(function* () {
				const store = yield* Store.Store;
				for (const bad of [Number.NaN, 1.5, -1]) {
					const exit = yield* Effect.exit(store.rollback(bad));
					assert.isTrue(Exit.isFailure(exit));
					if (Exit.isFailure(exit)) {
						assert.isFalse(exit.cause.reasons.some(Cause.isFailReason));
						assert.isTrue(exit.cause.reasons.some(Cause.isDieReason));
					}
				}
			}),
		);
	});

	it.effect("an up returning a non-void value (the raw statement effect) applies cleanly", () =>
		Effect.gen(function* () {
			// A SELECT resolves to rows — the least-void value a statement can
			// produce. The engine must discard it and record the migration applied.
			const raw: Store.Migration = {
				id: 1,
				name: "raw-statement",
				up: (sql) =>
					sql`CREATE TABLE raw_notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)`.pipe(
						Effect.andThen(sql`INSERT INTO raw_notes (body) VALUES ('raw')`),
						Effect.andThen(sql<{ body: string }>`SELECT body FROM raw_notes`),
					),
			};
			const status = yield* Effect.provide(
				Effect.gen(function* () {
					const store = yield* Store.Store;
					const rows = yield* store.client<{ body: string }>`SELECT body FROM raw_notes`;
					assert.deepStrictEqual(
						rows.map((row) => row.body),
						["raw"],
					);
					return yield* store.status;
				}),
				TestStore.layerMemory({ migrations: [raw] }),
			);
			assert.deepStrictEqual(
				status.map((entry) => [entry.id, entry.name, entry.appliedAt !== undefined]),
				[[1, "raw-statement", true]],
			);
		}),
	);

	describe("construction failures", () => {
		const failing: Store.Migration = {
			id: 2,
			name: "explodes",
			up: (sql) => sql`INSERT INTO does_not_exist (x) VALUES (1)`,
		};

		it.effect("a failing up surfaces StoreMigrationError on the layer channel", () =>
			Effect.gen(function* () {
				const bad = TestStore.layerMemory({ migrations: [createNotes, failing] });
				const error = yield* Effect.flip(Effect.provide(acquireStore, bad));
				assert.instanceOf(error, Store.StoreMigrationError);
				assert.strictEqual(error._tag, "StoreMigrationError");
				assert.strictEqual(error.id, 2);
				assert.strictEqual(error.name, "explodes");
				assert.strictEqual(error.direction, "up");
			}),
		);

		it.effect("a failing up leaves prior migrations applied", () =>
			Effect.gen(function* () {
				const dir = mkdtempSync(join(tmpdir(), "effected-store-"));
				const filename = join(dir, "state.db");
				const failingLayer = NodeStore.layer({ filename, migrations: [createNotes, failing] });
				const exit = yield* Effect.exit(Effect.provide(acquireStore, failingLayer));
				assert.isTrue(Exit.isFailure(exit));

				// A second, good layer over the SAME file sees migration 1 applied
				// and does not re-run it (the seeded table already exists).
				const good = NodeStore.layer({ filename, migrations: [createNotes] });
				const status = yield* Effect.provide(
					Effect.gen(function* () {
						const store = yield* Store.Store;
						return yield* store.status;
					}),
					good,
				);
				assert.strictEqual(status.find((entry) => entry.id === 1)?.appliedAt !== undefined, true);
				rmSync(dir, { recursive: true, force: true });
			}),
		);

		it.effect("a throwing up stays a defect, not a typed failure", () =>
			Effect.gen(function* () {
				const throwing: Store.Migration = {
					id: 1,
					name: "throws",
					up: () =>
						Effect.sync(() => {
							throw new Error("programmer bug");
						}),
				};
				const bad = TestStore.layerMemory({ migrations: [throwing] });
				const exit = yield* Effect.exit(Effect.provide(acquireStore, bad));
				assert.isTrue(Exit.isFailure(exit));
				if (Exit.isFailure(exit)) {
					assert.isFalse(exit.cause.reasons.some(Cause.isFailReason));
					const die = exit.cause.reasons.find(Cause.isDieReason);
					assert.instanceOf(die?.defect, Error);
					assert.notInstanceOf(die?.defect, Store.StoreMigrationError);
					assert.notInstanceOf(die?.defect, Store.StoreError);
				}
			}),
		);

		it.effect("duplicate migration ids die at construction", () =>
			Effect.gen(function* () {
				const bad = TestStore.layerMemory({
					migrations: [createNotes, { ...seedNotes, id: 1 }],
				});
				const exit = yield* Effect.exit(Effect.provide(acquireStore, bad));
				assert.isTrue(Exit.isFailure(exit));
				if (Exit.isFailure(exit)) {
					assert.isFalse(exit.cause.reasons.some(Cause.isFailReason));
					assert.isTrue(exit.cause.reasons.some(Cause.isDieReason));
				}
			}),
		);

		it.effect("non-positive-integer migration ids die at construction", () =>
			Effect.gen(function* () {
				for (const badId of [0, -1, 1.5, Number.NaN]) {
					const bad = TestStore.layerMemory({ migrations: [{ ...createNotes, id: badId }] });
					const exit = yield* Effect.exit(Effect.provide(acquireStore, bad));
					assert.isTrue(Exit.isFailure(exit), `id ${badId} should die`);
					if (Exit.isFailure(exit)) {
						assert.isTrue(exit.cause.reasons.some(Cause.isDieReason), `id ${badId} should be a defect`);
					}
				}
			}),
		);
	});

	describe("sharing one database file", () => {
		const dir = mkdtempSync(join(tmpdir(), "effected-store-shared-"));
		afterAll(() => {
			rmSync(dir, { recursive: true, force: true });
		});

		it.effect("a Store and a SqlCache coexist in one file without ledger collisions", () =>
			Effect.gen(function* () {
				const filename = join(dir, "shared.db");
				const shared = Layer.mergeAll(
					NodeStore.layer({ filename, migrations: [createNotes] }),
					NodeSqlCache.layer({ filename }),
				);
				yield* Effect.provide(
					Effect.gen(function* () {
						const store = yield* Store.Store;
						const cache = yield* SqlCache.SqlCache;
						yield* cache.set({ key: "k", value: new TextEncoder().encode("v") });
						const status = yield* store.status;
						assert.deepStrictEqual(
							status.map((entry) => entry.id),
							[1],
						);
						assert.isTrue(yield* cache.has("k"));
					}),
					shared,
				);
			}),
		);
	});

	describe("sqlite driver options", () => {
		const dir = mkdtempSync(join(tmpdir(), "effected-store-sqlite-options-"));
		afterAll(() => {
			rmSync(dir, { recursive: true, force: true });
		});

		it.effect("client passthrough reaches the driver: disableWAL switches the journal mode", () =>
			Effect.gen(function* () {
				const journalMode = Effect.gen(function* () {
					const store = yield* Store.Store;
					const rows = yield* store.client<{ journal_mode: string }>`PRAGMA journal_mode`;
					return rows[0]?.journal_mode;
				});
				const walStore = NodeStore.layer({ filename: join(dir, "wal-default.db"), migrations: [createNotes] });
				const noWalStore = NodeStore.layer({
					filename: join(dir, "wal-disabled.db"),
					migrations: [createNotes],
					client: { disableWAL: true },
				});
				assert.strictEqual(yield* Effect.provide(journalMode, walStore), "wal");
				assert.strictEqual(yield* Effect.provide(journalMode, noWalStore), "delete");
			}),
		);

		// The `Omit` on `client` binds only TypeScript callers; a JavaScript (or
		// any-typed) caller can still pass the name transforms, which rewrite the
		// migration ledger's result names and make `status` report nothing
		// applied. The layer must strip them at runtime; this fails if either
		// transform leaks through to the driver.
		it.effect("name-transform client options are stripped at runtime", () =>
			Effect.gen(function* () {
				const camelize = (name: string) => name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
				const storeLayer = NodeStore.layer({
					filename: join(dir, "transforms-stripped.db"),
					migrations: [createNotes],
					client: { transformResultNames: camelize, transformQueryNames: camelize } as never,
				});
				const status = yield* Effect.provide(
					Effect.gen(function* () {
						const store = yield* Store.Store;
						return yield* store.status;
					}),
					storeLayer,
				);
				assert.deepStrictEqual(
					status.map((entry) => [entry.id, entry.appliedAt !== undefined]),
					[[1, true]],
				);
			}),
		);

		// A second open connection (that has read once) defeats SQLite's
		// checkpoint-on-last-close, so the WAL's size after the layer scope
		// closes is exactly what the finalizer — or its absence — left behind.
		// Size 0 proves the PRAGMA ran against the still-open connection: after
		// the driver's own close it would fail (and be ignored), leaving the
		// frames in place, which is what the control pins.
		// The WAL is read before `second` closes — closing the last connection
		// would itself checkpoint — and `ensuring` closes `second` on every exit
		// path, including a failure inside the provided effect (a generator-level
		// try/finally would never run there: the fiber does not resume the
		// generator on a failed yield*).
		const walSizeAfterClose = (filename: string, checkpointOnClose: boolean) => {
			let second: DatabaseSync | undefined;
			return Effect.provide(
				Effect.gen(function* () {
					const store = yield* Store.Store;
					yield* store.client`INSERT INTO notes (body) VALUES ('one')`;
					second = new DatabaseSync(filename);
					second.prepare("SELECT count(*) AS n FROM notes").get();
				}),
				NodeStore.layer({
					filename,
					migrations: [createNotes],
					...(checkpointOnClose ? { checkpointOnClose: true } : {}),
				}),
			).pipe(
				Effect.flatMap(() => Effect.sync(() => statSync(`${filename}-wal`).size)),
				Effect.ensuring(Effect.sync(() => second?.close())),
			);
		};

		it.effect("checkpointOnClose truncates the WAL before the client closes", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* walSizeAfterClose(join(dir, "checkpointed.db"), true), 0);
			}),
		);

		it.effect("without checkpointOnClose the WAL keeps its frames (the control)", () =>
			Effect.gen(function* () {
				assert.isAbove(yield* walSizeAfterClose(join(dir, "unchecked.db"), false), 0);
			}),
		);
	});
});
