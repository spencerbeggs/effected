import * as HttpMetrics from "@effected/http/HttpMetrics";
import * as HttpTracing from "@effected/http/HttpTracing";
import type { HttpClient } from "effect/http";
import * as Metric from "effect/Metric";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag a URL, owner,
 * repository or status code number.
 *
 * The HTTP instruments are recorded through `@effected/http`'s `HttpMetrics`, which holds the tag rule every kit
 * package shares; {@link outbound} hands it this package's instruments.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** One completed request attempt, by method and status class. */
export const httpRequests = Metric.counter("effected.runtimes.http.requests", {
	description: "Outbound HTTP request attempts, by method and status class",
	attributes: { unit: "{request}" },
	incremental: true,
});

/** The duration of one request attempt, by method: from sending it until its response headers arrive. */
export const httpDuration = Metric.histogram("effected.runtimes.http.duration", {
	description: "Duration of one outbound HTTP request attempt, until its response headers arrive",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/** One retry the engine performs, by method. */
export const httpRetries = Metric.counter("effected.runtimes.http.retries", {
	description: "Outbound HTTP request retries the engine performs, by method",
	attributes: { unit: "{retry}" },
	incremental: true,
});

/** The outbound HTTP family, as `@effected/http`'s `HttpMetrics` records it. */
export const outbound = {
	requests: httpRequests,
	duration: httpDuration,
	retries: httpRetries,
} satisfies HttpMetrics.Instruments;

/**
 * The client every outbound request goes through: instrumented until the response headers arrive, and sending no trace
 * context. Every host this package talks to is a third party, and `b3` and `traceparent` would hand it this process's
 * trace and span ids.
 */
export const outboundClient = <E, R>(client: HttpClient.HttpClient.With<E, R>): HttpClient.HttpClient.With<E, R> =>
	HttpMetrics.instrument(HttpTracing.withoutPropagation(client), outbound);
