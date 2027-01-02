/**
 * The client of one issuer: it builds the authorize URL, trades a code and a
 * refresh token for tokens, and revokes them.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { HttpClient } from "effect/http";
import type * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { errorCodeOf, tokensOf } from "./internal/answer.js";
import { callbackIssuerOf, expectIssuer } from "./internal/callbackIssuer.js";
import { discover } from "./internal/discovery.js";
import { checkEndpoints, checkIssuer } from "./internal/endpoints.js";
import { identify } from "./internal/identity.js";
import { OAuthRequestFailedError } from "./internal/oauthError.js";
import { Reached } from "./internal/reached.js";
import type { Answer } from "./internal/request.js";
import { DISCARD_TIMEOUT, TIMEOUT } from "./internal/request.js";
import type { Operation } from "./internal/tokenRequest.js";
import { failed, post } from "./internal/tokenRequest.js";
import type * as OAuthMetadata from "./OAuthMetadata.js";
import { TokenSet } from "./TokenSet.js";

export { OAuthRequestFailedError, isRefreshTokenUnspent } from "./internal/oauthError.js";

/**
 * The sign-in has ended, and the person signs in again: the issuer answered a
 * refresh with `invalid_grant` and a status from 400 to 499, or the token set
 * has no refresh token to spend.
 *
 * @public
 */
export class OAuthExpiredError extends Schema.TaggedError<OAuthExpiredError>()("OAuthExpiredError", {
	/** What happened, for a person. */
	message: Schema.String,
}) {}

/**
 * The tokens were refreshed and could not be saved. They are good, and the
 * refresh token they replace may be spent: save or use `tokens`, or the
 * sign-in is lost.
 *
 * @typeParam E - What the caller's `save` fails with.
 *
 * @public
 */
export class OAuthSaveFailedError<E = unknown> extends Schema.TaggedError<OAuthSaveFailedError<unknown>>()(
	"OAuthSaveFailedError",
	{
		/** The new tokens, which nothing has stored. */
		tokens: TokenSet,
		/** What `save` failed with. */
		cause: Schema.Unknown,
		/** What happened, for a person. It holds no text of `cause`. */
		message: Schema.String,
	},
) {
	/** What `save` failed with. */
	declare readonly cause: E;
}

/**
 * The issuer that a callback must come from, as {@link OAuthClient.callbackIssuer}
 * answers it and `LoopbackCallback.listen` takes it, as its `issuer`.
 *
 * @public
 */
export interface CallbackIssuer {
	/**
	 * The client's issuer. A callback that names another one is refused. They are
	 * compared as strings, so a slash at the end counts.
	 */
	readonly issuer: string;
	/** Whether a callback that names no issuer is refused too. */
	readonly issuerRequired: boolean;
}

/**
 * What {@link OAuthClient.make} takes.
 *
 * @typeParam E - What `validate` fails with.
 * @typeParam R - What `validate` needs, taken from where the client is made.
 *
 * @public
 */
export interface Options<E, R> {
	/**
	 * The issuer's address: https, or http on `127.0.0.1`, `[::1]` or
	 * `localhost`. It must be exactly what the issuer calls itself, a slash at
	 * the end included: the metadata, and a callback that names its issuer, are
	 * compared with it.
	 */
	readonly issuer: string;
	/** The id the issuer gave this program. */
	readonly clientId: string;
	/**
	 * A secret for an issuer that demands one, sent in the form of each request.
	 * One that ships with a program is known to everyone who has the program.
	 */
	readonly clientSecret?: Redacted.Redacted<string>;
	/** What to ask for. Many issuers give a refresh token only with `offline_access`. */
	readonly scopes: ReadonlyArray<string>;
	/** The API the tokens are for (RFC 8707), sent with the authorize URL, the exchange and each refresh. */
	readonly resource?: string;
	/**
	 * Where the issuer answers. Left out, they are read from the metadata the
	 * issuer publishes, once, when the client is made: see
	 * `OAuthMetadata.discover`. Given, they are used as they are and nothing is
	 * read.
	 */
	readonly endpoints?: OAuthMetadata.Endpoints;
	/**
	 * Looks at each token set before it is handed out, such as to refuse the
	 * wrong account. When it fails, or an exchange is interrupted while it runs,
	 * the tokens are revoked within 5 seconds, as far as that goes, and the
	 * caller gets its error.
	 *
	 * It may take as long as `timeout` says. Past that it is interrupted, the
	 * tokens are revoked the same way, and the step fails as `not_validated`.
	 *
	 * The services it needs are those provided where the client was made. Where
	 * the step that is run has one of them too, the step's is the one it gets.
	 */
	readonly validate?: (tokens: TokenSet) => Effect.Effect<void, E, R>;
	/** How long each request may take, its answer read, and `validate` after it: 30 seconds each by default. */
	readonly timeout?: Duration.Input;
}

