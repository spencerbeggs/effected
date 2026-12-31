/**
 * The real `SqlCache` over an in-memory SQLite database, for tests.
 *
 * @packageDocumentation
 */

import type * as Layer from "effect/Layer";
import { layerOver } from "../internal/sqlite.js";
import * as SqlCache from "../SqlCache.js";

/**
 * An in-memory (`:memory:`) `SqlCache` layer for tests; each build is a fresh, empty cache.
 *
 * @remarks
 * A value typed as `NodeSqlCache.Options` is accepted too, so one options value can serve production and the test: its
 * `client`, `onConnect` and `checkpointOnClose` apply, and its `filename` does not.
 *
 * @public
 */
export const layerMemory = (options?: SqlCache.Options): Layer.Layer<SqlCache.SqlCache, SqlCache.CacheError> =>
	layerOver(
		SqlCache.layer(options),
		{ ...options, filename: ":memory:" },
		(cause) => new SqlCache.CacheError({ operation: "setup", cause }),
	);
