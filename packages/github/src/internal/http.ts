import type { Context } from "effect";
import { Cause, Effect, Exit } from "effect";
import type { HttpClientResponse } from "effect/http";
import { HttpBody, HttpClient, HttpClientError, HttpClientRequest, HttpMethod } from "effect/http";
import { instrument } from "./metrics.js";

/**
 * The package's one transport: the application's `HttpClient`, and a `fetch` built over it for octokit.
 *
 * @remarks
 * Internal: the package index does not re-export it. Every request this package sends goes through
 * {@link githubClient}, so the HTTP instruments count each attempt here and nowhere else.
 *
 * What the package expects of the application's client is on the public layers' TSDoc: a plain client, with no base
 * URL, no credential of its own and no retries. What it neutralises cheaply is here:
 *
 * - **Trace context** is not sent to GitHub (`HttpClient.TracerPropagationEnabled` off), so the wire bytes match what
 *   a bare `fetch` sent. The client's own span still records, under the caller's span.
 * - **A status-filtered client** (`HttpClient.filterStatusOk` and kin) fails a 4xx or 5xx before octokit could read
 *   it. A failure that carries its response is turned back into that response, so octokit and the OAuth classifiers
 *   see the status they classify.
 * - **Redirects** are followed by `HttpClient.followRedirects`, which drops `authorization`, `cookie` and the like on
 *   a hop to another origin. A fetch-backed client follows redirects itself first, as `fetch` always did, so there
 *   it changes nothing.
 *
 * @internal
 */

/**
 * The client every request goes through, without redirect following: no trace headers, each attempt counted with its
 * body, and a failure that carries a response read back as that response.
 *
 * @remarks
 * The body is read whole inside the counted region, so an attempt's duration covers the body and an attempt cancelled
 * mid-body is `cancelled`. A body that fails to read fails the attempt there, counted `error` since no complete
 * response arrived, then is answered as its response: core caches `arrayBuffer` per response, so the later read by
 * octokit's adapter or the OAuth flow sees the same failure (a `DecodeError`) it always did, and never reads twice.
 */
export const githubClient = (client: HttpClient.HttpClient): HttpClient.HttpClient =>
	HttpClient.transformResponse(
		instrument(
			HttpClient.transform(client, (effect) =>
				Effect.tap(
					Effect.provideService(effect, HttpClient.TracerPropagationEnabled, false),
					(response) => response.arrayBuffer,
				),
			),
		),
		recoverResponse,
	);

/**
 * A failure that carries a response answers that response instead: a status-filtered client's refusal, or a body that
 * failed to read, whose cached failure the next body read returns.
 */
const recoverResponse = (
	effect: Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError>,
): Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError> =>
	Effect.catch(effect, (error) =>
		(error.reason._tag === "StatusCodeError" || error.reason._tag === "DecodeError") && error.response !== undefined
			? Effect.succeed(error.response)
			: Effect.fail(error),
	);

/** The reason tags an `HttpClientError` can carry: the only detail of a failure a {@link TransportFailure} keeps. */
const REASONS: ReadonlySet<string> = new Set([
	"TransportError",
	"EncodeError",
	"InvalidUrlError",
	"StatusCodeError",
	"DecodeError",
	"EmptyBodyError",
]);

/**
 * What a request that got no usable response fails with: a fresh error with a fixed message and the failure's
 * reason tag, and nothing else.
 *
 * @remarks
 * Never the `HttpClientError` itself, and no `cause`: that error holds the request, whose headers carry the token and
 * whose body can carry a client secret. The reason is one of a closed set of tags, `"Defect"` for a client that died,
 * or `"Unknown"`.
 */
export class TransportFailure extends Error {
	readonly reason: string;
	constructor(reason: string) {
		super(`GitHub request failed (${reason})`);
		this.name = "TransportFailure";
		this.reason = reason;
	}
}

