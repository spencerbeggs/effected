/**
 * The Node backend for `@effected/store`: `NodeStore` and `NodeSqlCache`,
 * which provide the root's `Store` and `SqlCache` over a SQLite database file.
 *
 * Both reach `@effect/sql-sqlite-node`, an optional peer that rides Node's
 * `node:sqlite`. The root never loads it: a program on another runtime
 * provides a `SqlClient` of its own to `Store.layer` and `SqlCache.layer`.
 *
 * @packageDocumentation
 */

/**
 * The `SqlCache` layers over a SQLite database file.
 *
 * @public
 */
export * as NodeSqlCache from "./node/NodeSqlCache.js";
/**
 * The `Store` layers over a SQLite database file, and a once-per-process migration of one.
 *
 * @public
 */
export * as NodeStore from "./node/NodeStore.js";
