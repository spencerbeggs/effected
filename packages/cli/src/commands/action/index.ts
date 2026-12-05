import { Command } from "effect/cli";
import type { CommandServices, ConflictingLevelError, NoInput } from "../output.js";
import type { WatchUnderCiError } from "../watch.js";
import { makeBuildCommand } from "./build.js";
import type { ActionBuildFailedError, ActionConfigError, ActionInitError, ActionRunError } from "./errors.js";
import type { ActionCommandDeps } from "./execute.js";
import { makeInitCommand } from "./init.js";

/**
 * What `effected action` fails with, across `build` and `init`: the exit codes of each and the two usage refusals. The
 * engine's own failures are all mapped onto these.
 *
 * @public
 */
export type ActionCommandError =
	| ActionBuildFailedError
	| ActionConfigError
	| ActionInitError
	| ActionRunError
	| ConflictingLevelError
	| WatchUnderCiError;

/** `effected action`: the group, closed over the process boundary it runs against. */
export const makeActionCommand = (
	deps: ActionCommandDeps,
): Command.Command<"action", NoInput, NoInput, ActionCommandError, CommandServices> =>
	Command.make("action", {}).pipe(
		Command.withDescription("Scaffold or build the GitHub Action in the working directory, from its effected.toml"),
		Command.withSubcommands([makeBuildCommand(deps), makeInitCommand(deps)]),
	);
