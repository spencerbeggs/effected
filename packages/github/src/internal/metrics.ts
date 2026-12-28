import type { HttpInstruments } from "@effected/http";
import { HttpMetrics } from "@effected/http";
import * as Metric from "effect/Metric";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag a URL, route, owner,
 * repository, client id, token or status code number.
 *
 * The HTTP instruments are recorded through `@effected/http`'s `HttpMetrics`, which holds the tag rule every kit
 * package shares; {@link outbound} hands it these three.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** One completed request attempt, by method and status class. */
export const httpRequests = Metric.counter("effected.github.http.requests", {
	description: "Outbound HTTP request attempts, by method and status class",
	attributes: { unit: "{request}" },
	incremental: true,
});

/** The duration of one request attempt, by method: from sending it until its whole body has been read. */
export const httpDuration = Metric.histogram("effected.github.http.duration", {
	description: "Duration of one outbound HTTP request attempt, including reading its body",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/** One retry the client performs, by method. */
export const httpRetries = Metric.counter("effected.github.http.retries", {
	description: "Outbound HTTP request retries the client performs, by method",
	attributes: { unit: "{retry}" },
	incremental: true,
});

/** The outbound HTTP family, as `@effected/http`'s `HttpMetrics` records it. */
export const outbound = {
	requests: httpRequests,
	duration: httpDuration,
	retries: httpRetries,
} satisfies HttpInstruments;

/** The method tag value of an octokit route such as `GET /repos/{owner}/{repo}`; a bare path is a GET. */
export const routeMethod = (route: string): string => HttpMetrics.methodTag(/^(\S+)\s/.exec(route)?.[1] ?? "GET");
