import { Cause, Clock, Effect, Exit, Metric, Option } from "effect";
import type { HttpClientResponse } from "effect/http";
import { HttpClient, HttpClientError } from "effect/http";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag a URL, owner,
 * repository or status code number.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** The tag keys of the HTTP instruments. */
const Tag = { method: "http.request.method", statusClass: "status_class" } as const;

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

/** The methods tagged by name; any other is `_OTHER`, the semantic-convention value. */
const METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

/** The method tag value: the uppercase method when it is a known one, else `_OTHER`. */
export const methodTag = (method: string): string => {
	const upper = method.toUpperCase();
	return METHODS.has(upper) ? upper : "_OTHER";
};

/** The status class tag value. */
export type StatusClass = "2xx" | "3xx" | "4xx" | "5xx" | "error" | "cancelled";

/** The class of a final response status: an integer in 200 to 599 by its hundreds, anything else `error`. */
export const statusClass = (status: number): StatusClass =>
	!Number.isInteger(status) || status < 200 || status >= 600
		? "error"
		: status >= 500
			? "5xx"
			: status >= 400
				? "4xx"
				: status >= 300
					? "3xx"
					: "2xx";

/**
 * What one attempt came to: the response status, `"no-response"` when the request went out and no response came
 * back, or `"not-sent"` when nothing was sent.
 */
export type AttemptStatus = number | "no-response" | "not-sent";

/**
 * Counts and times one request attempt.
 *
 * @remarks
 * `status` reads a success and `failureStatus` a typed failure. An attempt that ends by interruption (a timeout around
 * it, or the caller cancelling) is `cancelled`, with its elapsed duration; a defect is `error`; a `"not-sent"` attempt
 * is not recorded. `Effect.onExit` runs the handler uninterruptibly and the updates are `Effect<void>`, so recording
 * cannot fail, delay an interrupt, or change the attempt's error and requirement types. Duration comes from `Clock`.
 */
export const observeAttempt =
	<A, E>(method: string, status: (value: A) => AttemptStatus, failureStatus: (error: E) => AttemptStatus) =>
	<R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.flatMap(Clock.currentTimeNanos, (start) =>
			Effect.onExit(self, (exit) => {
				const outcome: AttemptStatus | "cancelled" = Exit.isSuccess(exit)
					? status(exit.value)
					: Option.match(Cause.findErrorOption(exit.cause), {
							onSome: failureStatus,
							onNone: () => (Exit.hasInterrupts(exit) ? "cancelled" : "no-response"),
						});
				if (outcome === "not-sent") return Effect.void;
				const statusTag: StatusClass =
					outcome === "cancelled" ? "cancelled" : outcome === "no-response" ? "error" : statusClass(outcome);
				const methodValue = methodTag(method);
				return Effect.flatMap(Clock.currentTimeNanos, (end) =>
					Effect.andThen(
						Metric.update(
							Metric.withAttributes(httpRequests, { [Tag.method]: methodValue, [Tag.statusClass]: statusTag }),
							1,
						),
						Metric.update(
							Metric.withAttributes(httpDuration, { [Tag.method]: methodValue }),
							Number(end - start) / 1e9,
						),
					),
				);
			}),
		);

/** The status of a response. */
const readStatus = (response: HttpClientResponse.HttpClientResponse): AttemptStatus => response.status;

/**
 * The status of the response any client failure carries, as from a status-filtered client, else `"no-response"`. A
 * body read is not part of the attempt, so an attempt cancelled while the caller reads the body is already counted by
 * its status class.
 */
const failureResponseStatus = (error: unknown): AttemptStatus =>
	HttpClientError.isHttpClientError(error) && error.response !== undefined ? error.response.status : "no-response";

/** A client that counts and times every request attempt it sends. */
export const instrument = <E, R>(client: HttpClient.HttpClient.With<E, R>): HttpClient.HttpClient.With<E, R> =>
	HttpClient.transform(client, (effect, request) =>
		observeAttempt<HttpClientResponse.HttpClientResponse, E>(request.method, readStatus, failureResponseStatus)(effect),
	);

/** Counts one retry of a request with `method`. */
export const recordRetry = (method: string): Effect.Effect<void> =>
	Metric.update(Metric.withAttributes(httpRetries, { [Tag.method]: methodTag(method) }), 1);

/**
 * The client every outbound request goes through: {@link instrument}ed, and sending no trace context. Every host this
 * package talks to is a third party, and `b3` and `traceparent` would hand it this process's trace and span ids.
 */
export const outboundClient = <E, R>(client: HttpClient.HttpClient.With<E, R>): HttpClient.HttpClient.With<E, R> =>
	instrument(
		HttpClient.transform(client, (effect) => Effect.provideService(effect, HttpClient.TracerPropagationEnabled, false)),
	);
