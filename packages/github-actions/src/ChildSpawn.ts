import type { Duration } from "effect";
import { Effect, FileSystem, Path } from "effect";
import type { WithheldVariables, WithholdOptions } from "./ChildEnv.js";
import { ChildEnv } from "./ChildEnv.js";

/**
 * What {@link ChildSpawn.options} builds a child's command options from.
 *
 * @remarks
 * `platform`, `set` and `prependPath` are {@link ChildEnv.withhold}'s and mean
 * exactly what they mean there: `set` is applied after the removal and may
 * re-grant a withheld name, and `prependPath` is applied last.
 *
 * @public
 */
export interface ChildSpawnOptions extends Pick<WithholdOptions, "platform" | "set" | "prependPath"> {
	/** The environment the child is built from: in an action, `ActionEnvironment`'s `all`. */
	readonly base: Readonly<Record<string, string | undefined>>;
	/**
	 * The variables left out of the child's environment. Defaults to
	 * {@link ChildEnv.actionAndStepPrivate}: the action's credentials, inputs
	 * and saved state, and every runner file.
	 *
	 * @remarks
	 * A value replaces the default whole, so start from a preset:
	 * `{ names: [...ChildEnv.actionAndStepPrivate.names, "NPM_TOKEN"], prefixes: ChildEnv.actionAndStepPrivate.prefixes }`.
	 */
	readonly withhold?: WithheldVariables;
	/** The child's working directory. Left unset, the spawner's default applies. */
	readonly cwd?: string;
	/**
	 * How long the child's process group has to exit after its first signal
	 * before it is sent `SIGKILL`. Defaults to {@link ChildSpawn.defaultKillGrace}.
	 */
	readonly killGrace?: Duration.Input;
}

/**
 * The command options {@link ChildSpawn.options} answers: a whole
 * `ChildProcess.CommandOptions` value, ready for `ChildProcess.make`.
 *
 * @public
 */
export interface ChildSpawnCommandOptions {
	/** The child's complete environment, from {@link ChildEnv.withhold}. */
	readonly env: Readonly<Record<string, string>>;
	/** Always `false`: with `true` the spawner merges the parent's block back in, and every withheld variable returns. */
	readonly extendEnv: false;
	/** The child's working directory, present only when one was given. */
	readonly cwd?: string;
	/** Always `"ignore"`: an action has no terminal to hand a child, and a child waiting on input would hang the step. */
	readonly stdin: "ignore";
	/** Always `"inherit"`: the child writes into the step's log directly. */
	readonly stdout: "inherit";
	/** Always `"inherit"`: the child writes into the step's log directly. */
	readonly stderr: "inherit";
	/** The kill grace: how long the process group has after its first signal before `SIGKILL`. */
	readonly forceKillAfter: Duration.Input;
}

/**
 * Spawning a child the way an action spawns one: core `ChildProcess` command
 * options with an action's defaults, and throwaway runner files the child can
 * write instead of the step's own.
 *
 * @remarks
 * {@link ChildSpawn.options} is a pure value builder and wraps no runner: pass
 * its answer to `ChildProcess.make` and spawn the command however the caller
 * spawns, through core's `ChildProcessSpawner` or `@effected/commands`'s
 * `Run`. {@link ChildSpawn.isolateRunnerFiles} answers the `set` overlay that
 * points the child at files of its own.
 *
 * Under `Run`, pass the same grace as `RunOptions.killGrace`:
 * `Run.exitCode(command, { timeout, killGrace })`. The command's
 * `forceKillAfter` bounds the spawner's own release, when the spawn's scope
 * closes on an interruption from outside the run; `killGrace` bounds the
 * run's timeout on the Effect `Clock`. `Run` copies its grace onto a command
 * that sets no `forceKillAfter`, and leaves this one's in place.
 *
 * @example
 * ```ts
 * import { ActionEnvironment, ChildSpawn } from "@effected/github-actions";
 * import { Effect } from "effect";
 * import { ChildProcess } from "effect/process";
 *
 * const command = Effect.gen(function* () {
 *   const environment = yield* ActionEnvironment;
 *   const files = yield* ChildSpawn.isolateRunnerFiles("/home/runner/work/_temp/build");
 *   return ChildProcess.make("pnpm", ["build"], ChildSpawn.options({
 *     base: yield* environment.all,
 *     platform: process.platform,
 *     set: files,
 *   }));
 * });
 * ```
 *
 * @public
 */
export class ChildSpawn {
	private constructor() {}

	/** Five seconds: the grace {@link ChildSpawn.options} gives a child when the caller names none. */
	static readonly defaultKillGrace: Duration.Input = "5 seconds";

