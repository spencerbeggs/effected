import * as Effect from "effect/Effect";
import { HttpClient } from "effect/http";

/**
 * Trace-context controls for a core `HttpClient` that talks to third
 * parties.
 *
 * @remarks
 * While a tracer is live, core's client writes the `b3` and `traceparent`
 * headers on every request, which hand the receiving host this process's
 * trace and span ids. Core controls that with the
 * `HttpClient.TracerPropagationEnabled` reference and ships no client
 * combinator for it, so every kit package that calls a third party wraps
 * its client through this instead of inlining the transform.
 *
 * @public
 */
export class HttpTracing {
	private constructor() {}

	/**
	 * A client that sends no trace context: every request it sends runs with
	 * core's `HttpClient.TracerPropagationEnabled` off.
	 *
	 * @remarks
	 * Only propagation stops. Core's client span is still recorded locally,
	 * under the caller's span, and the application can still turn it off with
	 * `HttpClient.TracerDisabledWhen`. The wire bytes otherwise match the
	 * wrapped client's, so a signature over the request (SigV4) is unchanged:
	 * the trace headers are unsigned.
	 *
	 * The client it returns reads each request once before handing it to `client`,
	 * so a `retry` inside `client` repeats the finished request and does not run
	 * the request's own effect again.
	 */
	static readonly withoutPropagation = <E, R>(
		client: HttpClient.HttpClient.With<E, R>,
	): HttpClient.HttpClient.With<E, R> =>
		HttpClient.transform(client, (effect) => Effect.provideService(effect, HttpClient.TracerPropagationEnabled, false));
}
