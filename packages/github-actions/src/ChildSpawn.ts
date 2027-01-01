import * as SpanSeal from "@effected/telemetry/SpanSeal";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type * as Scope from "effect/Scope";
import type { RunnerFileName, WithheldVariables, WithholdOptions } from "./ChildEnv.js";
import { ChildEnv } from "./ChildEnv.js";

/**
 * What {@link ChildSpawn.options} builds a child's command options from.
 *
 * @remarks
 * `platform`, `set`, `prependBasePath` and `prependPath` are
 * {@link ChildEnv.withhold}'s and mean exactly what they mean there. The
 * environment is built in this order: the removal, `prependBasePath`, `set`,
 * `share`, then `prependPath`. So `set` may re-grant a withheld name, a
 * `PATH` in `set` replaces a `prependBasePath` prepend, and `prependPath`
 * prepends to whatever `PATH` is left. **A shared name is the step's own,
 * whatever `set` says**: an entry in `set` for a name in `share` is
 * overridden, so a throwaway file made without the same `share` list can
 * never stand in for a file the child was meant to share.
 *
 * @public
 */
export interface ChildSpawnOptions
	extends Pick<WithholdOptions, "platform" | "set" | "prependPath" | "prependBasePath"> {
	/** The environment the child is built from: in an action, `ActionEnvironment`'s `all`. */
	readonly base: Readonly<Record<string, string | undefined>>;
	/**
	 * Runner files the child is handed the step's own value of, from `base`,
	 * whatever `withhold` says.
	 *
	 * @remarks
	 * Each name is set to `base`'s value (on `win32`, under whatever casing
	 * `base` spells it), or left absent when `base` holds none. It is applied
	 * after `set`, so it wins over an entry there for the same name: to give
	 * the child a value of your own for a runner file, set it and leave it out
	 * of `share`. {@link ChildSpawn.isolated} makes the throwaway files and
	 * these options from one list; to pair the two primitives yourself, pass
	 * the same list to {@link ChildSpawn.isolateRunnerFiles}.
	 *
	 * Only a {@link ChildEnv.runnerFiles} name is shared. The type admits no
	 * other, and any other name that reaches it anyway (from JavaScript, or
	 * through a cast) is ignored: `share` never hands a child a credential, an
	 * input or any other withheld variable.
	 */
	readonly share?: ReadonlyArray<RunnerFileName>;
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
 * The options {@link ChildSpawn.isolateRunnerFiles} takes.
 *
 * @public
 */
export interface IsolateRunnerFilesOptions {
	/**
	 * Runner files to leave shared: no stand-in is made for them, and the
	 * overlay leaves them out.
	 *
	 * @remarks
	 * Pass the same list as {@link ChildSpawnOptions.share}, which hands the
	 * child the step's own value of each, or use {@link ChildSpawn.isolated},
	 * which takes the list once. Only a
	 * {@link ChildSpawn.replaceableRunnerFiles} name has a stand-in to leave
	 * out; any other name that reaches the list (from JavaScript, or through a
	 * cast) is ignored.
	 */
	readonly share?: ReadonlyArray<RunnerFileName>;
}

/**
 * What {@link ChildSpawn.isolated} takes: {@link ChildSpawnOptions}, or the
 * same without `cwd` and with `scratchCwd: true`.
 *
 * @remarks
 * With `scratchCwd: true` the child's working directory is a fresh, empty
 * directory made beside the throwaway runner files and removed with them, so
 * a command that must not run in the workspace gets a directory of the same
 * lifetime from the same call. A `cwd` of the caller's own cannot be given
 * with it: the two would name two working directories.
 *
 * @public
 */
export type ChildSpawnIsolatedOptions =
	| (ChildSpawnOptions & {
			/** Leave the working directory to `cwd`, or to the spawner's default. */
			readonly scratchCwd?: false | undefined;
	  })
	| (Omit<ChildSpawnOptions, "cwd"> & {
			/**
			 * Make an empty scratch directory under the throwaway directory and pass it as `cwd`; the
			 * enclosing scope removes it with the runner files.
			 */
			readonly scratchCwd: true;
			/** Never given with `scratchCwd`. */
			readonly cwd?: undefined;
	  });

/**
 * What {@link ChildSpawn.isolated} answers: the throwaway files and the command options that point the child at them.
 *
 * @public
 */
export interface IsolatedChildSpawn {
	/**
	 * Each replaced runner file's variable mapped to its throwaway file's path, as
	 * {@link ChildSpawn.isolateRunnerFiles} answers: read what the child wrote from these before the scope closes.
	 */
	readonly files: Readonly<Record<string, string>>;
	/**
	 * The child's command options, from {@link ChildSpawn.options}, with the files laid under the caller's `set`.
	 * Under `scratchCwd: true`, `options.cwd` is the scratch directory: put the child's inputs there before it
	 * runs, and read its outputs back before the scope closes.
	 */
	readonly options: ChildSpawnCommandOptions;
}

/** The names in `share` that are runner files: any other is ignored, so sharing can never re-grant a private variable. */
const sharedRunnerFiles = (share: ReadonlyArray<string> | undefined): ReadonlyArray<string> =>
	(share ?? []).filter((name) => ChildEnv.runnerFiles.includes(name));

/** `base`'s value of `name`: on `win32` under any casing, as the child's own lookup finds it. */
const baseValue = (
	base: Readonly<Record<string, string | undefined>>,
	name: string,
	platform: string,
): string | undefined =>
	platform === "win32"
		? Object.entries(base).find(([key, value]) => value !== undefined && key.toUpperCase() === name)?.[1]
		: base[name];

/**
 * The throwaway runner files in a fresh directory under `directory`, removed best-effort when the scope closes:
 * that directory and the overlay pointing at its files. `isolateRunnerFiles` answers the overlay alone, and
 * `isolated` also makes its scratch working directory in the same directory.
 */
const runnerFiles = (directory: string, share: ReadonlyArray<string> | undefined) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		yield* fs.makeDirectory(directory, { recursive: true });
		// Not `makeTempDirectoryScoped`: its release dies when the removal fails, after the child has already exited.
		const holder = yield* Effect.acquireRelease(fs.makeTempDirectory({ directory, prefix: "runner-files-" }), (made) =>
			fs
				.remove(made, { recursive: true })
				.pipe(Effect.catchCause(() => Effect.logDebug("ChildSpawn: the throwaway runner files could not be removed"))),
		);
		const shared = sharedRunnerFiles(share);
		const names = ChildSpawn.replaceableRunnerFiles.filter((name) => !shared.includes(name));
		const entries = yield* Effect.forEach(names, (name) => {
			const file = path.join(holder, name);
			return Effect.as(fs.writeFileString(file, ""), [name, file] as const);
		});
		const overlay: Readonly<Record<string, string>> = Object.fromEntries(entries);
		return { holder, overlay };
	});

