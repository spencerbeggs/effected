import type * as HttpMetrics from "@effected/http/HttpMetrics";
import type * as SpawnMetrics from "@effected/telemetry/SpawnMetrics";
import * as Metric from "effect/Metric";

/**
 * Metric instruments this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag a command, its arguments,
 * the working directory, the exit code number, a URL, a host, a cache key, an artifact name or a status code number.
 *
 * The HTTP instruments are recorded through `@effected/http`'s `HttpMetrics`, which holds the tag rule every kit
 * package shares; {@link outbound} hands it this package's instruments, through `internal/outbound.ts` so that a
 * module recording only spawns never reaches `@effected/http`. The spawn instruments are recorded through
 * `@effected/telemetry`, which {@link spawns} hands them to.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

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
 * The subprocess family, as `@effected/telemetry`'s `SpawnMetrics.observeSpawn` and `SpawnMetrics.observeExit`
 * record it.
 */
export const spawns = { count: spawnCount, duration: spawnDuration } satisfies SpawnMetrics.Instruments;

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
} satisfies HttpMetrics.Instruments;
