import type { AudienceFlagInput } from "@effected/cli-kit";
import { CliAudience } from "@effected/cli-kit";
import { Command } from "effect/cli";
import type { ActionCommandDeps } from "./action/execute.js";
import type { ActionCommandError } from "./action/index.js";
import { makeActionCommand } from "./action/index.js";
import type { CommandServices } from "./output.js";
import type { PackageCommandDeps, PackageCommandError } from "./package/execute.js";
import { makePackageCommand } from "./package/index.js";
import type { SchemaCommandDeps } from "./schema/execute.js";
import type { SchemaCommandError } from "./schema/index.js";
import { makeSchemaCommand } from "./schema/index.js";

/**
 * What every command is given by the process boundary, and the test seams.
 *
 * @public
 */
export type CommandDeps = SchemaCommandDeps & PackageCommandDeps & ActionCommandDeps;

/**
 * What a run of the command tree fails with, before `CliRuntime.main` turns it into an exit code.
 *
 * @public
 */
export type CommandError = SchemaCommandError | PackageCommandError | ActionCommandError;

/**
 * The `effected` command tree, closed over the process boundary it runs against: `main` hands in the process values, a
 * test its own. The audience flags are shared on the root so every subcommand accepts them.
 *
 * @public
 */
export const makeRootCommand = (
	deps: CommandDeps,
): Command.Command<"effected", AudienceFlagInput, AudienceFlagInput, CommandError, CommandServices> =>
	Command.make("effected", {}).pipe(
		Command.withDescription("The effected tool: a toolchain for Effect v4 applications."),
		Command.withSharedFlags(CliAudience.flags()),
		Command.withSubcommands([makeSchemaCommand(deps), makePackageCommand(deps), makeActionCommand(deps)]),
	);
