import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

// The one module that reaches the SQLite driver, shared by the layers behind
// `./node` and `./testing`. Nothing the package index reaches may import it.
// Facade-free like `migrator.ts`: it never imports a facade module.

/**
 * A layer that registers a `PRAGMA wal_checkpoint(TRUNCATE)` finalizer against
 * the ambient `SqlClient`.
 *
 * Because this layer *depends on* the client layer, it is built after the
 * client — so its finalizer is registered later and runs earlier: the
 * checkpoint executes against the still-open connection, before the driver's
 * own `db.close()` finalizer. The checkpoint is best-effort (`Effect.ignore`):
 * a failure at shutdown must never turn a clean close into a failed one, and
 * SQLite itself checkpoints on the last close anyway — this exists for the
 * database files another process may open in between.
 *
 * A *factory*, not a shared layer const, on purpose: layers memoize by
 * reference, so one shared checkpoint layer used by both a `Store` and a
 * `SqlCache` over two different database files would build once and checkpoint
 * only the first.
 */
const walCheckpointOnClose = (): Layer.Layer<never, never, SqlClient.SqlClient> =>
	Layer.effectDiscard(
		Effect.gen(function* () {
			const sql = yield* SqlClient.SqlClient;
			yield* Effect.addFinalizer(() => sql`PRAGMA wal_checkpoint(TRUNCATE)`.pipe(Effect.ignore));
		}),
	);

/**
 * Re-provide `SqlClient` from `client` after running `onConnect` against it,
 * so the hook completes before anything downstream — the ledger, adoption,
 * migrations — touches the connection, and outside any transaction. The
 * driver opens one connection per build, so this runs once per connection.
 * `toError` maps the hook's `SqlError` onto the calling service's own error.
 */
const withOnConnect = <E1, E2>(
	client: Layer.Layer<SqlClient.SqlClient, E1>,
	onConnect: ((sql: SqlClient.SqlClient) => Effect.Effect<unknown, SqlError>) | undefined,
	toError: (cause: SqlError) => E2,
): Layer.Layer<SqlClient.SqlClient, E1 | E2> =>
	onConnect === undefined
		? client
		: Layer.effect(
				SqlClient.SqlClient,
				Effect.tap(SqlClient.SqlClient, (sql) => onConnect(sql).pipe(Effect.mapError(toError))),
			).pipe(Layer.provide(client));

/**
 * Re-raise the driver's own setup failure — opening the file, configuring
 * it, switching it to WAL — as the calling service's error, so the
 * batteries-included layers keep their declared error unions. Apply it to the
 * client layer once and reuse the result: layers memoize by reference, and
 * the checkpoint layer must share the same connection.
 */
const mapSetupError = <E>(
	client: Layer.Layer<SqlClient.SqlClient, SqlError>,
	toError: (cause: SqlError) => E,
): Layer.Layer<SqlClient.SqlClient, E> =>
	Layer.catchTag(client, "SqlError", (cause) => Layer.effect(SqlClient.SqlClient, Effect.fail(toError(cause))));

/** The driver-facing options every SQLite layer of this package takes. */
interface SqliteOptions {
	readonly filename: string;
	readonly client?: Omit<SqliteClient.SqliteClientConfig, "filename" | "transformResultNames" | "transformQueryNames">;
	readonly checkpointOnClose?: boolean;
	readonly onConnect?: (sql: SqlClient.SqlClient) => Effect.Effect<unknown, SqlError>;
}

/**
 * `service` over the SQLite database file `options.filename`. `setupError`
 * makes the service's own error of a failure to open or configure the file,
 * and of a failing `onConnect`.
 */
export const layerOver = <I, E1, E2>(
	service: Layer.Layer<I, E1, SqlClient.SqlClient>,
	options: SqliteOptions,
	setupError: (cause: SqlError) => E2,
): Layer.Layer<I, E1 | E2> => {
	// `filename` last: the layer owns it, whatever the passthrough says. The
	// name transforms are stripped at runtime too — the `Omit` on `client`
	// binds only TypeScript callers, and a leaked transform rewrites the
	// result names of the package's own queries, silently breaking `status`
	// and every cache read.
	const {
		filename: _filename,
		transformResultNames: _transformResultNames,
		transformQueryNames: _transformQueryNames,
		...passthrough
	} = (options.client ?? {}) as Partial<SqliteClient.SqliteClientConfig>;
	const client = mapSetupError(SqliteClient.layer({ ...passthrough, filename: options.filename }), setupError);
	const connected = withOnConnect(client, options.onConnect, setupError);
	const built = Layer.provide(service, connected);
	return options.checkpointOnClose === true ? Layer.merge(built, Layer.provide(walCheckpointOnClose(), client)) : built;
};
