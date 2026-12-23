// One form with secrets in it, posted to the issuer once.
import { HttpTracing, ResponseBody } from "@effected/http";
import type { Duration } from "effect";
import { Context, Effect, Option } from "effect";
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import { OAuthRequestFailed } from "../OAuthError.js";
import { neverSent } from "./neverSent.js";

export type Operation = OAuthRequestFailed["operation"];

/** The most of an answer that is read. A token set is a few KiB. */
const ANSWER_LIMIT = "64 KiB";

export interface TokenRequest {
	readonly operation: Operation;
	readonly url: string;
	readonly form: Readonly<Record<string, string>>;
	/** How long the request may take, its answer read. */
	readonly timeout: Duration.Input;
}

/** What came back. The text is empty when it is too long, breaks off or is not UTF-8: the status still says what happened. */
export interface TokenAnswer {
	readonly status: number;
	readonly text: string;
}

/** An {@link OAuthRequestFailed} with the message its reason has. */
export const failed = (
	operation: Operation,
	reason: OAuthRequestFailed["reason"],
	details: { readonly status?: number; readonly error?: string } = {},
): OAuthRequestFailed => {
	const what = {
		not_sent: "was not sent: no connection to the issuer could be opened",
		no_answer: "got no answer",
		refused: `was refused with status ${details.status}${details.error === undefined ? "" : ` (${details.error})`}`,
		unreadable_answer: "got an answer that could not be read",
		not_validated: "got tokens that were not validated in time",
	}[reason];
	const after = operation === "refresh" && reason !== "not_sent" ? "; the refresh token sent may be spent" : "";
	return OAuthRequestFailed.make({ operation, reason, ...details, message: `the ${operation} ${what}${after}` });
};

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

/**
 * Posts the form and reads the answer, within the limits of time and size. The transport's error is dropped, since it
 * holds the request.
 */
export const post = (
	client: HttpClient.HttpClient,
	{ operation, url, form, timeout }: TokenRequest,
): Effect.Effect<TokenAnswer, OAuthRequestFailed> =>
	Effect.gen(function* () {
		// The request belongs to this effect's scope, which ends it: an answer refused for its declared length is never
		// read, and nothing else would close its connection.
		const response = yield* HttpClient.withScope(once(client))
			.execute(HttpClientRequest.bodyUrlParams(HttpClientRequest.post(url), form))
			.pipe(Effect.mapError((error) => failed(operation, neverSent(error) ? "not_sent" : "no_answer")));
		const text = yield* ResponseBody.readLimitedText(response, { maxBytes: ANSWER_LIMIT }).pipe(
			Effect.orElseSucceed(() => ""),
		);
		return { status: response.status, text };
	}).pipe(
		Effect.scoped,
		// The limit holds in an uninterruptible region too: it runs the request in a fiber of its own.
		Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail(failed(operation, "no_answer")) }),
		// Core's client span ends a refusal with an error that holds the request, and the span of the body's read ends
		// with the answer's text. The span of the step itself says what may be known.
		Effect.withTracerEnabled(false),
	);