/** What to revoke of a set: the refresh token, which ends the sign-in, or else the access token. */
const revocable = (tokens: TokenSet): Readonly<Record<"token" | "token_type_hint", string>> =>
	tokens.refreshToken === undefined
		? { token: Redacted.value(tokens.accessToken), token_type_hint: "access_token" }
		: { token: Redacted.value(tokens.refreshToken), token_type_hint: "refresh_token" };

const refusal = (operation: Operation, status: number, code: string | undefined): OAuthRequestFailedError =>
	failed(operation, "refused", { status, ...(code === undefined ? {} : { code }) });

/**
 * Whether the issuer says that the token it was sent is no longer good. RFC 6749 has status 400 for that, and the code
 * says the same with any other 4xx.
 */
const isEnded = ({ status, code }: OAuthRequestFailedError): boolean =>
	status !== undefined && status >= 400 && status < 500 && code === "invalid_grant";

/**
 * Signs a person in to one issuer with the authorization-code flow, PKCE and
 * no client secret.
 *
 * @remarks
 * Each step sends one request through the `HttpClient` the client was made
 * with, and never repeats it: an issuer that rotates refresh tokens reads a
 * second use of one as theft and ends the sign-in. The client's transport
 * applies. Its request steps (`mapRequest`, `prependUrl`, `tapRequest`) do not,
 * nor do headers in the fetch options where the step runs, so a form goes to
 * the issuer's own address with nothing added. No redirect is followed and no
 * trace header is sent. An answer is read up to 64 KiB.
 *
 * Its response steps do run. An answer that `filterStatusOk` or `filterStatus`
 * refuses is read as the answer it is, with its status and error code, and one
 * to a request for another address than the one asked is not used.
 *
 * Over `fetch`, options such as a proxy's dispatcher belong in the
 * `FetchHttpClient.RequestInit` where the steps run. Options provided to the
 * client's own layer alone are replaced by the ones that stop redirects.
 *
 * Do not give it a client with one of these:
 *
 * - `followRedirects`, which sends the form, secrets included, wherever an
 *   answer names. An answer from another address is not used and the step fails
 *   as `no_answer`, but by then the form has been sent on. One from the same
 *   address is used, although the form was sent twice.
 * - `filterStatusOk` with a `retry` on top of it, or with a step that replaces
 *   its error. A refusal then ends as `no_answer`, which hides
 *   {@link OAuthClient.OAuthExpiredError}. As the last step, with no retry
 *   below it, it hides nothing.
 * - A retry below `timeout`, `transform` or another step built on `transform`.
 *   A `retry` directly on the client is refused and the request fails as
 *   `no_answer`; one below such a step is not seen, and sends again. The
 *   step may then fail as `not_sent` although an earlier attempt arrived.
 *
 * A client without a retry of its own is best. With a `retry` or
 * `retryTransient` directly on it, a request made offline fails as `no_answer`
 * and not as `not_sent`, because the refused repeat hides why the first one
 * failed. A caller that keeps a sign-in on `not_sent` then loses it.
 *
 * @example
 * ```ts
 * import { OAuthClient, Pkce } from "@effected/oauth";
 * import type { Redacted } from "effect";
 * import { Effect } from "effect";
 *
 * declare const codeFromCallback: (url: string, state: string) => Effect.Effect<Redacted.Redacted<string>>;
 *
 * const signIn = Effect.gen(function* () {
 *   const client = yield* OAuthClient.make({
 *     issuer: "https://issuer.example.com",
 *     clientId: "example-client",
 *     scopes: ["read", "offline_access"],
 *   });
 *   const redirectUri = "http://127.0.0.1:50123/callback";
 *   const { verifier, challenge } = yield* Pkce.make;
 *   const state = yield* Pkce.makeState;
 *   const code = yield* codeFromCallback(client.authorizeUrl({ challenge, state, redirectUri }), state);
 *   return yield* client.exchange({ code, verifier, redirectUri });
 * });
 * ```
 *
 * @typeParam E - What the client's `validate` fails with.
 *
 * @public
 */
