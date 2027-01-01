/**
 * Test tooling for Language Server bins: `LspProbe`, the packed-install
 * proof that a server boots and completes the LSP lifecycle over stdio, and
 * `LspProcess`, a spawned server a test drives frame by frame, with a stdout
 * hygiene check.
 *
 * @remarks
 * A separate entrypoint, so a runtime import graph never loads test code.
 *
 * @packageDocumentation
 */

/**
 * The smallest proof that an installed Language Server bin boots.
 *
 * @public
 */
export * as LspProbe from "./testing/LspProbe.js";
/**
 * A spawned Language Server a test drives frame by frame.
 *
 * @public
 */
export * as LspProcess from "./testing/LspProcess.js";
/**
 * The failure of the test tooling.
 *
 * @public
 */
export * as LspTestError from "./testing/LspTestError.js";
