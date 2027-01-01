// The runtime vocabulary on its own, so a module that needs only the name
// (the distribution tables) does not pull in the resolution model and the Node
// schedule behind it.

import * as Schema from "effect/Schema";

/**
 * The JavaScript runtime a resolver targets.
 *
 * @public
 */
export const JsRuntime = Schema.Literals(["node", "bun", "deno"]);

/**
 * The JavaScript runtime a resolver targets.
 *
 * @public
 */
export type JsRuntime = typeof JsRuntime.Type;