/** The safe tag of a failed request's cause: the `HttpClientError` reason tag, `"Defect"`, or `"Unknown"`. */
export const failureReason = (cause: Cause.Cause<HttpClientError.HttpClientError>): string => {
	const error = Cause.findErrorOption(cause);
	if (error._tag === "Some") {
		const tag = HttpClientError.isHttpClientError(error.value) ? error.value.reason._tag : undefined;
		return tag !== undefined && REASONS.has(tag) ? tag : "Unknown";
	}
	return Cause.hasDies(cause) ? "Defect" : "Unknown";
};

/** The error `fetch` rejects with when its signal aborts. */
const abortError = (): Error => new DOMException("This operation was aborted", "AbortError");

/**
 * Statuses whose `Response` must have a null body. A 1xx never reaches here: `fetch` consumes informational
 * responses, and a `Response` cannot carry one.
 */
const NULL_BODY = new Set([204, 205, 304]);

/** A request body octokit hands `fetch`, as an Effect body with octokit's content type. */
const toBody = (body: unknown, contentType: string | undefined): HttpBody.HttpBody => {
	if (body === undefined || body === null) return HttpBody.empty;
	if (typeof body === "string") return HttpBody.text(body, contentType);
	if (body instanceof Uint8Array) return HttpBody.uint8Array(body, contentType);
	if (body instanceof ArrayBuffer) return HttpBody.uint8Array(new Uint8Array(body), contentType);
	if (ArrayBuffer.isView(body)) {
		return HttpBody.uint8Array(new Uint8Array(body.buffer, body.byteOffset, body.byteLength), contentType);
	}
	// This package sends JSON text and upload bytes only. A stream or form would need a body the client cannot
	// replay across a redirect, so it is refused before anything is sent rather than half-supported.
	throw new TypeError(`unsupported request body (${Object.prototype.toString.call(body)})`);
};

/** `init.method` as an Effect method; one it cannot carry is refused before anything is sent. */
const toMethod = (method: string | undefined): HttpMethod.HttpMethod => {
	const upper = (method ?? "GET").toUpperCase();
	if (!HttpMethod.isHttpMethod(upper)) throw new TypeError(`unsupported request method ${JSON.stringify(method)}`);
	return upper;
};

/**
 * The request a `fetch(input, init)` call describes.
 *
 * @remarks
 * Not core's `HttpClientRequest.fromWeb`: it carries the body as the `Request`'s one-shot `ReadableStream`, which a
 * redirect hop that keeps the body (307, 308) cannot send a second time. Nor is the answer core's
 * `HttpClientResponse.toWeb`: it is `None` for a client that is not fetch-backed.
 */
const toRequest = (
	input: Parameters<typeof globalThis.fetch>[0],
	init: RequestInit | undefined,
): HttpClientRequest.HttpClientRequest => {
	if (typeof input !== "string" && !(input instanceof URL)) {
		throw new TypeError("a Request object is not supported; pass a URL and an init");
	}
	const headers = new Headers(init?.headers);
	const contentType = headers.get("content-type") ?? undefined;
	const request = HttpClientRequest.make(toMethod(init?.method))(typeof input === "string" ? input : input.href, {
		body: toBody(init?.body, contentType),
	});
	// octokit's headers win, exactly as it sent them: the body set a content type and length above, and one
	// octokit did not send must not appear.
	const bare = contentType === undefined ? HttpClientRequest.removeHeader(request, "content-type") : request;
	return HttpClientRequest.setHeaders(bare, Object.fromEntries(headers.entries()));
};

/**
 * The response `fetch` would have answered, body buffered.
 *
 * @remarks
 * octokit reads every body whole (`text` or `arrayBuffer`), so buffering it loses nothing. {@link githubClient} has
 * already read it, inside the counted attempt, so this reads core's cached buffer. A body that failed mid-read answers
 * empty: octokit swallows a body-read failure and reads `""` (or an empty buffer) either way.
 */