/** The scratch working directory's name inside the runner files' directory: no runner file is named so. */
const SCRATCH_CWD = "cwd";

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
 * Under `Run`, pass the same grace as `Run.Options.killGrace`:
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
	 *   then `set`, `share` and `prependPath`. A child given the default holds
	 *   no path to the step's outputs, environment, `PATH`, saved state, job
	 *   summary or declared artifacts. To give it files of its own, use
	 *   {@link ChildSpawn.isolated}, which makes them and these options from
	 *   one `share` list; or pass {@link ChildSpawn.isolateRunnerFiles}' answer
	 *   as `set` and give both calls the same `share` list. A name in `share`
	 *   is the step's own whatever `set` says.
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
		const { base, withhold, cwd, killGrace, share, set, ...overlay } = options;
		const shared = Object.fromEntries(
			sharedRunnerFiles(share).map((name) => [name, baseValue(base, name, options.platform)] as const),
		);
		// The shared names last: a `set` entry for one, such as an overlay made without the same `share`, never replaces
		// the step's own file.
		const environment = ChildEnv.withhold(base, {
			...(withhold ?? ChildEnv.actionAndStepPrivate),
			...overlay,
			set: { ...set, ...shared },
		});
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
	 * {@link ChildSpawn.replaceableRunnerFiles} but the shared ones, and answers
	 * the `set` overlay that points a child at them.
	 *
	 * @remarks
	 * The files go in a fresh directory of their own under `directory`, which
	 * is created when missing, so two children never share one. Closing the
	 * scope removes that directory and the files; `directory` itself stays.
	 * Each file is named after its variable, and the answer maps each variable
	 * to its file's path. Read what the child wrote from those paths before the
	 * scope closes.
	 *
	 * **The removal is best-effort, and never fails the caller.** A child can
	 * leave the directory impossible to remove: it took the directory's write
	 * permission away, it left a file another user owns, or a process it left
	 * behind is still writing into it. A removal that fails or dies is logged
	 * at `Debug` as one fixed line, which names no path, and the scope closes
	 * with the exit it was given, so the caller's own success or failure stands.
	 * The directory is then left under `directory` for the runner's cleanup of
	 * its temporary directory.
	 *
	 * Pass the answer as `set` to {@link ChildSpawn.options} or
	 * {@link ChildEnv.withhold}: `set` re-grants a withheld name, so the child
	 * receives the stand-ins even under {@link ChildEnv.actionAndStepPrivate}.
	 *
	 * To share a file on purpose, name it in `options.share` here and in
	 * {@link ChildSpawnOptions.share}, or make both through
	 * {@link ChildSpawn.isolated}: no stand-in is made for it, and the child
	 * is handed the step's own. A shared name given here but not to `options`
	 * leaves the child with no value for it. `GITHUB_STEP_SUMMARY` is the usual one: a
	 * command that adds to the job summary, as a `run:` step can, needs the
	 * step's own. Sharing `GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH` or
	 * `GITHUB_STATE` lets the child write the action's outputs, the job's
	 * environment and `PATH`, or the state the action's later phases read.
	 *
	 * @example
	 * ```ts
	 * import type { RunnerFileName } from "@effected/github-actions";
	 * import { ActionEnvironment, ChildSpawn } from "@effected/github-actions";
	 * import { Effect } from "effect";
	 *
	 * const share: ReadonlyArray<RunnerFileName> = ["GITHUB_STEP_SUMMARY"];
	 * const options = Effect.gen(function* () {
	 *   const base = yield* (yield* ActionEnvironment).all;
	 *   const files = yield* ChildSpawn.isolateRunnerFiles("/home/runner/work/_temp/child", { share });
	 *   return ChildSpawn.options({ base, platform: process.platform, share, set: files });
	 * });
	 * ```
	 */
	static readonly isolateRunnerFiles = Effect.fn("effected.github_actions.ChildSpawn.isolateRunnerFiles")(function* (
		directory: string,
		options?: IsolateRunnerFilesOptions,
	) {
		return (yield* runnerFiles(directory, options?.share)).overlay;
	}, SpanSeal.seal);

	/**
	 * Throwaway runner files for one child and the command options that point
	 * it at them, made from one `share` list: {@link ChildSpawn.isolateRunnerFiles}
	 * and {@link ChildSpawn.options} in one call, so the two can never be
	 * handed different lists.
	 *
	 * @remarks
	 * The files are made as `isolateRunnerFiles(directory, { share })` makes
	 * them, in a fresh directory under `directory` that the enclosing scope
	 * removes, best-effort. The options are `ChildSpawn.options(options)` with
	 * the files laid under `options.set`: the order is the removal,
	 * `prependBasePath`, the throwaway files, the caller's `set`, `share`, then
	 * `prependPath`. So a caller's `set` entry may still replace a throwaway
	 * file on purpose, and a shared name is always the step's own.
	 *
	 * The secret-safety rule is `share`'s: only a {@link ChildEnv.runnerFiles}
	 * name is shared, and any other name that reaches the list is ignored.
	 *
	 * **`scratchCwd: true`** also makes an empty directory beside the files and
	 * passes it as `cwd`, for a command that must not run in the workspace. It
	 * is removed with the files when the scope closes, best-effort as they
	 * are, so read what the child wrote there before then. It is the
	 * throwaway directory's own, so a child that runs there can see its runner
	 * files one level up, which it is handed the paths of anyway.
	 *
	 * @example
	 * ```ts
	 * import { ActionEnvironment, ChildSpawn } from "@effected/github-actions";
	 * import { Effect } from "effect";
	 * import { ChildProcess } from "effect/process";
	 *
	 * const command = Effect.gen(function* () {
	 *   const base = yield* (yield* ActionEnvironment).all;
	 *   const { options } = yield* ChildSpawn.isolated("/home/runner/work/_temp/child", {
	 *     base,
	 *     platform: process.platform,
	 *     share: ["GITHUB_STEP_SUMMARY"],
	 *   });
	 *   return ChildProcess.make("pnpm", ["build"], options);
	 * });
	 * ```
	 */
	static readonly isolated = (
		directory: string,
		options: ChildSpawnIsolatedOptions,
	): Effect.Effect<IsolatedChildSpawn, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path | Scope.Scope> =>
		Effect.gen(function* () {
			const { scratchCwd, cwd: given, ...spawn } = options;
			const { holder, overlay: files } = yield* runnerFiles(directory, spawn.share);
			let cwd = given;
			if (scratchCwd === true) {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				cwd = path.join(holder, SCRATCH_CWD);
				yield* fs.makeDirectory(cwd);
			}
			return {
				files,
				options: ChildSpawn.options({
					...spawn,
					...(cwd === undefined ? {} : { cwd }),
					set: { ...files, ...spawn.set },
				}),
			};
		}).pipe(SpanSeal.seal, Effect.withSpan("effected.github_actions.ChildSpawn.isolated"));
}
