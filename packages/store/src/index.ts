/**
 * SQLite-backed state and cache for Effect: `Store`, a migrated SQL client with a
 * user-defined migration ledger, and `SqlCache`, a key-to-bytes cache with TTL,
 * tags, an entry bound and a PubSub of its events. Both are layers over an
 * abstract `SqlClient`: `@effected/store/node` supplies one over a SQLite
 * database file, and `@effected/store/testing` one in memory.
 *
 * @packageDocumentation
 */

/**
 * The cache service: bytes under string keys, with TTL, tags, eviction and events.
 *
 * @public
 */
export * as SqlCache from "./SqlCache.js";
/**
 * The migrated store service, its migrations and its errors.
 *
 * @public
 */
export * as Store from "./Store.js";
/**
 * The codec between UTF-8 text and bytes.
 *
 * @public
 */
export * as Utf8Bytes from "./Utf8Bytes.js";
