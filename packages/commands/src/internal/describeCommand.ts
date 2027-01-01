// What an error and a span may say about a core `Command`, pipelines included.
// Apart from `commandError.ts`, so a module that needs the stand-in alone loads no `effect/process`.

import { ChildProcess } from "effect/process";
import type * as Redacted from "effect/Redacted";
import * as Redaction from "../Redaction.js";
import type { Described } from "./spawnCause.js";
import { describe } from "./spawnCause.js";

/** What an error may say about `command`: its program, its arguments and the platform's failure to start it, scrubbed. */
export const describeCommand = (
	command: ChildProcess.Command,
	secrets?: ReadonlyArray<Redacted.Redacted<string>> | undefined,
): Described => {
	if (ChildProcess.isStandardCommand(command)) return describe(command.command, command.args, secrets);
	// A pipeline has no single argv: the error names what ran, with every part's arguments dropped rather than merged.
	const parts = partsOf(command);
	const programs = parts.map((part) => part.command).join(" | ");
	return describe(
		programs,
		[],
		secrets,
		parts.flatMap((part) => part.args),
	);
};

/** The commands of a pipeline, first to last; a standard command is its own only one. */
const partsOf = (command: ChildProcess.Command): ReadonlyArray<ChildProcess.StandardCommand> =>
	ChildProcess.isStandardCommand(command) ? [command] : [...partsOf(command.left), ...partsOf(command.right)];

/** Captured text as an error should store it. */
export const safeText = (text: string, secrets: ReadonlyArray<Redacted.Redacted<string>> | undefined): string =>
	Redaction.apply(text, secrets ?? []);