const toResponse = (
	response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<Response, HttpClientError.HttpClientError> =>
	Effect.map(
		Effect.orElseSucceed(response.arrayBuffer, () => new ArrayBuffer(0)),
		(bytes) => {
			const web = new Response(NULL_BODY.has(response.status) ? null : bytes, {
				status: response.status,
				headers: new Headers(Object.entries(response.headers)),
			});
			// A constructed `Response` has an empty `url`; octokit's paginator reads it for the compare endpoint.
			Object.defineProperty(web, "url", { value: response.url });
			return web;
		},
	);

/** A `fetch` over a client, and a way to wait for every request it started. */
export interface ClientFetch {
	readonly fetch: typeof globalThis.fetch;
	/**
	 * Completes once every request this `fetch` started has finished. After an abort, that is once its interruption
	 * has landed, so a caller interrupted mid-request returns only when nothing it started is still running.
	 */
	readonly settle: Effect.Effect<void>;
}

/**
 * A `fetch` factory over `client`, for octokit's per-request `request.fetch`.
 *
 * @remarks
 * Call the result once per attempt with the calling fiber's context, so each request runs under the caller's span,
 * clock and metric registry. Each request runs in a fiber of its own:
 *
 * - **octokit aborting** (the signal it passes) interrupts that fiber, and the client aborts the request;
 * - **the fiber ending** settles the promise: a response for any status (octokit classifies it), an `AbortError`
 *   after an abort, and otherwise a {@link TransportFailure}, credential-free by construction.
 *
 * `redirect: "follow"` (octokit's default) follows redirects; `"manual"` answers the 3xx; `"error"` rejects a 3xx
 * with a `TypeError`, as `fetch` does. `"manual"` and `"error"` hold only over a client that does not follow
 * redirects itself: a fetch-backed client has already resolved every 3xx before this sees it. Over such a client
 * each hop this follows is a request of its own, counted as an attempt. A `Request` object as `input`, or a body
 * other than text or bytes, rejects with a `TypeError` before anything is sent: octokit passes neither.
 */
export const fetchOver = (client: HttpClient.HttpClient): ((context: Context.Context<never>) => ClientFetch) => {
	const plain = githubClient(client);
	const followed = HttpClient.followRedirects(plain);
	return (context) => {
		const running = new Set<{ readonly settled: Promise<void> }>();
		const fetch: typeof globalThis.fetch = (input, init) => {
			const signal = init?.signal ?? undefined;
			if (signal?.aborted === true) return Promise.reject(abortError());
			let request: HttpClientRequest.HttpClientRequest;
			try {
				request = toRequest(input, init);
			} catch (error) {
				return Promise.reject(error);
			}
			const redirect = init?.redirect ?? "follow";
			// The client reads the body before it answers, and core aborts the request when that read is interrupted,
			// so one interrupt covers headers and body.
			const program = Effect.flatMap((redirect === "follow" ? followed : plain).execute(request), toResponse);
			const fiber = Effect.runForkWith(context)(program, signal === undefined ? undefined : { signal });
			let done!: () => void;
			const entry = { settled: new Promise<void>((resolve) => (done = resolve)) };
			running.add(entry);
			return new Promise<Response>((resolve, reject) => {
				fiber.addObserver((exit) => {
					running.delete(entry);
					done();
					if (Exit.isSuccess(exit)) {
						const { status } = exit.value;
						return redirect === "error" && status >= 300 && status < 400
							? reject(new TypeError("unexpected redirect"))
							: resolve(exit.value);
					}
					if (signal?.aborted === true || Cause.hasInterruptsOnly(exit.cause)) return reject(abortError());
					reject(new TransportFailure(failureReason(exit.cause)));
				});
			});
		};
		const settle = Effect.promise(() => Promise.all([...running].map((entry) => entry.settled))).pipe(Effect.asVoid);
		return { fetch, settle };
	};
};
