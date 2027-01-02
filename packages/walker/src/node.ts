/**
 * The Node.js binding of the synchronous forms.
 *
 * It is an entry of its own, `@effected/walker/node`, because the main entry takes its platform through `R`, or for the
 * `*Sync` forms from the caller, and imports nothing platform-shaped.
 *
 * @packageDocumentation
 */

/** The synchronous port over `node:fs` and `node:path`: `fileSystem`, `path`, and both as `ops`. */
export * as NodeSyncPort from "./node/NodeSyncPort.js";
