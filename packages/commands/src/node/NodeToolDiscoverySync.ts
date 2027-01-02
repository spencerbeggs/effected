/**
 * The Node.js spawn for synchronous tool discovery: a `ToolDiscoverySync.SyncSpawn` over `node:child_process`.
 *
 * @example
 * ```ts
 * import { Tool, ToolDiscoverySync } from "@effected/commands";
 * import { NodeToolDiscoverySync } from "@effected/commands/node";
 *
 * const discovery = ToolDiscoverySync.make({ spawn: NodeToolDiscoverySync.spawnSync });
 * discovery.isAvailable(Tool.make("git"));
 * ```
 *
 * @packageDocumentation
 */

import * as ChildProcess from "node:child_process";
import { describe } from "../internal/spawnCause.js";
import type * as ToolDiscoverySync from "../ToolDiscoverySync.js";

/**
 * `ToolDiscoverySync.SyncSpawn` over `node:child_process.spawnSync`.
 *
 * @remarks
 * argv only, never a shell, so a tool name is never interpolated into a
 * command line. stdin is the null device, so a probe can never sit waiting on
 * input, and stderr is discarded — discovery reads stdout and the exit status
 * only. A missing executable comes back as `error` (`ENOENT`), which discovery
 * reads as absence, and so does an argument Node refuses. `error` is a copy of
 * Node's that shows no argument: its message, stack, `code`, `errno`,
 * `syscall` and `path`. No timeout is imposed, matching `ToolDiscovery`; wrap
 * `spawnSync` yourself with one for tools that might hang.
 *
 * @public
 */
export const spawnSync: ToolDiscoverySync.SyncSpawn = (command, args, options) => {
	const failed = (error: unknown) => describe(command, args).cause(error);
	try {
		const result = ChildProcess.spawnSync(command, args, {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			windowsHide: true,
			...(options.cwd === undefined ? {} : { cwd: options.cwd }),
		});
		if (result.error === undefined) return result;
		// Node types `stdout` as a string and answers `null` for a process that never started.
		return { error: failed(result.error), status: result.status, stdout: result.stdout ?? "" };
	} catch (error) {
		return { error: failed(error), status: null, stdout: "" };
	}
};
