/**
 * Test utilities for CLIs built on `effect/cli`: spawn a built bin in a
 * hermetic sandbox and read its exit code and streams as data.
 *
 * @remarks
 * A separate entrypoint so a CLI's runtime import graph never loads test code;
 * see the reachability test beside it.
 *
 * @packageDocumentation
 */
export {
	CliTest,
	CliTestFailure,
	type CliTestRunOptions,
	type RunResult,
	type Sandbox,
	type SpawnedBin,
} from "./CliTest.js";
export { type KeyInput, TestTerminal, type TestTerminalHandle } from "./TestTerminal.js";
