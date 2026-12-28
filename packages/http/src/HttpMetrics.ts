import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type { HttpClientResponse } from "effect/http";
import { HttpClient, HttpClientError } from "effect/http";
import * as Metric from "effect/Metric";
import * as Option from "effect/Option";

/**
 * The value of the `http.request.method` tag: a standard method in upper
 * case, or `_OTHER`, the OpenTelemetry semantic-convention value for any
 * other.
 *
 * @public
 */
export type HttpMethodTag = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS" | "_OTHER";

/**
 * The value of the `status_class` tag: a final status by its hundreds,
 * `error` for an attempt with no complete response or a status outside 200
 * to 599, and `cancelled` for an interrupted attempt, a timeout included.
 *
 * @public
 */
export type HttpStatusClass = "2xx" | "3xx" | "4xx" | "5xx" | "error" | "cancelled";

/**
 * What one request attempt came to: the response status, or
 * `"no-response"` when no complete response came back.
 *
 * @public
 */
export type HttpAttemptStatus = number | "no-response";

/**
 * The outbound HTTP instruments of one package, which it declares in its own
 * `src/internal/metrics.ts` and hands to {@link HttpMetrics}.
 *
 * @remarks
 * The instruments stay the package's own, named
 * `effected.<segment>.http.requests`, `.http.duration` and `.http.retries`;
 * only the recording is shared. `requests` is updated once per attempt with
 * `http.request.method` and `status_class`, `duration` once per attempt in
 * seconds with `http.request.method`, and `retries` once per retry with
 * `http.request.method`. Declare the object as a `const` annotated with this
 * type in `metrics.ts`, so `pnpm spans:check` attributes these tags to each
 * instrument.
 *
 * @public
 */
export interface HttpInstruments {
	/** The attempt counter, unit `{request}`. */
	readonly requests: Metric.Counter<number>;
	/** The attempt duration histogram, in seconds, unit `s`. */
	readonly duration: Metric.Histogram<number>;
	/** The retry counter, unit `{retry}`, for a package whose client retries. */
	readonly retries?: Metric.Counter<number> | undefined;
}

/** The tag keys of the outbound HTTP instruments. */
const Tag = { method: "http.request.method", statusClass: "status_class" } as const;

/** The methods tagged by name. */
const METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

const methodTag = (method: string): HttpMethodTag => {
	const upper = method.toUpperCase();
	return (METHODS.has(upper) ? upper : "_OTHER") as HttpMethodTag;
};

const statusClass = (status: number): HttpStatusClass =>
	!Number.isInteger(status) || status < 200 || status >= 600
		? "error"
		: status >= 500
			? "5xx"
			: status >= 400
				? "4xx"
				: status >= 300
					? "3xx"
					: "2xx";

const observeAttempt =
	<A, E>(
		instruments: HttpInstruments,
		method: string,
		status: (value: A) => HttpAttemptStatus,
		failureStatus: (error: E) => HttpAttemptStatus,
	) =>
	<R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.flatMap(Clock.currentTimeNanos, (start) =>
			Effect.onExit(self, (exit) => {
				const outcome: HttpAttemptStatus | "cancelled" = Exit.isSuccess(exit)
					? status(exit.value)
					: Option.match(Cause.findErrorOption(exit.cause), {
							onSome: failureStatus,
							onNone: () => (Exit.hasInterrupts(exit) ? "cancelled" : "no-response"),
						});
				const statusTag: HttpStatusClass =
					outcome === "cancelled" ? "cancelled" : outcome === "no-response" ? "error" : statusClass(outcome);
				const methodValue: HttpMethodTag = methodTag(method);
				return Effect.flatMap(Clock.currentTimeNanos, (end) =>
					Effect.andThen(
						Metric.update(
							Metric.withAttributes(instruments.requests, { [Tag.method]: methodValue, [Tag.statusClass]: statusTag }),
							1,
						),
						Metric.update(
							Metric.withAttributes(instruments.duration, { [Tag.method]: methodValue }),
							Number(end - start) / 1e9,
						),
					),
				);
			}),
		);

const readStatus = (response: HttpClientResponse.HttpClientResponse): HttpAttemptStatus => response.status;

// Headers region: any client failure that carries a response counts by that response's status.
const anyResponseStatus = (error: unknown): HttpAttemptStatus =>
	HttpClientError.isHttpClientError(error) && error.response !== undefined ? error.response.status : "no-response";

// Body region: a body that failed to read is no complete response, whatever its status line said, so only a status
// error counts by its status.
const statusErrorStatus = (error: unknown): HttpAttemptStatus =>
	HttpClientError.isHttpClientError(error) && error.reason._tag === "StatusCodeError" && error.response !== undefined
		? error.response.status
		: "no-response";

/**
 * Records the kit's outbound HTTP metric family over core's `HttpClient`:
 * one count and one duration per request attempt, by method and status
 * class, and one count per retry.
 *
 * @remarks
 * The instruments are the caller's ({@link HttpInstruments}); this class
 * holds the one recording rule every kit package shares, so the tag values
 * and the outcome rules cannot drift between packages.
 *
 * Recording runs in an exit handler, uninterruptibly, and every update is an
 * `Effect<void>`, so it cannot fail, delay an interrupt, or change the
 * attempt's error and requirement types. Durations come from `Clock`, so a
 * `TestClock` drives them. No URL, host, path or status code number is ever
 * a tag. There is no `node:` import, so it runs on Cloudflare Workers.
 *
 * @public
 */
