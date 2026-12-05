import { Command } from "effect/cli";
import type { CommandServices, NoInput } from "../output.js";
import { makeBuildCommand } from "./build.js";
import type { PackageCommandDeps, PackageCommandError } from "./execute.js";

/** `effected package`: the group, closed over the process boundary it runs against. */
export const makePackageCommand = (
	deps: PackageCommandDeps,
): Command.Command<"package", NoInput, NoInput, PackageCommandError, CommandServices> =>
	Command.make("package", {}).pipe(
		Command.withDescription("Build the package in the working directory from its effected.toml"),
		Command.withSubcommands([makeBuildCommand(deps)]),
	);
