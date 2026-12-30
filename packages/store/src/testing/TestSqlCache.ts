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
 * @public
 */
export const layerTest = (options?: SqlCache.Options): Layer.Layer<SqlCache.SqlCache, SqlCache.CacheError> =>
	layerOver(
		SqlCache.layer(options),
		{ filename: ":memory:" },
		(cause) => new SqlCache.CacheError({ operation: "setup", cause }),
	);
