/**
 * The real `Cache` over an in-memory SQLite database, for tests.
 *
 * @packageDocumentation
 */

import type * as Layer from "effect/Layer";
import type { CacheOptions } from "../Cache.js";
import { Cache, CacheError } from "../Cache.js";
import { layerOver } from "../internal/sqlite.js";

/**
 * An in-memory (`:memory:`) `Cache` layer for tests; each build is a fresh, empty cache.
 *
 * @public
 */
export const layerTest = (options?: CacheOptions): Layer.Layer<Cache, CacheError> =>
	layerOver(Cache.layer(options), { filename: ":memory:" }, (cause) => new CacheError({ operation: "setup", cause }));
