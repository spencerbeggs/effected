/**
 * The `Store` layer over `@effect/sql-sqlite-node`, for a program that runs on Node.
 *
 * @remarks
 * The driver opens files through `node:sqlite`. It is an optional peer of
 * this package, installed by a program that imports this entry; the package's
 * main entry never loads it.
 *
 * @packageDocumentation
 */

import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";
import { isEphemeralFilename, registryKey, runOnce } from "../internal/migrateOnce.js";
import { layerOver } from "../internal/sqlite.js";
import type { StoreMigrationError, StoreOptions, StoreShape } from "../Store.js";
import { Store, StoreError } from "../Store.js";

/**
 * Options for {@link layer}.
 *
 * @public
 */
export interface Options extends StoreOptions {
	/**
	 * The SQLite database file path.
	 *
	 * @remarks
	 * The parent directory must exist — a missing directory fails the layer
	 * with a typed `StoreError` (`operation: "setup"`). Path policy (which directory a
	 * store belongs in) is the caller's concern.
	 */
	readonly filename: string;
	/**
	 * Remaining driver options, passed through to `SqliteClient.layer`.
	 *
	 * @remarks
	 * `filename` is owned by this layer and cannot be overridden here. The two
	 * name-transform options (`transformResultNames`, `transformQueryNames`)
	 * are deliberately excluded: they rewrite the result names of the
	 * migration ledger's own queries, silently making {@link StoreShape.status}
	 * report every migration pending. Consumers who need name transforms wire
	 * their own client under the abstract {@link Store.layer}.
	 */
	readonly client?: Omit<SqliteClient.SqliteClientConfig, "filename" | "transformResultNames" | "transformQueryNames">;
	/**
	 * Register a `PRAGMA wal_checkpoint(TRUNCATE)` finalizer that runs before
	 * the driver closes the connection.
	 *
	 * @remarks
	 * Useful when another process may open the database file after this scope
	 * closes: the WAL is folded into the main file eagerly rather than on the
	 * next open. The checkpoint is best-effort — a failure is ignored so a
	 * clean shutdown never turns into a failed one. SQLite-specific by nature,
	 * so the option lives here and not on the driver-agnostic
	 * {@link Store.layer}; an in-memory database (`:memory:`) has no WAL,
	 * so there is nothing to fold.
	 */
	readonly checkpointOnClose?: boolean;
	/**
	 * Run once against the freshly opened connection, before the ledger is
	 * ensured, before adoption and before any migration — and outside any
	 * transaction. For per-connection settings `client` cannot carry, such as
	 * `PRAGMA synchronous` (FULL by default) or `cache_size` — settings that
	 * a migration cannot hold, since a migration runs once per database, not
	 * once per connection.
	 *
	 * @remarks
	 * The SQLite driver opens one connection per layer build, so once per
	 * build is once per connection. A failure fails the layer as a
	 * `StoreError` with `operation: "setup"`.
	 *
	 * Foreign keys need no hook: `node:sqlite` opens every connection with
	 * `foreign_keys` on, and the driver keeps it.
	 *
	 * @example
	 * ```ts
	 * const StoreLive = NodeStore.layer({
	 * 	filename: "sessions.db",
	 * 	migrations,
	 * 	// FULL (2) by default; NORMAL is the usual choice under WAL.
	 * 	onConnect: (sql) => sql`PRAGMA synchronous = NORMAL`,
	 * });
	 * ```
	 *
	 * @example
	 * For several settings, sequence the statements; each is an `Effect`, so
	 * `Effect.andThen` (or `Effect.gen`) chains them and the first failure
	 * fails the layer:
	 *
	 * ```ts
	 * const StoreLive = NodeStore.layer({
	 * 	filename: "sessions.db",
	 * 	migrations,
	 * 	onConnect: (sql) => Effect.andThen(sql`PRAGMA synchronous = NORMAL`, sql`PRAGMA temp_store = MEMORY`),
	 * });
	 * ```
	 */
	readonly onConnect?: (sql: SqlClient.SqlClient) => Effect.Effect<unknown, SqlError.SqlError>;
}

/**
 * The batteries-included layer: a `Store` over a SQLite database file via
 * `@effect/sql-sqlite-node`.
 *
 * @remarks
 * Fails on the layer's error channel with `StoreError` or
 * `StoreMigrationError` if setup or a pending migration fails.
 *
 * @public
 */
export const layer = (options: Options): Layer.Layer<Store, StoreError | StoreMigrationError> =>
	layerOver(Store.layer(options), options, (cause) => new StoreError({ operation: "setup", cause }));