export class HttpMetrics {
	private constructor() {}

	/**
	 * The `http.request.method` tag value of `method`: the upper-case method
	 * when it is one of `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` and
	 * `OPTIONS`, else `_OTHER`.
	 */
	static readonly methodTag: (method: string) => HttpMethodTag = methodTag;

	/**
	 * The `status_class` tag value of a final response status: an integer in
	 * 200 to 599 by its hundreds, anything else `error`.
	 */
	static readonly statusClass: (status: number) => HttpStatusClass = statusClass;

	/**
	 * Counts and times one request attempt.
	 *
	 * @remarks
	 * `status` reads a success and `failureStatus` a typed failure. An attempt
	 * that ends by interruption (a timeout around it, or the caller
	 * cancelling) is `cancelled`, with its elapsed duration; a defect, and a
	 * failure `failureStatus` answers `"no-response"` for, is `error`. The
	 * duration runs from subscribing to `self` until it exits.
	 */
	static readonly observeAttempt: <A, E>(
		instruments: HttpInstruments,
		method: string,
		status: (value: A) => HttpAttemptStatus,
		failureStatus: (error: E) => HttpAttemptStatus,
	) => <R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R> = observeAttempt;

	/**
	 * A client that counts and times every attempt it sends, until the
	 * response headers arrive.
	 *
	 * @remarks
	 * The counted region ends when the client answers a response, before the
	 * caller reads the body, so `duration` excludes the body and an attempt
	 * cancelled while the caller reads the body is already counted by its
	 * status class. A failure that carries a response, such as a
	 * status-filtered client's refusal, counts by that response's status; any
	 * other failure is `error`. Instrument before a status filter, inside a
	 * redirect walk, so each hop counts as one attempt.
	 */
	static readonly instrument = <E, R>(
		client: HttpClient.HttpClient.With<E, R>,
		instruments: HttpInstruments,
	): HttpClient.HttpClient.With<E, R> =>
		HttpClient.transform(client, (effect, request) =>
			observeAttempt<HttpClientResponse.HttpClientResponse, E>(
				instruments,
				request.method,
				readStatus,
				anyResponseStatus,
			)(effect),
		);

	/**
	 * A client that reads every response body whole inside the attempt, and
	 * counts and times the attempt through that read.
	 *
	 * @remarks
	 * The body is read with `response.arrayBuffer`, which core caches per
	 * response, so a later read by the caller returns the same bytes, or the
	 * same failure, without reading twice. `duration` includes the body, and
	 * an attempt cancelled mid-body is `cancelled`. Only a status error counts
	 * by its status: a body that failed to read is no complete response, so it
	 * is `error` whatever its status line said. Use it where the body is
	 * buffered anyway; a streamed download belongs on
	 * {@link HttpMetrics.instrument}.
	 */
	static readonly instrumentWithBody = <E, R>(
		client: HttpClient.HttpClient.With<E, R>,
		instruments: HttpInstruments,
	): HttpClient.HttpClient.With<E | HttpClientError.HttpClientError, R> =>
		HttpClient.transform(client, (effect, request) =>
			observeAttempt<HttpClientResponse.HttpClientResponse, E | HttpClientError.HttpClientError>(
				instruments,
				request.method,
				readStatus,
				statusErrorStatus,
			)(Effect.tap(effect, (response) => response.arrayBuffer)),
		);

	/**
	 * Counts one retry of a request with `method` on `instruments.retries`.
	 *
	 * @remarks
	 * Call it from the retried effect on every run but the first, so the
	 * count is the retries the client performed and not the attempts.
	 * {@link HttpMetrics.countRetries} does that bookkeeping for a retry
	 * written with `Effect.retry`.
	 */
	static readonly recordRetry = (
		instruments: { readonly retries: Metric.Counter<number> },
		method: string,
	): Effect.Effect<void> =>
		Metric.update(Metric.withAttributes(instruments.retries, { [Tag.method]: methodTag(method) }), 1);

	/**
	 * Runs `retry` over `attempt`, counting each run of `attempt` after the
	 * first as one retry of a `method` request on `instruments.retries`.
	 *
	 * @remarks
	 * `retry` is the retrying pipeline (its timeout, `Effect.retry` policy
	 * and error mapping) and receives the counted attempt, so a timeout
	 * placed inside the retry still bounds each attempt. The counter is made
	 * on each run of the returned effect, so running it again counts from
	 * zero.
	 *
	 * @example
	 * ```ts
	 * import { HttpMetrics } from "@effected/http";
	 * import { Effect, Metric } from "effect";
	 *
	 * const retries = Metric.counter("myapp.http.retries", { incremental: true });
	 * declare const fetchOnce: Effect.Effect<string, Error>;
	 *
	 * const fetched = HttpMetrics.countRetries({ retries }, "GET", fetchOnce, (counted) =>
	 *   Effect.retry(counted, { times: 3 }),
	 * );
	 * ```
	 */
	static readonly countRetries = <A, E, R, B, E2, R2>(
		instruments: { readonly retries: Metric.Counter<number> },
		method: string,
		attempt: Effect.Effect<A, E, R>,
		retry: (counted: Effect.Effect<A, E, R>) => Effect.Effect<B, E2, R2>,
	): Effect.Effect<B, E2, R2> =>
		Effect.suspend(() => {
			let runs = 0;
			return retry(
				Effect.suspend(() =>
					runs++ === 0 ? attempt : Effect.andThen(HttpMetrics.recordRetry(instruments, method), attempt),
				),
			);
		});
}
