// One form with secrets in it, posted to the issuer once.
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type { HttpClient } from "effect/http";
import { HttpClientRequest } from "effect/http";
import { OAuthRequestFailedError } from "../OAuthError.js";
import type { Answer } from "./request.js";
import { send } from "./request.js";

export type Operation = OAuthRequestFailedError["operation"];

export interface TokenRequest {
	readonly operation: Operation;
	readonly url: string;
	readonly form: Readonly<Record<string, string>>;
	/** How long the request may take, its answer read. */
	readonly timeout: Duration.Input;
}

/** An {@link OAuthRequestFailedError} with the message its reason has. */
export const failed = (
	operation: Operation,
	reason: OAuthRequestFailedError["reason"],
	details: { readonly status?: number; readonly error?: string } = {},
): OAuthRequestFailedError => {
	const what = {
		not_sent: "was not sent: no connection to the issuer could be opened",
		no_answer: "got no answer",
		refused: `was refused with status ${details.status}${details.error === undefined ? "" : ` (${details.error})`}`,
		unreadable_answer: "got an answer that could not be read",
		not_validated: "got tokens that were not validated in time",
	}[reason];
	const after = operation === "refresh" && reason !== "not_sent" ? "; the refresh token sent may be spent" : "";
	return OAuthRequestFailedError.make({ operation, reason, ...details, message: `the ${operation} ${what}${after}` });
};

/** Posts the form once and reads the answer, within the limits of time and size. */
export const post = (
	client: HttpClient.HttpClient,
	{ operation, url, form, timeout }: TokenRequest,
): Effect.Effect<Answer, OAuthRequestFailedError> =>
	send(client, HttpClientRequest.bodyUrlParams(HttpClientRequest.post(url), form), timeout).pipe(
		// An answer from elsewhere leaves open what the issuer did with the form.
		Effect.mapError((reason) => failed(operation, reason === "elsewhere" ? "no_answer" : reason)),
	);
