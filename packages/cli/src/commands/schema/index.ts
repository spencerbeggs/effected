import { Command } from "effect/cli";
import type { CommandServices, NoInput } from "../output.js";
import { makeBuildCommand } from "./build.js";
import { makeCheckCommand } from "./check.js";
import type { SchemaCommandDeps, SchemaExecuteError } from "./execute.js";
import type { SchemaValidateError } from "./validate.js";
import { makeValidateCommand } from "./validate.js";

/**
 * What `effected schema` fails with, across `build`, `check` and `validate`.
 *
 * @public
 */
export type SchemaCommandError = SchemaExecuteError | SchemaValidateError;

/** `effected schema`: the group, closed over the process boundary it runs against. */
export const makeSchemaCommand = (
	deps: SchemaCommandDeps,
): Command.Command<"schema", NoInput, NoInput, SchemaCommandError, CommandServices> =>
	Command.make("schema", {}).pipe(
		Command.withDescription(
			"Build and check SchemaStore-shaped JSON Schema documents from a schemastore.config.ts, and validate payloads against them",
		),
		Command.withSubcommands([makeBuildCommand(deps), makeCheckCommand(deps), makeValidateCommand(deps)]),
	);
