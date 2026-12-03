// Where a command's output goes and how much of it there is, decided once from the audience, the terminal and the
// flags, so every command draws the same way in the same place.

import { CliInteractive, CliRuntime } from "@effected/cli-kit";
import { Audience } from "@effected/env";
import type { Option } from "effect";
import { Effect, Schema } from "effect";
import { Flag } from "effect/cli";
import { resolveFormat } from "./schema/execute.js";

/**
 * Who is reading: a person at a terminal, a person's pipe or a task runner, a CI log, or an agent.
 */
export type Setting = "terminal" | "plain" | "ci" | "agent";

/** How much to print. */
export type Level = "quiet" | "default" | "verbose";

/** What a command needs to know to draw its output. */
export interface Output {
	readonly setting: Setting;
	readonly level: Level;
	readonly format: "human" | "json";
	/** Whether to redraw in place while the command runs. */
	readonly live: boolean;
}

/** `--quiet`, shared by every command that draws a run. */
export const quietFlag = Flag.Boolean("quiet").pipe(
	Flag.withDefault(false),
	Flag.withDescription("Print only errors, what fails CI and the verdict"),
);

/** `--verbose`, shared by every command that draws a run. */
export const verboseFlag = Flag.Boolean("verbose").pipe(
	Flag.withDefault(false),
	Flag.withDescription("Add the files, the resolved config, suppressed diagnostics and whole diffs"),
);

/** `--quiet` and `--verbose` were both given. Exit 64. */
export class ConflictingLevelError extends Schema.TaggedError<ConflictingLevelError>()("ConflictingLevelError", {}) {
	override get message(): string {
		return "--quiet and --verbose cannot be used together";
	}
}

/**
 * The setting, level and format of this run.
 *
 * @remarks
 * An agent or CI audience decides the setting on its own. A person gets `terminal` only with an interactive terminal
 * and human output, and `plain` otherwise, which is also what a task runner's pipe gets. Only `terminal` redraws in
 * place, and not at the quiet level. Both flags together fail {@link ConflictingLevelError}, marked to exit 64.
 */
export const resolveOutput = Effect.fnUntraced(function* (input: {
	readonly quiet: boolean;
	readonly verbose: boolean;
	readonly format: Option.Option<"human" | "json">;
}): Effect.fn.Return<Output, ConflictingLevelError, Audience> {
	if (input.quiet && input.verbose) return yield* Effect.fail(CliRuntime.reported(new ConflictingLevelError(), 64));
	const audience = yield* Audience;
	const interactive = yield* CliInteractive;
	const format = yield* resolveFormat(input.format);
	const level: Level = input.quiet ? "quiet" : input.verbose ? "verbose" : "default";
	const setting: Setting =
		audience.kind === "agent"
			? "agent"
			: audience.kind === "ci"
				? "ci"
				: interactive && format === "human"
					? "terminal"
					: "plain";
	return { setting, level, format, live: setting === "terminal" && level !== "quiet" };
});
