import { Clock, Effect, Exit, Metric } from "effect";
import { HttpClient } from "effect/http";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument; never tag a URL, owner, repository or status code number.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** The tag keys of the HTTP instruments. */
const Tag = { method: "http.request.method", statusClass: "status_class" } as const;

/** One completed request attempt, by uppercase method and status class. */
export const httpRequests = Metric.counter("effected.runtimes.http.requests", {
	description: "Outbound HTTP request attempts, by method and status class",
	attributes: { unit: "{request}" },
	incremental: true,
});

/** The duration of one request attempt, by uppercase method. */
export const httpDuration = Metric.histogram("effected.runtimes.http.duration", {
	description: "Duration of one outbound HTTP request attempt",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/** The status class tag value: the hundreds of a response status, or `error` when no response arrived. */
const statusClass = (status: number | undefined): "2xx" | "3xx" | "4xx" | "5xx" | "error" =>
	status === undefined ? "error" : status >= 500 ? "5xx" : status >= 400 ? "4xx" : status >= 300 ? "3xx" : "2xx";

/**
 * A client that counts and times every request attempt it sends.
 *
 * @remarks
 * Duration comes from Effect's `Clock`. An interrupted attempt is not recorded. The updates cannot fail, so the
 * client's error and requirement types are unchanged.
 */
export const instrument = <E, R>(client: HttpClient.HttpClient.With<E, R>): HttpClient.HttpClient.With<E, R> =>
	HttpClient.transform(client, (effect, request) =>
		Effect.flatMap(Clock.currentTimeNanos, (start) =>
			Effect.onExit(effect, (exit) =>
				Exit.hasInterrupts(exit)
					? Effect.void
					: Effect.flatMap(Clock.currentTimeNanos, (end) =>
							Effect.andThen(
								Metric.update(
									Metric.withAttributes(httpRequests, {
										[Tag.method]: request.method,
										[Tag.statusClass]: statusClass(Exit.isSuccess(exit) ? exit.value.status : undefined),
									}),
									1,
								),
								Metric.update(
									Metric.withAttributes(httpDuration, { [Tag.method]: request.method }),
									Number(end - start) / 1e9,
								),
							),
						),
			),
		),
	);

/** One retry the engine performs, by uppercase method. */
export const httpRetries = Metric.counter("effected.runtimes.http.retries", {
	description: "Outbound HTTP request retries the engine performs, by method",
	attributes: { unit: "{retry}" },
	incremental: true,
});

/** Counts one retry of a request with `method`. */
export const recordRetry = (method: string): Effect.Effect<void> =>
	Metric.update(Metric.withAttributes(httpRetries, { [Tag.method]: method }), 1);