/**
 * {@link layer} provided under a service key the consumer
 * defines, for an application that keeps more than one database.
 *
 * @remarks
 * `tag` is a `Context.Service` whose service type is {@link StoreShape},
 * declared as in the example below. A key whose shape is incompatible is a
 * compile error, and so is one that adds members (`StoreShape & { … }`),
 * reported as an argument "not assignable to parameter of type 'never'"
 * because this layer could not supply them. The check cannot see through
 * method-syntax parameter bivariance: a shape that redeclares a member as a
 * method with a wider parameter (`rollback(toId: number | string)`) still
 * compiles. The output is
 * `I` alone: the `Store` built internally is provided to the re-tagging
 * step and never leaks, so a keyed layer composes beside a primary `Store`
 * without either shadowing the other. Each file keeps its own migrations
 * and its own ledger.
 *
 * A layer-returning function, like every factory here: bind the result to
 * a `const` once and reuse that binding.
 *
 * @example
 * ```ts
 * import type { StoreShape } from "@effected/store";
 * import { NodeStore } from "@effected/store/node";
 * import { Context } from "effect";
 *
 * class RegistryStore extends Context.Service<RegistryStore, StoreShape>()("myapp/RegistryStore") {}
 *
 * const RegistryStoreLive = NodeStore.layerAs(RegistryStore, { filename: "/abs/registry.db", migrations: [] });
 * ```
 *
 * @public
 */
export const layerAs = <I, S extends StoreShape>(
	tag: Context.Key<I, S> & ([StoreShape] extends [S] ? unknown : never),
	options: Options,
): Layer.Layer<I, StoreError | StoreMigrationError> =>
	// The constraint rejects keys whose shape adds members or is incompatible with StoreShape, so the key
	// is read at StoreShape. It cannot see through method-syntax parameter bivariance: a member redeclared
	// as a method with a wider parameter still passes.
	Layer.effect(tag as Context.Key<I, StoreShape>, Store).pipe(Layer.provide(layer(options)));

/**
 * Migrate a SQLite database file at most once per process, sharing one
 * in-flight run between every concurrent caller — for several reporters or
 * workers in one process that each open the same database.
 *
 * @remarks
 * Builds {@link layer} with `options`, which ensures the ledger
 * and applies every pending migration, then closes it. Runs are keyed on
 * the **real path** of the file's directory plus its name — so a relative
 * path, an absolute one and one through a symlinked directory share a run —
 * and on the migration list's ids and names and the two ledger options, so
 * a caller with a different migration set runs its own. The directory must
 * exist, as it must for the driver; resolving it fails as a `StoreError`
 * with `operation: "setup"`. Case variants on a case-insensitive filesystem
 * resolve to different keys and run twice, which is safe.
 *
 * A failed run is **not** remembered: its entry is removed before its
 * waiters see the failure, so the next call starts afresh. The run executes
 * on a detached fiber, so interrupting a caller stops only that caller's
 * wait.
 *
 * **It deduplicates migration runs; it does not guarantee a migrated
 * database.** A successful run is remembered for the life of the process,
 * keyed on the path — not on the file. Delete the database and recreate it
 * at the same path, and a later `migrateOnce` with the same migrations
 * returns at once without migrating it; open that file with
 * {@link layer}, which always migrates, rather than relying on
 * this. There is deliberately no reset. Nor is this what makes concurrent
 * opening safe: every `Store` build already re-checks the ledger under
 * SQLite's write lock, across processes too, so no migration runs twice
 * either way.
 *
 * The registry lives on `globalThis` under an unversioned key, so every
 * copy of this package in one process — different versions included —
 * shares it, and its key and stored shape are a stable contract between
 * versions. A failure therefore reaches a waiter as the `StoreError` or
 * `StoreMigrationError` instance of whichever copy ran the migration: from
 * another copy it fails `instanceof`, while `_tag`-based handling
 * (`Effect.catchTag`) still matches.
 *
 * `":memory:"`, `""` and a `file:` URI name no shared file and die as
 * wiring.
 *
 * @example
 * ```ts
 * import { NodeStore } from "@effected/store/node";
 * import * as NodeServices from "@effect/platform-node/NodeServices";
 * import { Effect } from "effect";
 *
 * await Effect.runPromise(
 * 	NodeStore.migrateOnce({ filename: "/var/lib/myapp/state.db", migrations: [] }).pipe(Effect.provide(NodeServices.layer)),
 * );
 * ```
 *
 * @param options - the options {@link layer} takes
 *
 * @public
 */
export const migrateOnce: (
	options: Options,
) => Effect.Effect<void, StoreError | StoreMigrationError, FileSystem.FileSystem | Path.Path> = Effect.fn(
	"effected.store.Store.migrateOnce",
)(function* (options: Options) {
	if (isEphemeralFilename(options.filename)) {
		return yield* Effect.die(
			new Error(
				`Store.migrateOnce: \`filename\` must name a database file, received ${JSON.stringify(options.filename)}`,
			),
		);
	}
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const absolute = path.resolve(options.filename);
	// The parent, not the file: the first open creates the file, but the driver
	// never creates a directory, so the parent must already exist.
	const directory = yield* fs
		.realPath(path.dirname(absolute))
		.pipe(Effect.mapError((cause) => new StoreError({ operation: "setup", cause })));
	const fingerprint = JSON.stringify({
		migrations: options.migrations.map((migration) => [migration.id, migration.name]),
		adopt: options.adoptMigratorLedger ?? false,
		mirror: options.mirrorMigratorLedger ?? false,
	});
	yield* runOnce<StoreError | StoreMigrationError>(
		registryKey(path.join(directory, path.basename(absolute)), fingerprint),
		Effect.scoped(Layer.build(layer(options))).pipe(Effect.asVoid),
	);
}, SpanSeal.seal);