export interface OAuthClient<E = never> {
	/**
	 * The address to open in the browser.
	 *
	 * @remarks
	 * `state` is an unguessable value, such as `Pkce.makeState` answers. The callback
	 * brings it back, and a callback with another one is not this sign-in's.
	 */
	readonly authorizeUrl: (options: {
		readonly challenge: string;
		readonly state: string;
		readonly redirectUri: string;
	}) => string;

	/**
	 * Trades the callback's code for tokens. A code is good once, so a failure
	 * means starting the sign-in over. The caller may interrupt it.
	 *
	 * @remarks
	 * `redirectUri` is the one the authorize URL named.
	 */
	readonly exchange: (options: {
		readonly code: Redacted.Redacted<string>;
		readonly verifier: Redacted.Redacted<string>;
		readonly redirectUri: string;
	}) => Effect.Effect<TokenSet, OAuthRequestFailedError | E>;

	/**
	 * Trades the refresh token for a new token set, and saves it.
	 *
	 * @remarks
	 * An issuer may accept a refresh token once, and end the sign-in on a second
	 * use. So let one caller refresh at a time, and pass `save`: from the request
	 * to the end of `save` nothing can interrupt it, and the new token is not
	 * lost between the two. Without `save`, an interrupt that arrives meanwhile
	 * takes effect before the caller's next step. The client puts no time limit
	 * on `save`, so give it one of its own when it can wait.
	 *
	 * `save` must fail through its error channel, which gives the tokens back in
	 * {@link OAuthClient.OAuthSaveFailedError}. One that throws, or dies, is a
	 * defect, and the new tokens are lost with it.
	 *
	 * An answer that names no new refresh token, or no scope, leaves the old one
	 * in the set.
	 *
	 * After a failure the old refresh token may be sent again only in two cases,
	 * which {@link OAuthClient.isRefreshTokenUnspent} tells from the rest:
	 *
	 * - {@link OAuthClient.OAuthRequestFailedError} with the reason `not_sent`,
	 *   under the conditions named there.
	 * - `OAuthRequestFailedError` with the reason `refused`, a status from 400 to 499
	 *   and a `code` other than `invalid_grant`: the issuer itself refused the
	 *   request and spent nothing.
	 *
	 * After any other failure, `validate`'s and `save`'s included, take the token
	 * as spent and do not send it again, unless the issuer documents a time in
	 * which it answers a second use.
	 */
	readonly refresh: {
		(options: {
			readonly tokens: TokenSet;
			readonly save?: undefined;
		}): Effect.Effect<TokenSet, OAuthExpiredError | OAuthRequestFailedError | E>;
		<E2, R2>(options: {
			readonly tokens: TokenSet;
			readonly save: (next: TokenSet) => Effect.Effect<void, E2, R2>;
		}): Effect.Effect<TokenSet, OAuthExpiredError | OAuthRequestFailedError | OAuthSaveFailedError<E2> | E, R2>;
	};

	/**
	 * Ends the sign-in at the issuer, by its refresh token or else its access
	 * token. A token the issuer says is already gone counts as revoked.
	 *
	 * @remarks
	 * An access token already given out may stay good until it expires. An issuer
	 * with no revocation endpoint fails as `not_sent`.
	 */
	readonly revoke: (options: { readonly tokens: TokenSet }) => Effect.Effect<void, OAuthRequestFailedError>;
}

/**
 * The issuer that `client`'s callback must come from, to give to
 * `LoopbackCallback.listen` or to a callback of your own.
 *
 * @remarks
 * It is for a program that can sign in to several issuers. A bad one may send
 * the browser on to an honest one with this sign-in's `state`, and the honest
 * one's code would then go to the bad one. RFC 9207 has the issuer name
 * itself in the callback, as `iss`: compare that with `issuer` before you use
 * a `code` or an `error`, and refuse it where it differs or is there twice,
 * and where it is missing and `issuerRequired` is `true`. An issuer that
 * sends no `iss`, and does not say that it does, cannot be checked.
 *
 * Every client that {@link OAuthClient.make} answers has one, and a copy such
 * as `{ ...client }` has the same one. It is `none` for a client built
 * member by member, and for one made with another installed copy of `effect`.
 * Take the pair out with `Option.getOrThrow`, which ends such a program before
 * a callback is taken unchecked. Do not use `Option.getOrUndefined`: `listen`
 * dies on an `issuer` that is `undefined`.
 *
 * @public
 */
