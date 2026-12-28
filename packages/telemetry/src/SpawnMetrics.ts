import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Metric from "effect/Metric";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import type { ChildProcessSpawner } from "effect/process";
import * as Result from "effect/Result";

/**
 * How a spawn ended, the value of the `exit_class` tag.
 *
 * @remarks
 * `zero` and `nonzero` are an exit code, `signal` a signal that really ended the process, `cancelled` a wait
 * interrupted before any exit status existed, and `spawn_failed` a spawn that produced no process.
 *
 * @public
 */
export type SpawnExitClass = "zero" | "nonzero" | "signal" | "cancelled" | "spawn_failed";

/**
 * The subprocess instruments of one package, which it declares itself and hands to {@link observeSpawn},
 * {@link observeExit} and {@link observeExitStatus}.
 *
 * @remarks
 * Only the recording is shared: the instruments, their names and their boundaries stay the caller's.
 *
 * @example
 * ```ts
 * import type { SpawnInstruments } from "@effected/telemetry";
 * import { Metric } from "effect";
 *
 * export const spawns = {
 *   count: Metric.counter("myapp.spawn.count", { attributes: { unit: "{process}" }, incremental: true }),
 *   duration: Metric.histogram("myapp.spawn.duration", {
 *     attributes: { unit: "s" },
 *     boundaries: [0.1, 1, 10, 60],
 *   }),
 * } satisfies SpawnInstruments;
 * ```
 *
 * @public
 */
export interface SpawnInstruments {
	/** The spawn counter, updated once per spawn with `exit_class`. */
	readonly count: Metric.Counter<number>;
	/** The duration histogram, in seconds, updated once per process that ended, with no tag. */
	readonly duration: Metric.Histogram<number>;
}

/** The tag keys of the spawn instruments. */
const Tag = { exitClass: "exit_class" } as const;

/**
 * Starts a process, counting a spawn that produces none.
 *
 * @remarks
 * Behaves as `spawn` does: same handle, same typed failure, same interruption and requirements. A typed failure (a
 * missing executable, a permission refusal) is counted once as `spawn_failed`. An interrupted spawn and a defect are
 * not counted. No duration is recorded for a spawn that failed, because it has no process to time, so the histogram's
 * count is the processes that ended.
 *
 * @param instruments - The caller's instruments.
 * @param spawn - The spawn, such as `spawner.spawn(command)`.
 *
 * @public
 */
export const observeSpawn = <E, R>(
	instruments: SpawnInstruments,
	spawn: Effect.Effect<ChildProcessSpawner.ChildProcessHandle, E, R>,
): Effect.Effect<ChildProcessSpawner.ChildProcessHandle, E, R> =>
	Effect.tapError(spawn, () =>
		Metric.update(
			Metric.withAttributes(instruments.count, { [Tag.exitClass]: "spawn_failed" satisfies SpawnExitClass }),
			1,
		),
	);

/** Counts one ended process under `exitClass` and times it from `start`. */
const recordEnd = (instruments: SpawnInstruments, exitClass: SpawnExitClass, start: bigint): Effect.Effect<void> =>
	Effect.flatMap(Clock.currentTimeNanos, (end) =>
		Effect.andThen(
			Metric.update(Metric.withAttributes(instruments.count, { [Tag.exitClass]: exitClass }), 1),
			Metric.update(instruments.duration, Number(end - start) / 1e9),
		),
	);

/**
 * Awaits a process's exit status, counting and timing how it ended.
 *
 * @remarks
 * Behaves as `handle.exitStatus` does: same value, same typed failure, same interruption. The exit handler runs
 * uninterruptibly and its updates cannot fail, so recording never delays an interrupt or moves the types. An `Exited`
 * status is `zero` or `nonzero` by its code, a `Signaled` one is `signal`, and an interruption is `cancelled`, because
 * no exit status existed when the wait was cut off. A failure ended nothing observable and is not counted. The
 * duration is read from `Clock`.
 *
 * @param instruments - The caller's instruments.
 * @param handle - The running process.
 * @param start - `Clock.currentTimeNanos`, read before the spawn.
 *
 * @public
 */
export const observeExitStatus = (
	instruments: SpawnInstruments,
	handle: ChildProcessSpawner.ChildProcessHandle,
	start: bigint,
): Effect.Effect<ChildProcessSpawner.ExitStatus, PlatformError.PlatformError> =>
	Effect.onExit(handle.exitStatus, (exit) => {
		const exitClass: SpawnExitClass | undefined = Exit.isSuccess(exit)
			? exit.value._tag === "Signaled"
				? "signal"
				: exit.value.code === 0
					? "zero"
					: "nonzero"
			: Exit.hasInterrupts(exit)
				? "cancelled"
				: undefined;
		return exitClass === undefined ? Effect.void : recordEnd(instruments, exitClass, start);
	});

/**
 * Awaits a process's exit code, counting and timing how it ended.
 *
 * @remarks
 * Behaves as `handle.exitCode` does: same value, same typed failure, same interruption. It classes an end as
 * {@link observeExitStatus} does. Core fails `exitCode` when a signal ended the process, so a failure the handle's
 * `exitStatus` reports as signalled is `signal`, and any other failure is not counted. That reading never waits for a
 * handle whose `exitStatus` settles with its `exitCode`, as core's do.
 *
 * @param instruments - The caller's instruments.
 * @param handle - The running process.
 * @param start - `Clock.currentTimeNanos`, read before the spawn.
 *
 * @public
 */
export const observeExit = (
	instruments: SpawnInstruments,
	handle: ChildProcessSpawner.ChildProcessHandle,
	start: bigint,
): Effect.Effect<ChildProcessSpawner.ExitCode, PlatformError.PlatformError> =>
	Effect.onExit(handle.exitCode, (exit) => {
		if (Exit.isSuccess(exit)) return recordEnd(instruments, exit.value === 0 ? "zero" : "nonzero", start);
		if (Option.isSome(Cause.findErrorOption(exit.cause))) {
			return Effect.flatMap(Effect.result(handle.exitStatus), (status) =>
				Result.isSuccess(status) && status.success._tag === "Signaled"
					? recordEnd(instruments, "signal", start)
					: Effect.void,
			);
		}
		return Exit.hasInterrupts(exit) ? recordEnd(instruments, "cancelled", start) : Effect.void;
	});
