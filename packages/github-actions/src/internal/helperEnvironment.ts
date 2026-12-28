// The environment of the programs this package starts for its own work: the
// archivers, the ambient `npm --version` probe and the checkout's `icacls`.
//
// Spelled once, so no helper is handed the action's inputs, saved state,
// runtime tokens or command files. A command a caller gives this package
// (`ActionLogger.command`) is not a helper and keeps the caller's own
// environment.
import * as Effect from "effect/Effect";
import type { ActionEnvironmentShape } from "../ActionEnvironment.js";
import type { WithheldEnv } from "../ChildEnv.js";
import { ChildEnv } from "../ChildEnv.js";
import { isWindowsRunner } from "./runner.js";

/**
 * The action's environment less `ChildEnv.actionAndStepPrivate`, ready to
 * spread into `ChildProcess.make`'s options. Everything else stays, `PATH` and
 * an archiver's own variables (`ZIPOPT`, `TAR_OPTIONS`) included.
 *
 * @internal
 */
export const helperEnvironment = (env: ActionEnvironmentShape): Effect.Effect<WithheldEnv> =>
	Effect.zipWith(env.all, isWindowsRunner(env), (base, windows) =>
		ChildEnv.withhold(base, {
			...ChildEnv.actionAndStepPrivate,
			// Only `win32` changes how a name matches; every other platform
			// compares names exactly, so the runner's OS is all it needs.
			platform: windows ? "win32" : "linux",
		}),
	);
