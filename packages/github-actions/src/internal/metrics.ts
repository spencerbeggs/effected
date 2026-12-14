import type { HttpInstruments } from "@effected/http";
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
 * the working directory, the exit code number, a URL, a host, a cache key, an artifact name or a status code number.
 *
 * The HTTP instruments are recorded through `@effected/http`'s `HttpMetrics`, which holds the tag rule every kit
 * package shares; {@link outbound} hands it this package's instruments, through `internal/outbound.ts` so that a
 * module recording only spawns never reaches `@effected/http`. The spawn instruments are recorded here: the
 * three copies of `observeSpawn` and `observeExit` (`commands`, `git` and this package) are held together by the root
 * `spawn-metrics-copies` test.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** The tag keys of the spawn instruments. */
const Tag = { exitClass: "exit_class" } as const;

/** One spawn, by how its process ended or that it never started. */
export const spawnCount = Metric.counter("effected.github_actions.spawn.count", {
	description: "Child process spawns, by exit class",
	attributes: { unit: "{process}" },
	incremental: true,
});

/** The wall-clock duration of one process, from spawn to its end. */
export const spawnDuration = Metric.histogram("effected.github_actions.spawn.duration", {
	description: "Duration of one child process, from spawn to its end",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/**
 * How a spawn ended. `zero` and `nonzero` are an exit code, `signal` a signal that really ended the process,
 * `cancelled` a wait interrupted before any exit status existed, and `spawn_failed` a spawn that produced no process.
 */
export type ExitClass = "zero" | "nonzero" | "signal" | "cancelled" | "spawn_failed";

/** The instant a spawn begins, read from `Clock`. */
export const spawnStart: Effect.Effect<bigint> = Clock.currentTimeNanos;

/**
 * Starts a process, counting a spawn that produces none.
 *
 * @remarks
 * Behaves as `spawn` does: same handle, same typed failure, same interruption and requirements. A typed failure (a
 * missing executable, a permission refusal) is counted once as `spawn_failed`. An interrupted spawn and a defect are
 * not counted. No duration is recorded: `spawnDuration` times a process from spawn to its end, it carries no
 * `exit_class` tag, and a spawn that failed has no process to time, so its near-zero sample would only drag the
 * histogram down. The histogram's count is therefore the processes that ended, and the counter's total exceeds it by
 * the `spawn_failed` series.
 */
export const observeSpawn = <E, R>(
	spawn: Effect.Effect<ChildProcessSpawner.ChildProcessHandle, E, R>,
): Effect.Effect<ChildProcessSpawner.ChildProcessHandle, E, R> =>
	Effect.tapError(spawn, () =>
		Metric.update(Metric.withAttributes(spawnCount, { [Tag.exitClass]: "spawn_failed" satisfies ExitClass }), 1),
	);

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
 * `spawnOnce` drains the output before it waits, so a failure reading the output ends the run before this is called
 * and nothing is counted.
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

/** One completed outbound request attempt, by method and status class. */
export const httpRequests = Metric.counter("effected.github_actions.http.requests", {
	description: "Outbound HTTP request attempts, by method and status class",
	attributes: { unit: "{request}" },
	incremental: true,
});

/** The duration of one request attempt, by method: from sending it until its response headers arrive. */
export const httpDuration = Metric.histogram("effected.github_actions.http.duration", {
	description: "Duration of one outbound HTTP request attempt, until its response headers arrive",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/** One retry a backend client performs, by method. */
export const httpRetries = Metric.counter("effected.github_actions.http.retries", {
	description: "Outbound HTTP request retries the cache, artifact, blob and download clients perform, by method",
	attributes: { unit: "{retry}" },
	incremental: true,
});

/** The outbound HTTP family, as `@effected/http`'s `HttpMetrics` records it. */
export const outbound = {
	requests: httpRequests,
	duration: httpDuration,
	retries: httpRetries,
} satisfies HttpInstruments;
