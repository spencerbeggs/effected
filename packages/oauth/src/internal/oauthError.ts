// The errors that `internal/` builds, and what one of them says of a refresh token: `OAuthClient` and `OAuthMetadata`
// publish them by name.
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

/**
 * The issuer did not do what a request asked.
 *
 * @remarks
 * `reason` says how far the request came:
 *
 * - `not_sent`: the connection was certainly never opened (the name did not
 *   resolve, the connection was refused or timed out before it opened, the
 *   network was unreachable when it was tried), or the issuer has no address
 *   for the operation. Nothing was acted on. This holds only for an `HttpClient` with no retry of its own below
 *   a step such as `transform` or `timeout`, over a transport that neither
 *   redirects nor retries by itself, as a custom `fetch` might. An earlier
 *   attempt of such a one may have arrived, and nothing here can tell.
 * - `no_answer`: no answer came within the time limit, or the connection
 *   failed in a way that leaves open whether the request arrived, or the answer
 *   came from another address than the one asked. It may have been acted on.
 * - `refused`: the issuer answered another status than 200.
 * - `unreadable_answer`: it answered 200 with something else than a token set:
 *   no access token, more than 64 KiB, bytes that are not UTF-8, or an answer
 *   that broke off.
 * - `not_validated`: it answered a token set, and the client's `validate` did
 *   not finish within the time limit. The tokens were revoked, as far as that
 *   goes, so after a refresh neither the old ones nor the new ones are good.
 *
 * After a failed refresh the refresh token may be sent again on `not_sent`, and
 * where the issuer itself refused the request: `refused` with a status from 400
 * to 499 and a `code` other than `invalid_grant`.
 * {@link OAuthClient.isRefreshTokenUnspent} tells these two from the rest. In
 * every other case the issuer may have replaced it, and many read a second use
 * of the old one as theft and end the sign-in.
 *
 * It carries no part of the answer but its status and OAuth error code, and no
 * cause, since a transport's error holds the request and with it the secrets.
 *
 * @public
 */
export class OAuthRequestFailedError extends Schema.TaggedError<OAuthRequestFailedError>()("OAuthRequestFailedError", {
	/** Which request failed. */
	operation: Schema.Literals(["exchange", "refresh", "revoke"]),
	/** How far it came; the routing key. */
	reason: Schema.Literals(["not_sent", "no_answer", "refused", "unreadable_answer", "not_validated"]),
	/** The status of the answer, where there was one. */
	status: Schema.optionalKey(Schema.Int),
	/**
	 * The issuer's OAuth error code, kept only when it is 1 to 64 lowercase
	 * letters and underscores. An answer over 64 KiB is not read and gives none.
	 */
	code: Schema.optionalKey(Schema.String),
	/** What happened, for a person. */
	message: Schema.String,
}) {}

/**
 * Whether the refresh token that a failed `refresh` was given may be sent
 * again, judged by the error alone.
 *
 * @remarks
 * It is `true` for an {@link OAuthClient.OAuthRequestFailedError} of a refresh
 * in two cases: the request was `not_sent`, or the issuer itself refused it,
 * with a status from 400 to 499 and a `code` other than `invalid_grant`. It is
 * `false` for anything else, whatever it is. It is `false` for an error of an
 * exchange or a revocation: the question is only about a `refresh`. An error of
 * another installed copy of this package counts by its tag and its fields.
 *
 * Three things it cannot know, and each can make `true` wrong:
 *
 * - Where the error came from. A `validate` that uses another client, and fails
 *   with such an error of that one's refresh, runs after the issuer has already
 *   replaced this token. Give `validate` an error of its own.
 * - What the `HttpClient` did. One with a retry below a step such as
 *   `transform` or `timeout` may have sent the token before the attempt that
 *   failed as `not_sent`.
 * - What came before. Where an earlier refresh with the same token got no
 *   usable answer, the token is still in doubt, whatever this error says.
 *
 * `Session` asks this itself and keeps track of the earlier requests. It is for
 * a program that calls `refresh` and stores the tokens on its own.
 *
 * @example
 * ```ts
 * import { OAuthClient, TokenSet } from "@effected/oauth";
 * import { Effect } from "effect";
 *
 * declare const client: OAuthClient.OAuthClient;
 * declare const save: (tokens: TokenSet.TokenSet) => Effect.Effect<void>;
 * declare const forget: Effect.Effect<void>;
 *
 * const refresh = (tokens: TokenSet.TokenSet) =>
 *   client.refresh({ tokens, save }).pipe(
 *     Effect.tapError((error) => (OAuthClient.isRefreshTokenUnspent(error) ? Effect.void : forget)),
 *   );
 * ```
 *
 * @public
 */
export const isRefreshTokenUnspent = (error: unknown): boolean => {
	try {
		// By tag, since another installed copy has a class of its own.
		if (!Predicate.isTagged(error, "OAuthRequestFailedError")) return false;
		const { operation, reason, status, code }: Partial<Record<keyof OAuthRequestFailedError, unknown>> = error;
		if (operation !== "refresh") return false;
		if (reason === "not_sent") return true;
		// A proxy sends no OAuth error code.
		return (
			reason === "refused" &&
			Predicate.isNumber(status) &&
			status >= 400 &&
			status < 500 &&
			Predicate.isString(code) &&
			code !== "invalid_grant"
		);
	} catch {
		// A property that throws when it is read proves nothing.
		return false;
	}
};

/**
 * The issuer's addresses are not known, or are not safe to send a secret to.
 *
 * @remarks
 * `reason` is the routing key:
 *
 * - `unreachable`: a request for the issuer's metadata got no answer within the
 *   time limit, could not be sent, or lost its connection before the answer was
 *   whole.
 * - `refused`: the issuer answered another status than 200, or the answer came
 *   from another address than the one asked. A 404 counts only from the second
 *   of the two addresses that are asked.
 * - `malformed`: what it answered is no metadata document: no JSON, longer than
 *   64 KiB, without an endpoint that a sign-in needs, or with a field of the
 *   wrong type.
 * - `issuer_mismatch`: the document names another issuer than the one asked
 *   for. They are compared as strings, so a slash at the end counts.
 * - `insecure`: the issuer is neither https nor http on a loopback host, and
 *   was sent nothing. Or one of its endpoints is neither, or is http while the
 *   issuer is https.
 * - `no_s256`: the issuer lists the challenge methods it supports, and `S256`
 *   is not one of them.
 *
 * The first four, and `no_s256`, come only where the endpoints are read from
 * the issuer. No text of its answer is in the error.
 *
 * @public
 */
export class OAuthMetadataError extends Schema.TaggedError<OAuthMetadataError>()("OAuthMetadataError", {
	/** The issuer asked for, without user name, password, query or fragment. */
	issuer: Schema.String,
	/** Why the client could not be made; the routing key. */
	reason: Schema.Literals(["unreachable", "refused", "malformed", "issuer_mismatch", "insecure", "no_s256"]),
	/** What happened, for a person. */
	message: Schema.String,
}) {}
