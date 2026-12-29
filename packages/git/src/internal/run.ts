import * as SpawnMetrics from "@effected/telemetry/SpawnMetrics";
import * as Clock from "effect/Clock";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Stream from "effect/Stream";
import { spawns } from "./metrics.js";

/**
 * The stdout, stderr, and exit code of one completed run of a `Command`,
 * collected separately (never interleaved).
 */
export interface Collected {
	readonly stdout: string;
	readonly stderr: string;
	readonly exitCode: number;
	/**
	 * stdout as the bytes git wrote, set only by a `bytes` run, whose `stdout` is then `""`: a patch can carry text
	 * that is not UTF-8 (a Latin-1 file), which decoding would replace.
	 */
	readonly bytes?: Uint8Array;
}

/**
 * How long a `git` this package spawns gets to exit after the `SIGTERM` a stopped run sends, before the spawner
 * escalates to `SIGKILL`: the default of `GitRunOptions.forceKillAfter`.
 *
 * @remarks
 * Without it core's spawner waits for the exit with no limit, so a `git` (or a credential helper or hook under it)
 * that ignores `SIGTERM` holds the caller open after its timeout fired. Five seconds is long enough for git to stop
 * cleanly and short enough that a stopped run still ends near its deadline.
 */
const GIT_FORCE_KILL_AFTER = "5 seconds" satisfies Duration.Input;

/** `command` with `forceKillAfter` set, or unchanged when it already carries one (or is a pipeline). */
const withForceKill = (command: ChildProcess.Command): ChildProcess.Command =>
	ChildProcess.isStandardCommand(command) && command.options.forceKillAfter === undefined
		? ChildProcess.make(command.command, command.args, { ...command.options, forceKillAfter: GIT_FORCE_KILL_AFTER })
		: command;

/**
 * Spawns `command` and collects its stdout, stderr, and exit code as a single
 * triple.
 *
 * @remarks
 * Collection is concurrent (`{ concurrency: "unbounded" }`) — this is
 * load-bearing, not a style choice. Reading stdout, stderr, and exit code
 * sequentially can deadlock the moment either pipe's OS buffer fills:
 * upstream `git` blocks writing to a full pipe while nothing is draining it,
 * and the sequential reader that would drain it is still waiting on the
 * *other* stream to finish first.
 *
 * A command with no `forceKillAfter` of its own gets {@link GIT_FORCE_KILL_AFTER}, so every git spawn, the test
 * fixture's included, is killed outright once the grace after `SIGTERM` runs out.
 */
export const runCollected = (
	command: ChildProcess.Command,
	bytes = false,
): Effect.Effect<Collected, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.scoped(
		Effect.gen(function* () {
			const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
			const start = yield* Clock.currentTimeNanos;
			const handle = yield* SpawnMetrics.observeSpawn(spawns, spawner.spawn(withForceKill(command)));
			// { concurrency: "unbounded" } is load-bearing: collecting these three
			// sequentially would deadlock the moment a real OS pipe buffer fills
			// (upstream git blocks writing while nothing drains it, and the
			// sequential reader that would drain it is still waiting on the other
			// stream). No mock test can regress this — it needs a real pipe. The
			// regression guard is the dedicated "runCollected drains stdout and
			// stderr concurrently under simultaneous backpressure on both pipes"
			// test in __test__/integration/Git.int.test.ts (G5) — it puts pressure
			// on BOTH pipes at once, which is what actually discriminates this
			// option; a large-output-on-one-stream case does not.
			const [stdout, stderr, exitCode] = yield* Effect.all(
				[
					bytes ? Stream.mkUint8Array(handle.stdout) : Stream.mkString(Stream.decodeText(handle.stdout)),
					Stream.mkString(Stream.decodeText(handle.stderr)),
					SpawnMetrics.observeExit(spawns, handle, start),
				],
				{ concurrency: "unbounded" },
			);
			return typeof stdout === "string"
				? { stdout, stderr, exitCode: Number(exitCode) }
				: { stdout: "", bytes: stdout, stderr, exitCode: Number(exitCode) };
		}),
	);

/**
 * Whether `command` can be run at all — any COMPLETED run, regardless of exit
 * code, proves the command exists. Only a `PlatformError` (spawn itself
 * failing — e.g. the executable is not found) means `command` is
 * unavailable.
 */
export const available = (
	command: ChildProcess.Command,
): Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner> =>
	runCollected(command).pipe(
		Effect.map(() => true),
		Effect.catch(() => Effect.succeed(false)),
	);
