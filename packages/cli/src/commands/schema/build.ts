import { Command } from "effect/cli";
import type { CommandServices, NoInput } from "../output.js";
import type { ExecuteInput, SchemaCommandDeps, SchemaExecuteError } from "./execute.js";
import { execute } from "./execute.js";
import { commandFlags } from "./flags.js";

/** `effected schema build`: generate, gate and write every schema and catalog entry the config declares. */
export const makeBuildCommand = (
	deps: SchemaCommandDeps,
): Command.Command<"build", ExecuteInput, NoInput, SchemaExecuteError, CommandServices> =>
	Command.make("build", commandFlags, (input) => execute("build", input, deps)).pipe(
		Command.withDescription(
			"Generate, gate and write every schema the config declares, its catalog slice, and the merged catalog",
		),
	);
