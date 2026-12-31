/**
 * Test layers for `@effected/store`: `TestStore` and `TestSqlCache`, which
 * provide the root's `Store` and `SqlCache` over a fresh in-memory SQLite
 * database.
 *
 * Both run the real services over `@effect/sql-sqlite-node`, an optional peer
 * the root never loads.
 *
 * @packageDocumentation
 */

/**
 * A `SqlCache` over an in-memory SQLite database.
 *
 * @public
 */
export * as TestSqlCache from "./testing/TestSqlCache.js";
/**
 * A `Store` over an in-memory SQLite database.
 *
 * @public
 */
export * as TestStore from "./testing/TestStore.js";
