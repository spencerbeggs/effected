import type { PlatformError } from "effect";
import { Cause, Clock, Effect, Exit, Metric, Option, Result } from "effect";
import type { ChildProcessSpawner } from "effect/process";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag a command, its arguments,
 * the working directory or the exit code number.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** The tag keys of the spawn instruments. */
const Tag = { exitClass: "exit_class" } as const;

/** One process that reached an end, by how it ended. */
export const spawnCount = Metric.counter("effected.git.spawn.count", {
	description: "Child processes that ended, by exit class",
	attributes: { unit: "{process}" },
	incremental: true,
});

/** The wall-clock duration of one process, from spawn to its end. */
export const spawnDuration = Metric.histogram("effected.git.spawn.duration", {
	description: "Duration of one child process, from spawn to its end",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/**
 * How a process ended. `zero` and `nonzero` are an exit code, `signal` a signal that really ended it, and `cancelled`
 * a wait interrupted before any exit status existed.
 */
export type ExitClass = "zero" | "nonzero" | "signal" | "cancelled";

/** The instant a spawn begins, read from `Clock`. */
export const spawnStart: Effect.Effect<bigint> = Clock.currentTimeNanos;

/**
 * Awaits a process's exit code, counting and timing how it ended.
 *
 * @remarks
 * Behaves as `handle.exitCode` does: same value, same typed failure, same interruption. `start` is `spawnStart`, read
 * before the spawn. The exit handler runs uninterruptibly and its updates are `Effect<void>`, so recording cannot
 * fail, delay an interrupt, or move the error and requirement types. Classes:
 *
 * - a success is `zero` or `nonzero` by the code;
 * - a failure the process's `exitStatus` reports as signalled is `signal` (core fails `exitCode` on a signal, and the
 *   status is already settled by then, so reading it does not wait);
 * - an interruption is `cancelled`, because no exit status existed when the wait was cut off;
 * - any other failure ended nothing observable and is not counted.
 *
 * Duration comes from `Clock`. It assumes the handle's `exitStatus` settles with its `exitCode`, so the read after a
 * failed `exitCode` never waits.
 *
 * `runCollected` waits for the exit beside collecting the output, so a failure reading either stream interrupts the
 * wait and is counted `cancelled`. git's runner sets no output-size limit.
 */
export const observeExit = (
	handle: ChildProcessSpawner.ChildProcessHandle,
	start: bigint,
): Effect.Effect<ChildProcessSpawner.ExitCode, PlatformError.PlatformError> =>
	Effect.onExit(handle.exitCode, (exit) => {
		const classify: Effect.Effect<Option.Option<ExitClass>> = Exit.isSuccess(exit)
			? Effect.succeed(Option.some(exit.value === 0 ? "zero" : "nonzero"))
			: Option.isSome(Cause.findErrorOption(exit.cause))
				? Effect.map(Effect.result(handle.exitStatus), (status) =>
						Result.isSuccess(status) && status.success._tag === "Signaled"
							? Option.some<ExitClass>("signal")
							: Option.none(),
					)
				: Effect.succeed(Exit.hasInterrupts(exit) ? Option.some<ExitClass>("cancelled") : Option.none());
		return Effect.flatMap(classify, (exitClass) =>
			Option.isNone(exitClass)
				? Effect.void
				: Effect.flatMap(Clock.currentTimeNanos, (end) =>
						Effect.andThen(
							Metric.update(Metric.withAttributes(spawnCount, { [Tag.exitClass]: exitClass.value }), 1),
							Metric.update(spawnDuration, Number(end - start) / 1e9),
						),
					),
		);
	});
