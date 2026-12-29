import type * as HttpMetrics from "@effected/http/HttpMetrics";
import * as Metric from "effect/Metric";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag a URL, registry,
 * package name or status code number.
 *
 * The HTTP instruments are recorded through `@effected/http`'s `HttpMetrics`, which holds the tag rule every kit
 * package shares; {@link outbound} hands it this package's instruments.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** One completed request attempt, by method and status class. */
export const httpRequests = Metric.counter("effected.npm.http.requests", {
	description: "Outbound HTTP request attempts, by method and status class",
	attributes: { unit: "{request}" },
	incremental: true,
});

/** The duration of one request attempt, by method: from sending it until its response headers arrive. */
export const httpDuration = Metric.histogram("effected.npm.http.duration", {
	description: "Duration of one outbound HTTP request attempt, until its response headers arrive",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/** The outbound HTTP family, as `@effected/http`'s `HttpMetrics` records it. */
export const outbound = { requests: httpRequests, duration: httpDuration } satisfies HttpMetrics.Instruments;
