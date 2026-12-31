/**
 * The Node backend for `@effected/jsonl`: `NodeJournalWatcher`, which
 * provides the root's `JournalWatcher` over `node:fs`, and `JournalFile`,
 * synchronous cursor-resumed reads of a journal file for a consumer with no
 * Effect runtime.
 *
 * The root never imports `node:*`; this entry is the one place the package
 * touches a platform, and only a consumer that imports it pays for that.
 *
 * @packageDocumentation
 */

/**
 * Synchronous, runtime-free reads of a journal file, resumed from a saved cursor.
 *
 * @public
 */
export * as JournalFile from "./node/JournalFile.js";
/**
 * The `JournalWatcher` layer over `node:fs`.
 *
 * @public
 */
export * as NodeJournalWatcher from "./node/NodeJournalWatcher.js";