	/**
	 * A child's command options with an action's defaults: its standard input
	 * ignored, its output inherited into the step's log, the action's private
	 * variables and the runner files withheld, and a kill grace.
	 *
	 * @remarks
	 * - **The environment** is {@link ChildEnv.withhold} over `base`, withholding
	 *   {@link ChildEnv.actionAndStepPrivate} unless `withhold` says otherwise,
	 *   then `set` and `prependPath`. A child given the default holds no path to
	 *   the step's outputs, environment, `PATH`, saved state, job summary or
	 *   declared artifacts. To give it files of its own, pass
	 *   {@link ChildSpawn.isolateRunnerFiles}'s answer as `set`; to share one of
	 *   the step's own on purpose, name it in `set` with `base`'s value:
	 *   `set: { ...files, GITHUB_STEP_SUMMARY: base.GITHUB_STEP_SUMMARY }`.
	 * - **Its own process group** is the Node spawner's default on POSIX
	 *   (`detached` unset), so the kill reaches the child's descendants. The
	 *   options leave `detached` unset: `true` on Windows would open the child a
	 *   console of its own.
	 * - **`forceKillAfter`** is `killGrace`, five seconds by default. Without it
	 *   a closing scope sends `SIGTERM` and waits on a group that ignores it
	 *   with no limit.
	 *
	 * The answer sets no `shell`: add `shell: true` where
	 * {@link ChildEnv.needsShell} says so. To capture output instead, spread the
	 * answer and set `stdout` or `stderr` after it.
	 *
	 * @example
	 * ```ts
	 * import { ChildSpawn } from "@effected/github-actions";
	 * import { ChildProcess } from "effect/process";
	 *
	 * const command = ChildProcess.make("bash", ["-eo", "pipefail", "-c", "make"], ChildSpawn.options({
	 *   base: process.env,
	 *   platform: process.platform,
	 *   cwd: "/home/runner/work/repo/repo",
	 * }));
	 * ```
	 */
	static options(options: ChildSpawnOptions): ChildSpawnCommandOptions {
		const { base, withhold, cwd, killGrace, ...overlay } = options;
		const environment = ChildEnv.withhold(base, { ...(withhold ?? ChildEnv.actionAndStepPrivate), ...overlay });
		return {
			...environment,
			...(cwd === undefined ? {} : { cwd }),
			stdin: "ignore",
			stdout: "inherit",
			stderr: "inherit",
			forceKillAfter: killGrace ?? ChildSpawn.defaultKillGrace,
		};
	}

	/**
	 * The runner files a throwaway stand-in can replace: every
	 * {@link ChildEnv.runnerFiles} name but `GITHUB_ARTIFACTS_LIST`.
	 *
	 * @remarks
	 * Each of these is a file the runner reads back after the step, so an empty
	 * file in its place takes the child's writes and the step never sees them.
	 * `GITHUB_ARTIFACTS_LIST` is the exception: the runner's read-only view of
	 * the attestation subjects declared so far. An empty stand-in would tell the
	 * child that none are, so it stays withheld, or the caller shares the real
	 * one through `set`.
	 */
	static readonly replaceableRunnerFiles: ReadonlyArray<string> = ChildEnv.runnerFiles.filter(
		(name) => name !== "GITHUB_ARTIFACTS_LIST",
	);

	/**
	 * Creates an empty throwaway file for every name in
	 * {@link ChildSpawn.replaceableRunnerFiles}, and answers the `set` overlay
	 * that points a child at them.
	 *
	 * @remarks
	 * The files go in a fresh directory of their own under `directory`, which
	 * is created when missing, so two children never share one. Closing the
	 * scope removes that directory and the files; `directory` itself stays.
	 * Each file is named after its variable, and the answer maps each variable
	 * to its file's path. Read what the child wrote from those paths before the
	 * scope closes.
	 *
	 * Pass the answer as `set` to {@link ChildSpawn.options} or
	 * {@link ChildEnv.withhold}: `set` re-grants a withheld name, so the child
	 * receives the stand-ins even under {@link ChildEnv.actionAndStepPrivate}.
	 *
	 * Share a file on purpose by laying `base`'s value over the answer.
	 * `GITHUB_STEP_SUMMARY` is the usual one: a command that adds to the job
	 * summary, as a `run:` step can, needs the step's own. Sharing
	 * `GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH` or `GITHUB_STATE` lets the
	 * child write the action's outputs, the job's environment and `PATH`, or the
	 * state the action's later phases read.
	 *
	 * @example
	 * ```ts
	 * import { ActionEnvironment, ChildSpawn } from "@effected/github-actions";
	 * import { Effect } from "effect";
	 *
	 * const options = Effect.gen(function* () {
	 *   const base = yield* (yield* ActionEnvironment).all;
	 *   const files = yield* ChildSpawn.isolateRunnerFiles("/home/runner/work/_temp/child");
	 *   return ChildSpawn.options({
	 *     base,
	 *     platform: process.platform,
	 *     set: { ...files, GITHUB_STEP_SUMMARY: base.GITHUB_STEP_SUMMARY },
	 *   });
	 * });
	 * ```
	 */
	static readonly isolateRunnerFiles = Effect.fn("effected.github_actions.ChildSpawn.isolateRunnerFiles")(function* (
		directory: string,
	) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		yield* fs.makeDirectory(directory, { recursive: true });
		const holder = yield* fs.makeTempDirectoryScoped({ directory, prefix: "runner-files-" });
		const entries = yield* Effect.forEach(ChildSpawn.replaceableRunnerFiles, (name) => {
			const file = path.join(holder, name);
			return Effect.as(fs.writeFileString(file, ""), [name, file] as const);
		});
		const overlay: Readonly<Record<string, string>> = Object.fromEntries(entries);
		return overlay;
	});
}
