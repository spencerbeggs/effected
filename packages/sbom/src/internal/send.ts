// The transport both Sigstore clients share: how a request is sent, retried and
// counted, and what a failure may say.
//
// A request body holds an identity token (Fulcio) or the whole signed payload
// (Rekor), and core's `HttpClientError`, its client span, a defect of the
// transport and a refusal's text can each carry that body or an echo of it. So
// none of them is kept: a failure is a sentence written in this file with a
// status number, a reason tag, or a refusal's text checked against `withheld`.

import { HttpMetrics, ResponseBody } from "@effected/http";
import * as Effect from "effect/Effect";
import type { HttpClientRequest, HttpClientResponse } from "effect/http";
import { FetchHttpClient, HttpClient, HttpClientError } from "effect/http";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import { outbound, outboundClient } from "./metrics.js";

/** The most of an answer that is read. A certificate chain, or a log entry with its proof, is a few KiB. */
const ANSWER_LIMIT = "1 MiB";

/** The most of a refusal's message that is kept, in characters. */
const MESSAGE_LIMIT = 500;

/**
 * The service a request goes to.
 *
 * @internal
 */
export interface Service {
	/** Its name, as a failure says it. */
	readonly name: string;
	/** What was sent that no failure may repeat. A refusal whose message holds one of these is reported by its status alone. */
	readonly withheld: ReadonlyArray<string>;
}

/**
 * A failed attempt, and whether sending the request again could help.
 *
 * @internal
 */
export class Attempt extends Schema.TaggedError<Attempt>()("Attempt", {
	/** What went wrong. It never holds the request or what `withheld` names. */
	detail: Schema.String,
	transient: Schema.Boolean,
	/** The `Location` a 409 names: what the service already holds. */
	existing: Schema.optionalKey(Schema.String),
}) {}

/** The error body both services write. */
const decodeRefusal = Schema.decodeUnknownResult(
	Schema.fromJsonString(Schema.Struct({ code: Schema.optional(Schema.Int), message: Schema.optional(Schema.String) })),
);

/** Spaces and unprintable characters: control, format and unpaired surrogate characters among them. */
const BLANK = /[\s\p{C}]+/gu;

const squeeze = (text: string): string => text.replace(BLANK, "");

/** What a refusal's body adds to its status: its numeric code and its message, on one line, or nothing. */
const explanation = (text: string, withheld: ReadonlyArray<string>): string => {
	const refusal = decodeRefusal(text);
	if (Result.isFailure(refusal)) return "";
	const { code, message = "" } = refusal.success;
	// Without blanks, so an echo that was wrapped or spaced out is found too.
	const squeezed = squeeze(message);
	if (withheld.some((secret) => squeezed.includes(squeeze(secret)))) return "";
	const line = Array.from(message.replace(BLANK, " ").trim()).slice(0, MESSAGE_LIMIT).join("");
	const parts = [...(code === undefined ? [] : [`code ${code}`]), ...(line === "" ? [] : [line])];
	return parts.length === 0 ? "" : ` (${parts.join(": ")})`;
};

/** A refusal as a failed attempt. A body that cannot be read leaves the status, which says enough. */
const refused = (service: Service, response: HttpClientResponse.HttpClientResponse): Effect.Effect<never, Attempt> => {
	const { status, headers } = response;
	return ResponseBody.readLimitedText(response, { maxBytes: ANSWER_LIMIT }).pipe(
		Effect.orElseSucceed(() => ""),
		Effect.flatMap((text) =>
			Effect.fail(
				new Attempt({
					detail: `${service.name} answered with status ${status}${explanation(text, service.withheld)}`,
					transient: status >= 500,
					...(status === 409 && headers.location !== undefined ? { existing: headers.location } : {}),
				}),
			),
		),
	);
};

/** An `HttpClientError` as a failed attempt, keeping its tag and nothing that holds the request. */
const failed = (service: Service, { reason }: HttpClientError.HttpClientError): Attempt =>
	new Attempt({
		detail: `The request to ${service.name} failed (${reason._tag})`,
		transient: reason._tag === "TransportError",
	});

const readAnswer = (
	service: Service,
	response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<string, Attempt> =>
	response.status < 200 || response.status >= 300
		? refused(service, response)
		: ResponseBody.readLimitedText(response, { maxBytes: ANSWER_LIMIT }).pipe(
				Effect.mapError((error) =>
					HttpClientError.isHttpClientError(error)
						? failed(service, error)
						: new Attempt({ detail: `${service.name}'s answer could not be read (${error._tag})`, transient: false }),
				),
			);

/** One request, within a scope that closes a connection whose answer is not read. */
const attempt = (service: Service, request: HttpClientRequest.HttpClientRequest) =>
	Effect.gen(function* () {
		const client = HttpClient.withScope(outboundClient(yield* HttpClient.HttpClient));
		const init = Option.getOrUndefined(yield* Effect.serviceOption(FetchHttpClient.RequestInit));
		const response = yield* client.execute(request).pipe(
			Effect.catch((error) =>
				error.reason._tag === "StatusCodeError"
					? // A client with `filterStatusOk` makes a failure of the answer.
						refused(service, error.reason.response)
					: Effect.fail(failed(service, error)),
			),
			// A followed 307 or 308 would send the body on to the address it names.
			Effect.provideService(FetchHttpClient.RequestInit, { ...init, redirect: "manual" }),
		);
		return yield* readAnswer(service, response);
	}).pipe(
		Effect.scoped,
		// A transport may die with a value that holds the request.
		Effect.catchDefect(() => Effect.die(new Error(`The HTTP client died during a request to ${service.name}`))),
	);

/**
 * The text of `service`'s 2xx answer to `request`.
 *
 * @remarks
 * A lost connection or a 5xx is retried twice, with a growing delay. Redirects
 * are refused. The requests are made with tracing off, since core's client
 * span would end holding the request and its body.
 *
 * @internal
 */
export const send = (
	service: Service,
	request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<string, Attempt, HttpClient.HttpClient> =>
	HttpMetrics.countRetries(outbound, request.method, attempt(service, request), (counted) =>
		Effect.retry(counted, {
			schedule: Schedule.exponential("500 millis"),
			times: 2,
			while: (failure) => failure.transient,
		}),
	).pipe(Effect.withTracerEnabled(false));