export const callbackIssuer = (client: Pick<OAuthClient<unknown>, "authorizeUrl">): Option.Option<CallbackIssuer> =>
	callbackIssuerOf(client);

/**
 * A client for one issuer, over the `HttpClient` provided here.
 *
 * @remarks
 * Without `endpoints` it reads them from the issuer's metadata, and fails
 * where that cannot be had: {@link OAuthMetadata.OAuthMetadataError} lists the
 * reasons.
 *
 * The issuer is https, or http on a loopback host, and so is each endpoint,
 * which may be http only where the issuer is. Otherwise it fails as
 * `insecure`, and an insecure issuer is sent nothing. With `endpoints` given
 * that is the only failure, and the type says so.
 *
 * @public
 */
export const make: {
	/** With `endpoints` given: nothing is read, and the only failure is `insecure`. */
	<E = never, R = never>(
		options: Options<E, R> & { readonly endpoints: OAuthMetadata.Endpoints },
	): Effect.Effect<
		OAuthClient<E>,
		OAuthMetadata.OAuthMetadataError & { readonly reason: "insecure" },
		HttpClient.HttpClient | R
	>;
	/** Without `endpoints`: they are read from the issuer's metadata. */
	<E = never, R = never>(
		options: Options<E, R>,
	): Effect.Effect<OAuthClient<E>, OAuthMetadata.OAuthMetadataError, HttpClient.HttpClient | R>;
} = Effect.fn("effected.oauth.OAuthClient.make")(function* <E, R>(options: Options<E, R>) {
	const { issuer, clientId, clientSecret, resource } = options;
	const timeout = options.timeout === undefined ? TIMEOUT : Duration.fromInputUnsafe(options.timeout);
	if (options.endpoints !== undefined) {
		yield* checkIssuer(issuer);
		yield* checkEndpoints(issuer, options.endpoints);
	}
	const endpoints = options.endpoints ?? (yield* discover(issuer, timeout));

	const http = yield* HttpClient.HttpClient;
	const services = yield* Effect.context<R>();

	const send = (operation: Operation, url: string, form: Readonly<Record<string, string>>, limit = timeout) =>
		post(http, {
			operation,
			url,
			form: {
				client_id: clientId,
				...(clientSecret === undefined ? {} : { client_secret: Redacted.value(clientSecret) }),
				...form,
			},
			timeout: limit,
		});

	/** The one request a step is for, with what may be known of it on the step's span. */
	const sendTraced = (
		operation: Operation,
		url: string,
		form: Readonly<Record<string, string>>,
	): Effect.Effect<Answer, OAuthRequestFailedError> =>
		Effect.annotateCurrentSpan("server.address", new URL(url).hostname).pipe(
			Effect.andThen(send(operation, url, form)),
			Effect.tap(({ status }) => Effect.annotateCurrentSpan("http.response.status_code", status)),
		);

	/** Revokes tokens nobody gets. Its failure changes nothing for the caller, who is told why they get none. */
	const discard = (tokens: TokenSet): Effect.Effect<void> =>
		endpoints.revocation === undefined
			? Effect.void
			: Effect.ignoreCause(
					send("revoke", endpoints.revocation, revocable(tokens), Duration.min(timeout, DISCARD_TIMEOUT)),
				);

	const validated = (
		operation: "exchange" | "refresh",
		tokens: TokenSet,
	): Effect.Effect<TokenSet, OAuthRequestFailedError | E> => {
		const { validate } = options;
		if (validate === undefined) return Effect.succeed(tokens);
		return Effect.suspend(() => validate(tokens)).pipe(
			// What it needs comes from where the client was made; the clock, the tracer and the rest from the step.
			Effect.updateContext((current: Context.Context<never>) => Context.merge(services, current)),
			// Holds in a refresh too, which is uninterruptible: the limit runs `validate` in a fiber of its own.
			Effect.timeoutOrElse({
				duration: timeout,
				orElse: () => Effect.fail(failed(operation, "not_validated", { status: 200 })),
			}),
			// On an interrupt too, for which no `tapCause` runs.
			Effect.onError(() => discard(tokens)),
			Effect.as(tokens),
		);
	};

	/** One grant at the token endpoint, from its form to a token set. */
	const grant = Effect.fn(function* (
		operation: "exchange" | "refresh",
		form: Readonly<Record<string, string>>,
		previous?: TokenSet,
	) {
		// Read before the request, so the expiry errs early.
		const sentAt = yield* Clock.currentTimeMillis;
		const { status, text } = yield* sendTraced(operation, endpoints.token, form);
		if (status !== 200) return yield* refusal(operation, status, yield* errorCodeOf(text));
		const tokens = yield* tokensOf(text, sentAt, previous);
		return tokens ?? (yield* failed(operation, "unreadable_answer", { status }));
	});

	const exchange = Effect.fn("effected.oauth.OAuthClient.exchange")(function* (
		request: Parameters<OAuthClient<E>["exchange"]>[0],
	) {
		const tokens = yield* grant("exchange", {
			grant_type: "authorization_code",
			code: Redacted.value(request.code),
			redirect_uri: request.redirectUri,
			code_verifier: Redacted.value(request.verifier),
			...(resource === undefined ? {} : { resource }),
		});
		return yield* validated("exchange", tokens);
	}, SpanSeal.seal);

	const refresh = Effect.fn("effected.oauth.OAuthClient.refresh")(
		function* <E2, R2>(request: {
			readonly tokens: TokenSet;
			readonly save?: ((next: TokenSet) => Effect.Effect<void, E2, R2>) | undefined;
		}) {
			const { tokens, save } = request;
			if (tokens.refreshToken === undefined) {
				return yield* OAuthExpiredError.make({ message: "the sign-in cannot be renewed: sign in again" });
			}
			const form = {
				grant_type: "refresh_token",
				refresh_token: Redacted.value(tokens.refreshToken),
				...(resource === undefined ? {} : { resource }),
			};
			const granted = yield* grant("refresh", form, tokens).pipe(
				Effect.catchIf(isEnded, () => OAuthExpiredError.make({ message: "the sign-in has ended: sign in again" })),
			);
			(yield* Reached)("granted");
			const next = yield* validated("refresh", granted);
			if (save !== undefined) {
				yield* Effect.mapError(
					Effect.suspend(() => save(next)),
					(cause) =>
						new OAuthSaveFailedError<E2>({
							tokens: next,
							cause,
							message: "the sign-in was renewed and its new tokens could not be saved",
						}),
				);
			}
			return next;
		},
		Effect.uninterruptible,
		SpanSeal.seal,
	) as OAuthClient<E>["refresh"];

	const revoke = Effect.fn("effected.oauth.OAuthClient.revoke")(function* ({ tokens }: { readonly tokens: TokenSet }) {
		if (endpoints.revocation === undefined) {
			(yield* Reached)("no_revocation_endpoint");
			return yield* OAuthRequestFailedError.make({
				operation: "revoke",
				reason: "not_sent",
				message: "the revoke was not sent: the issuer has no revocation endpoint",
			});
		}
		const { status, text } = yield* sendTraced("revoke", endpoints.revocation, revocable(tokens));
		if (status === 200) return;
		const refused = refusal("revoke", status, yield* errorCodeOf(text));
		// A token that is already gone is revoked.
		if (isEnded(refused) || (status === 400 && refused.code === "invalid_token")) return;
		return yield* refused;
	}, SpanSeal.seal);

	const authorizeUrl: OAuthClient<E>["authorizeUrl"] = ({ challenge, state, redirectUri }) => {
		const url = new URL(endpoints.authorization);
		const query: Readonly<Record<string, string | undefined>> = {
			client_id: clientId,
			response_type: "code",
			redirect_uri: redirectUri,
			scope: options.scopes.length === 0 ? undefined : options.scopes.join(" "),
			state,
			resource,
			code_challenge: challenge,
			code_challenge_method: "S256",
		};
		for (const [name, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(name, value);
		return url.href;
	};

	const client: OAuthClient<E> = { authorizeUrl, exchange, refresh, revoke };
	return expectIssuer(identify(client, options), issuer, endpoints.issuerInCallback === true);
	// The checks of given endpoints fail with nothing but `insecure`, which their own type does not say.
}, SpanSeal.seal) as typeof make;
