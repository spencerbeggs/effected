import type * as SpawnMetrics from "@effected/telemetry/SpawnMetrics";
import * as Metric from "effect/Metric";

/**
 * Metric instruments this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag a command, its arguments,
 * the working directory or the exit code number. `@effected/telemetry` holds the recording rule.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** One spawn, by how its process ended or that it never started. */
export const spawnCount = Metric.counter("effected.commands.spawn.count", {
	description: "Child process spawns, by exit class",
	attributes: { unit: "{process}" },
	incremental: true,
});

/** The wall-clock duration of one process, from spawn to its end. */
export const spawnDuration = Metric.histogram("effected.commands.spawn.duration", {
	description: "Duration of one child process, from spawn to its end",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/**
 * The subprocess family, as `@effected/telemetry`'s `SpawnMetrics.observeSpawn` and `SpawnMetrics.observeExitStatus`
 * record it.
 */
export const spawns = { count: spawnCount, duration: spawnDuration } satisfies SpawnMetrics.Instruments;
