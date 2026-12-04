import { Cause, Clock, Effect, Exit, Metric, Option } from "effect";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument; never tag a URL, route, owner, repository or status code number.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** The tag keys of the HTTP instruments. */
const Tag = { method: "http.request.method", statusClass: "status_class" } as const;

/** One completed request attempt, by uppercase method and status class. */
export const httpRequests = Metric.counter("effected.github.http.requests", {
	description: "Outbound HTTP request attempts, by method and status class",
	attributes: { unit: "{request}" },
	incremental: true,
});

/** The duration of one request attempt, by uppercase method. */
export const httpDuration = Metric.histogram("effected.github.http.duration", {
	description: "Duration of one outbound HTTP request attempt",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/** One retry the client performs, by uppercase method. */
export const httpRetries = Metric.counter("effected.github.http.retries", {
	description: "Outbound HTTP request retries the client performs, by method",
	attributes: { unit: "{retry}" },
	incremental: true,
});

/** The status class tag value: the hundreds of a response status, or `error` when no response arrived. */
const statusClass = (status: number | undefined): "2xx" | "3xx" | "4xx" | "5xx" | "error" =>
	status === undefined ? "error" : status >= 500 ? "5xx" : status >= 400 ? "4xx" : status >= 300 ? "3xx" : "2xx";

/** The uppercase method of an octokit route such as `GET /repos/{owner}/{repo}`; a bare path is a GET. */
export const routeMethod = (route: string): string => /^([A-Z]+) /.exec(route)?.[1] ?? "GET";

/**
 * What one attempt came to: the response status, `"no-response"` when the request went out and no response came
 * back, or `"not-sent"` when nothing was sent (a paginator that had no next page, a refused cross-origin page).
 */
export type AttemptStatus = number | "no-response" | "not-sent";

/**
 * Counts and times one request attempt.
 *
 * @remarks
 * `status` reads a success and `failureStatus` the raw thrown value. A `"not-sent"` attempt and an interrupted one are
 * not recorded. Duration comes from Effect's `Clock`. The updates cannot fail, so the attempt's error and requirement
 * types are unchanged.
 */
export const observeAttempt =
	<A, E>(method: string, status: (value: A) => AttemptStatus, failureStatus: (error: E) => AttemptStatus) =>
	<R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.flatMap(Clock.currentTimeNanos, (start) =>
			Effect.onExit(self, (exit) => {
				if (Exit.hasInterrupts(exit)) return Effect.void;
				const outcome: AttemptStatus = Exit.isSuccess(exit)
					? status(exit.value)
					: Option.match(Cause.findErrorOption(exit.cause), {
							onNone: () => "no-response",
							onSome: failureStatus,
						});
				if (outcome === "not-sent") return Effect.void;
				return Effect.flatMap(Clock.currentTimeNanos, (end) =>
					Effect.andThen(
						Metric.update(
							Metric.withAttributes(httpRequests, {
								[Tag.method]: method,
								[Tag.statusClass]: statusClass(outcome === "no-response" ? undefined : outcome),
							}),
							1,
						),
						Metric.update(Metric.withAttributes(httpDuration, { [Tag.method]: method }), Number(end - start) / 1e9),
					),
				);
			}),
		);

/** Counts one retry of a request with `method`. */
export const recordRetry = (method: string): Effect.Effect<void> =>
	Metric.update(Metric.withAttributes(httpRetries, { [Tag.method]: method }), 1);
