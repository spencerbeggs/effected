// One request to the issuer: sent once, with nothing of the caller's added, within limits of time and size.
import * as HttpTracing from "@effected/http/HttpTracing";
import * as ResponseBody from "@effected/http/ResponseBody";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type { HttpClientRequest } from "effect/http";
import { FetchHttpClient, HttpClient, HttpClientError } from "effect/http";
import * as Option from "effect/Option";
import { neverSent } from "./neverSent.js";

/** How long a request may take, unless the caller says otherwise. */
export const TIMEOUT = Duration.seconds(30);
/** The most that revoking tokens nobody gets may take: the caller is waiting for another error. */
export const DISCARD_TIMEOUT = Duration.seconds(5);
/** The most of an answer that is read. A token set and a metadata document are a few KiB. */
const ANSWER_LIMIT = "64 KiB";

/** What came back. The text is empty when it is too long, breaks off or is not UTF-8: the status still says what happened. */
export interface Answer {
	readonly status: number;
	readonly text: string;
	/** Whether the connection was lost before the text was whole. */
	readonly cutShort: boolean;
}

/** Why there is no answer: `elsewhere` is one that came from another address, and is not the issuer's. */
export type Unanswered = "not_sent" | "no_answer" | "elsewhere";

/**
 * The caller's client for one request that is sent once and with nothing of the caller's added: not their request steps
 * (`mapRequest`, `tapRequest`), nor headers from their fetch options, and no redirect is followed.
 *
 * The request can be read once. A `retry` placed directly on the caller's client reads it again and is refused, which
 * ends the request as one without an answer. One below `transform` holds a request already read and does send it again.
 */
const once = (client: HttpClient.HttpClient): HttpClient.HttpClient => {
	let read = false;
	const guard = (request: HttpClientRequest.HttpClientRequest) =>
		Effect.suspend(() => {
			if (read) {
				const reason = new HttpClientError.EncodeError({ request, description: "this request is sent only once" });
				return Effect.fail(new HttpClientError.HttpClientError({ reason }));
			}
			read = true;
			return Effect.succeed(request);
		});
	// Around the client made here and not around the caller's: it reads the request once itself before handing it on,
	// so a `retry` on the caller's client would no longer be seen by the guard.
	return HttpTracing.withoutPropagation(
		HttpClient.makeWith<HttpClientError.HttpClientError, never, HttpClientError.HttpClientError, never>(
			Effect.flatMap((request) =>
				client.postprocess(guard(request)).pipe(
					Effect.updateContext((context: Context.Context<never>) =>
						Context.add(context, FetchHttpClient.RequestInit, {
							...Option.getOrUndefined(Context.getOption(context, FetchHttpClient.RequestInit)),
							headers: {},
							redirect: "manual",
						}),
					),
				),
			),
			Effect.succeed,
		),
	);
};

/** The answer that a `filterStatus` or `filterStatusOk` of the caller's client made a failure of, if `error` is one. */
const filtered = (error: unknown) =>
	HttpClientError.isHttpClientError(error) && error.reason._tag === "StatusCodeError"
		? error.reason.response
		: undefined;

/**
 * Sends the request and reads its answer. It fails with `not_sent` where the request certainly never left, and with
 * `no_answer` or `elsewhere` otherwise. The transport's error is dropped, since it holds the request.
 *
 * The caller's response steps run, and two of core's would change what an answer means. A filtered status is read as
 * the answer it is. `followRedirects` cannot be stopped from here, but the response names the request it answers, whose
 * address is ours unchanged where nothing redirected.
 */
export const send = (
	client: HttpClient.HttpClient,
	request: HttpClientRequest.HttpClientRequest,
	timeout: Duration.Input,
): Effect.Effect<Answer, Unanswered> =>
	Effect.gen(function* () {
		// The request belongs to this effect's scope, which ends it: an answer refused for its declared length is never
		// read, and nothing else would close its connection.
		const response = yield* HttpClient.withScope(once(client))
			.execute(request)
			.pipe(
				Effect.catch((error) => {
					const answer = filtered(error);
					if (answer !== undefined) return Effect.succeed(answer);
					// The error of a request that a redirect led to says nothing of ours, which had arrived. Core hands the
					// transport the very object given here, and a redirect makes a new one, even back to the same address.
					const ours = neverSent(error) && error.request === request;
					return Effect.fail(ours ? ("not_sent" as const) : ("no_answer" as const));
				}),
			);
		if (response.request.url !== request.url) return yield* Effect.fail("elsewhere" as const);
		const body = yield* ResponseBody.readLimitedText(response, { maxBytes: ANSWER_LIMIT }).pipe(
			Effect.map((text) => ({ text, cutShort: false })),
			Effect.catch((error) =>
				Effect.succeed({
					text: "",
					// An answer with no body at all is whole.
					cutShort: error._tag === "HttpClientError" && error.reason._tag !== "EmptyBodyError",
				}),
			),
		);
		return { status: response.status, ...body };
	}).pipe(
		Effect.scoped,
		// The limit holds in an uninterruptible region too: it runs the request in a fiber of its own.
		Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail("no_answer" as const) }),
		// Core's client span ends a refusal with an error that holds the request, and the span of the body's read ends
		// with the answer's text. The span of the step itself says what may be known.
		Effect.withTracerEnabled(false),
	);
