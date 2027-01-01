// Where a command's output goes and how much of it there is, decided once from the audience, the terminal and the
// flags, so every command draws the same way in the same place.

import type { CliLinks, CliTheme } from "@effected/cli-kit";
import { CliInteractive, CliRuntime, Doc, Glyphs, Render } from "@effected/cli-kit";
import { StepSummary } from "@effected/engine/schema";
import * as Audience from "@effected/env/Audience";
import type * as TerminalEnv from "@effected/env/TerminalEnv";
import * as Console from "effect/Console";
import { Flag } from "effect/cli";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { renderLines } from "../render/Lines.js";
import type { Level, RunView, Setting } from "../render/RunView.js";
import { renderSummary } from "../render/Summary.js";
import { renderDoc } from "../render/ViewDoc.js";

export type { Level, Setting } from "../render/RunView.js";

/**
 * What every command requires of the program it runs in: the audience, theme, links and terminal it draws for, and the
 * filesystem and paths the engine works on.
 *
 * @public
 */
export type CommandServices =
	Audience.Audience | CliLinks | CliTheme | TerminalEnv.TerminalEnv | FileSystem.FileSystem | Path.Path;

/**
 * No flags and no arguments: the input of a group, and what any command below the root adds to its subcommands'
 * context. Core spells it `{}`, which is the same type.
 */
export type NoInput = Record<never, never>;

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

/**
 * `--quiet` and `--verbose` were both given. Exit 64.
 *
 * @public
 */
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
}): Effect.fn.Return<Output, ConflictingLevelError, Audience.Audience> {
	if (input.quiet && input.verbose) return yield* Effect.fail(CliRuntime.reported(new ConflictingLevelError(), 64));
	const audience = yield* Audience.Audience;
	const interactive = yield* CliInteractive;
	// `--format` as given, else what the audience reads: JSON for an agent, human text for a person and for CI.
	const format = Option.getOrElse(input.format, () => (audience.kind === "agent" ? "json" : "human"));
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

/** What {@link emit} is told beside the view and the output. */
export interface EmitOptions {
	/** The one document stdout holds under `--format json`. */
	readonly json?: string;
	/** One line per group on a terminal too, as a watch rebuild prints. Every other setting is always compact. */
	readonly compact?: boolean;
	/** `false` leaves the header and the rows out on a terminal, below a live frame that already drew them. */
	readonly rows?: boolean;
	/** `false` writes no step summary, as under `--watch`. */
	readonly summary?: boolean;
}

/**
 * Prints a finished run for the output, then appends its step summary.
 *
 * @remarks
 * Under `--format json` stdout holds the one document and the report lines go to the logger, so to stderr; under CI
 * they are written to stderr as they are, because the runner reads a workflow command only at the start of a line.
 * A terminal gets the `Doc`; every other setting gets the plain lines, with ASCII marks for an agent. The summary is
 * written here and not in the engine, so a build over MCP inside an Actions step writes none.
 */
export const emit = Effect.fnUntraced(function* (view: RunView, output: Output, options: EmitOptions = {}) {
	const { level, setting } = output;
	const mode = setting === "agent" ? "agent" : setting === "ci" ? "ci" : "plain";
	const lines = Effect.gen(function* () {
		const glyphs = setting === "agent" ? Glyphs.ascii : (yield* Render.context("stdout")).glyphs;
		return renderLines(view, { level, mode, glyphs, compact: true });
	});
	if (output.format === "json") {
		yield* Console.log(options.json ?? "{}");
		const write = setting === "ci" ? Console.error : Effect.logInfo;
		for (const line of yield* lines) yield* write(line);
	} else if (setting === "terminal") {
		const { glyphs } = yield* Render.context("stdout");
		yield* Doc.print(renderDoc(view, { level, rows: options.rows ?? true, compact: options.compact ?? false, glyphs }));
	} else {
		for (const line of yield* lines) yield* Console.log(line);
	}
	if (options.summary !== false) yield* StepSummary.append(renderSummary(view));
});
