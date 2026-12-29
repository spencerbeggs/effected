import * as HttpMetrics from "@effected/http/HttpMetrics";
import * as HttpTracing from "@effected/http/HttpTracing";
import type * as Effect from "effect/Effect";
import type { HttpClient } from "effect/http";
import { outbound } from "./metrics.js";

/**
 * The client each of this package's own HTTP services sends through: every attempt counted and timed until its
 * response headers arrive, and no trace context sent.
 *
 * @remarks
 * Internal: the package index does not re-export it. Every host is a third party to the run (the Actions results
 * backend, its blob store, an S3-compatible store, a download host, the OIDC token endpoint), and `b3` and
 * `traceparent` would hand it this run's trace and span ids. The client span is still recorded locally, except where a caller
 * turns tracing off around a request whose response is a credential (the OIDC token). Bodies are read
 * after the attempt (a download streams to disk), so the duration excludes them.
 *
 * It lives apart from `metrics.ts` so a module that records only spawns (`ActionLogger`, `ChildSpawn`) never reaches
 * `@effected/http`.
 *
 * @internal
 */
export const outboundClient = <E, R>(client: HttpClient.HttpClient.With<E, R>): HttpClient.HttpClient.With<E, R> =>
	HttpMetrics.instrument(HttpTracing.withoutPropagation(client), outbound);

/**
 * Runs `retry` over `attempt`, counting each run after the first as one retry of a `method` request.
 *
 * @internal
 */
export const countingRetries = <A, E, R, B, E2, R2>(
	method: string,
	attempt: Effect.Effect<A, E, R>,
	retry: (counted: Effect.Effect<A, E, R>) => Effect.Effect<B, E2, R2>,
): Effect.Effect<B, E2, R2> => HttpMetrics.countRetries(outbound, method, attempt, retry);
