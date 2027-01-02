import * as HttpMetrics from "@effected/http/HttpMetrics";
import * as HttpTracing from "@effected/http/HttpTracing";
import * as ResponseBody from "@effected/http/ResponseBody";
import type * as ByteSize from "effect/ByteSize";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type { HttpClientResponse, HttpMethod } from "effect/http";
import { FetchHttpClient, HttpBody, HttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import { outbound } from "./metrics.js";

/**
 * The package's one transport: the application's `HttpClient`, and the send function the REST and GraphQL transport uses.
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
 * - **A status-filtered client** (`HttpClient.filterStatusOk` and kin) fails a 4xx or 5xx before the transport could
 *   read it. A failure that carries its response is turned back into that response, so the REST and GraphQL transport
 *   and the OAuth classifiers see the status they classify.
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
 * the transport or the OAuth flow sees the same failure (a `DecodeError`) it always did, and never reads twice.
 */
export const githubClient = (client: HttpClient.HttpClient): HttpClient.HttpClient =>
	HttpClient.transformResponse(
		HttpMetrics.instrumentWithBody(HttpTracing.withoutPropagation(client), outbound),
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

/** The reason tags an `HttpClientError` can carry: the only detail of a failure a {@link GitHubTransportError} keeps. */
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
export class GitHubTransportError extends Error {
	readonly reason: string;
	constructor(reason: string) {
		super(`GitHub request failed (${reason})`);
		this.name = "GitHubTransportError";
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

/** A request as the transport sends it: an absolute URL, final headers, and a text or byte body. */
export interface WireRequest {
	readonly method: HttpMethod.HttpMethod;
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: string | Uint8Array | undefined;
}

/** A response as the transport reads it: its whole body buffered. */
export interface WireResponse {
	readonly status: number;
	/** The URL that answered, after any redirect the client followed. */
	readonly url: string;
	/** Header names lowercased. */
	readonly headers: Readonly<Record<string, string>>;
	readonly bytes: Uint8Array;
}

/**
 * The client request a {@link WireRequest} describes.
 *
 * @remarks
 * The transport's headers win, exactly as it built them: the body sets a content type and length, and a content type
 * the transport did not set must not appear.
 */
const toRequest = (wire: WireRequest): HttpClientRequest.HttpClientRequest => {
	const contentType = wire.headers["content-type"];
	const body =
		wire.body === undefined
			? HttpBody.empty
			: typeof wire.body === "string"
				? HttpBody.text(wire.body, contentType)
				: HttpBody.uint8Array(wire.body, contentType);
	const request = HttpClientRequest.make(wire.method)(wire.url, { body });
	const bare = contentType === undefined ? HttpClientRequest.removeHeader(request, "content-type") : request;
	return HttpClientRequest.setHeaders(bare, wire.headers);
};

/**
 * The response, body buffered. {@link githubClient} has already read it inside the counted attempt, so this reads
 * core's cached buffer; a body that failed mid-read answers empty, as a failed `text()` read did before.
 */
const toResponse = (response: HttpClientResponse.HttpClientResponse): Effect.Effect<WireResponse> =>
	Effect.map(
		Effect.orElseSucceed(response.arrayBuffer, () => new ArrayBuffer(0)),
		(bytes) => ({
			status: response.status,
			url: response.url,
			headers: response.headers,
			bytes: new Uint8Array(bytes),
		}),
	);

/**
 * A send function over `client`: one request, redirects followed, body read whole.
 *
 * @remarks
 * Every request this package's REST and GraphQL transport sends goes through it, under the caller's fiber, so the
 * caller's span, clock and metric registry apply and interrupting the caller aborts the request (in the headers or the
 * body read alike).
 *
 * Any status is an answer: the transport classifies it. A request that got no usable response fails with a
 * {@link GitHubTransportError}, credential-free by construction; a defect in the client fails the same way, tagged
 * `"Defect"`. Interruption stays interruption.
 *
 * Redirects are followed by `HttpClient.followRedirects`, which drops `authorization` and cookies on a hop to another
 * origin; over a client that follows redirects itself (a fetch-backed one) it changes nothing, and over one that does
 * not each hop is a counted attempt.
 */
export const sendOver = (
	client: HttpClient.HttpClient,
): ((request: WireRequest) => Effect.Effect<WireResponse, GitHubTransportError>) => {
	const followed = HttpClient.followRedirects(githubClient(client));
	return (request) =>
		followed.execute(toRequest(request)).pipe(
			Effect.flatMap(toResponse),
			Effect.catchCause(
				(cause): Effect.Effect<never, GitHubTransportError> =>
					// An inner interruption stays one; everything else is a credential-free failure.
					Cause.hasInterruptsOnly(cause)
						? Effect.interrupt
						: Effect.fail(new GitHubTransportError(failureReason(cause))),
			),
		);
};

/** A response read once: its body up to a limit, and what was wrong with a longer one. */
export interface BoundedResponse extends WireResponse {
	/** Set when the body ran past the limit, and `bytes` is then empty. */
	readonly oversize: ResponseBody.HttpBodyTooLargeError | undefined;
	/** The client followed a redirect itself, so this answer is another host's. Its body was not read. */
	readonly followed: boolean;
}

const NO_BYTES = new Uint8Array(0);

/**
 * A GET over `client` that follows no redirect and reads at most `limitOf(status)` bytes of the body, or none when
 * that is `undefined`.
 *
 * @remarks
 * For a request whose answer, or whose own URL, holds a signed address. So nothing of the exchange but the
 * {@link BoundedResponse} comes out of it: any failure is a {@link GitHubTransportError}, and it is replaced in an
 * uninterruptible region, because core skips a recovery handler while an interruption is pending, and a failure that a
 * dying finalizer turned into a defect would then reach the caller's span with the request in it. The response's scope
 * closes here, so a body that was not read to its end releases its connection.
 *
 * An error status keeps its answer when its body is absent or breaks off, as `sendOver`'s does: the status and the
 * headers are what classify it.
 *
 * A fetch-backed client is told not to follow the redirect (`redirect: "manual"`). A client the application wrapped
 * in `HttpClient.followRedirects` still follows it, which `followed` reports. `ambientHeaders: false` leaves out the
 * headers of the caller's own `RequestInit`, for a host they were not meant for.
 */
export const getOnce =
	(client: HttpClient.HttpClient) =>
	(
		url: string,
		headers: Readonly<Record<string, string>>,
		options: {
			readonly limitOf: (status: number) => ByteSize.ByteSize | undefined;
			readonly ambientHeaders: boolean;
		},
	): Effect.Effect<BoundedResponse, GitHubTransportError> => {
		const single = HttpClient.withScope(
			HttpClient.transformResponse(HttpTracing.withoutPropagation(client), recoverResponse),
		);
		const exchange = Effect.scoped(
			Effect.gen(function* () {
				const response = yield* single.execute(toRequest({ method: "GET", url, headers, body: undefined }));
				const followed = response.url !== new URL(url).href;
				const base = { status: response.status, url: response.url, headers: response.headers, followed };
				const limit = followed ? undefined : options.limitOf(response.status);
				if (limit === undefined) return { ...base, bytes: NO_BYTES, oversize: undefined };
				return yield* ResponseBody.readLimited(response, { maxBytes: limit }).pipe(
					Effect.map((bytes): BoundedResponse => ({ ...base, bytes, oversize: undefined })),
					Effect.catchTag("HttpBodyTooLargeError", (oversize) =>
						Effect.succeed<BoundedResponse>({ ...base, bytes: NO_BYTES, oversize }),
					),
					Effect.catch((error) =>
						response.status >= 400
							? Effect.succeed<BoundedResponse>({ ...base, bytes: NO_BYTES, oversize: undefined })
							: Effect.fail(error),
					),
				);
			}),
		).pipe(
			HttpMetrics.observeAttempt(
				outbound,
				"GET",
				(response: BoundedResponse) => response.status,
				() => "no-response",
			),
			withManualRedirect(options.ambientHeaders),
			// A span ends with the response or the error itself, and either holds the address. Redacting the `location`
			// attribute would leave it there.
			Effect.withTracerEnabled(false),
		);
		return Effect.uninterruptibleMask((restore) =>
			Effect.flatMap(Effect.exit(restore(exchange)), (exit): Effect.Effect<BoundedResponse, GitHubTransportError> => {
				if (Exit.isSuccess(exit)) return Effect.succeed(exit.value);
				return Cause.hasInterruptsOnly(exit.cause)
					? Effect.interrupt
					: Effect.fail(new GitHubTransportError(failureReason(exit.cause)));
			}),
		);
	};

const withManualRedirect =
	(ambientHeaders: boolean) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.contextWith((context: Context.Context<R>) => {
			const { headers, ...init } = Context.getOrUndefined(context, FetchHttpClient.RequestInit) ?? {};
			return Effect.provideService(effect, FetchHttpClient.RequestInit, {
				...init,
				...(ambientHeaders && headers !== undefined ? { headers } : {}),
				redirect: "manual",
			});
		}) as Effect.Effect<A, E, R>;
