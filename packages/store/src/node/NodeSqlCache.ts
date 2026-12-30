/**
 * The `SqlCache` layer over `@effect/sql-sqlite-node`, for a program that runs on Node.
 *
 * @remarks
 * The driver opens files through `node:sqlite`. It is an optional peer of
 * this package, installed by a program that imports this entry; the package's
 * main entry never loads it.
 *
 * @packageDocumentation
 */

import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import type * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";
import { layerOver } from "../internal/sqlite.js";
import * as SqlCache from "../SqlCache.js";

/**
 * Options for {@link layer}.
 *
 * @public
 */
export interface Options extends SqlCache.Options {
	/**
	 * The SQLite database file path.
	 *
	 * @remarks
	 * The parent directory must exist — a missing directory fails the layer
	 * with a typed `CacheError` (`operation: "setup"`).
	 */
	readonly filename: string;
	/**
	 * Remaining driver options, passed through to `SqliteClient.layer`.
	 *
	 * @remarks
	 * `filename` is owned by this layer and cannot be overridden here. The two
	 * name-transform options (`transformResultNames`, `transformQueryNames`)
	 * are deliberately excluded: every cache query is package-internal and
	 * reads snake_case columns, so a name transform silently breaks the whole
	 * surface. Consumers who need one wire their own client under the abstract
	 * `SqlCache.layer`.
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
	 * `SqlCache.layer`; an in-memory database (`:memory:`) has no WAL,
	 * so there is nothing to fold.
	 */
	readonly checkpointOnClose?: boolean;
	/**
	 * Run once against the freshly opened connection, before the cache's
	 * schema is ensured and outside any transaction — for per-connection
	 * settings `client` cannot carry.
	 *
	 * @remarks
	 * The SQLite driver opens one connection per layer build, so once per
	 * build is once per connection. A failure fails the layer as a
	 * `CacheError` with `operation: "setup"`.
	 *
	 * @example
	 * ```ts
	 * // Several pragmas: sequence the statements; the first failure fails the layer.
	 * const CacheLive = NodeSqlCache.layer({
	 * 	filename: "cache.db",
	 * 	onConnect: (sql) => Effect.andThen(sql`PRAGMA synchronous = NORMAL`, sql`PRAGMA temp_store = MEMORY`),
	 * });
	 * ```
	 */
	readonly onConnect?: (sql: SqlClient.SqlClient) => Effect.Effect<unknown, SqlError.SqlError>;
}

/**
 * The batteries-included layer: a `SqlCache` over a SQLite database file via
 * `@effect/sql-sqlite-node`.
 *
 * @remarks
 * Fails with `CacheError` on the layer's error channel if setup fails.
 *
 * @public
 */
export const layer = (options: Options): Layer.Layer<SqlCache.SqlCache, SqlCache.CacheError> =>
	layerOver(SqlCache.layer(options), options, (cause) => new SqlCache.CacheError({ operation: "setup", cause }));

/**
 * {@link layer} provided under a service key the consumer
 * defines, for an application that keeps more than one cache.
 *
 * @remarks
 * `tag` is a `Context.Service` whose service type is `SqlCache.Shape`.
 * A key whose shape is incompatible is a compile error, and so is one that
 * adds members (`SqlCache.Shape & { … }`), reported as an argument "not
 * assignable to parameter of type 'never'" because this layer could not
 * supply them. The check cannot see through method-syntax parameter
 * bivariance: a shape that redeclares a member as a method with a wider
 * parameter still compiles. The output is `I` alone: the `SqlCache` built internally
 * never leaks, so a keyed cache composes beside a primary `SqlCache` — each
 * with its own file, bound, TTL default and event stream.
 *
 * A layer-returning function, like every factory here: bind the result to
 * a `const` once and reuse that binding.
 *
 * @example
 * ```ts
 * import type { SqlCache } from "@effected/store";
 * import { NodeSqlCache } from "@effected/store/node";
 * import { Context } from "effect";
 *
 * class TarballCache extends Context.Service<TarballCache, SqlCache.Shape>()("myapp/TarballCache") {}
 *
 * const TarballCacheLive = NodeSqlCache.layerAs(TarballCache, { filename: "/abs/tarballs.db", maxEntries: 200 });
 * ```
 *
 * @public
 */
export const layerAs = <I, S extends SqlCache.Shape>(
	tag: Context.Key<I, S> & ([SqlCache.Shape] extends [S] ? unknown : never),
	options: Options,
): Layer.Layer<I, SqlCache.CacheError> =>
	// The constraint rejects keys whose shape adds members or is incompatible with SqlCache.Shape, so the key
	// is read at SqlCache.Shape. It cannot see through method-syntax parameter bivariance: a member redeclared
	// as a method with a wider parameter still passes.
	Layer.effect(tag as Context.Key<I, SqlCache.Shape>, SqlCache.SqlCache).pipe(Layer.provide(layer(options)));
