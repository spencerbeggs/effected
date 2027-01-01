/**
 * The Node.js bindings of this package.
 *
 * It is an entry of its own, `@effected/commands/node`, because the main entry imports nothing platform-shaped: the
 * spawner arrives through `R`, and every synchronous form takes its host from the caller.
 *
 * @packageDocumentation
 */

/** Module resolution from someone else's directory, stale-install detection, and the load of an optional module. */
export * as ModuleResolver from "./node/ModuleResolver.js";
/** The host `PrebuiltBinary.resolveSync` runs against on Node. */
export * as NodePrebuiltBinary from "./node/NodePrebuiltBinary.js";
/** The host of `RunOnce`'s synchronous forms on Node, its parts, and the liveness layer of the `Effect` form. */
export * as NodeRunOnce from "./node/NodeRunOnce.js";
/** The spawn `ToolDiscoverySync.make` takes on Node. */
export * as NodeToolDiscoverySync from "./node/NodeToolDiscoverySync.js";
