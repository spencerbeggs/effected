/**
 * Receives the authorization code on this machine, as RFC 8252 describes for
 * programs that open the system's browser.
 *
 * @packageDocumentation
 */

import type { IncomingMessage } from "node:http";
import * as ConstantTime from "@effected/crypto/ConstantTime";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import type { SecureRandom } from "effect/crypto";
import * as Deferred from "effect/Deferred";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import { ERROR_CODE } from "../internal/answer.js";
import type * as OAuthClient from "../OAuthClient.js";
import * as Pkce from "../Pkce.js";
import type { Answer } from "./internal/callbackServer.js";
import { serve } from "./internal/callbackServer.js";

/**
 * No authorization code came.
 *
 * @remarks
 * `reason` is the routing key:
 *
 * - `port_taken`: the port could not be listened on. Another program has it, or
 *   this one may not use it.
 * - `refused`: the issuer sent the browser back with an error, for example
 *   because the person said no.
 * - `issuer_mismatch`: the callback names another issuer than the one that was
 *   expected, or one more than once, or none where one is required. Its
 *   authorization code was not used. Either the program's issuer is not written
 *   as the issuer writes it, or another issuer answered.
 * - `timeout`: no callback came within the time limit.
 *
 * Its only text from the callback is the issuer's error code, in `code`.
 *
 * @public
 */
export class CallbackError extends Schema.TaggedError<CallbackError>()("CallbackError", {
	/** Why there is no authorization code; the routing key. */
	reason: Schema.Literals(["port_taken", "refused", "issuer_mismatch", "timeout"]),
	/**
	 * The issuer's OAuth error code, such as `access_denied`. Kept only when
	 * there is one and it is 1 to 64 lowercase letters and underscores. Never
	 * the authorization code, which {@link LoopbackCallback.Listener} answers as `code`
	 * and no error holds.
	 */
	code: Schema.optionalKey(Schema.String),
	/** What happened, for a person. */
	message: Schema.String,
}) {}

/**
 * How {@link LoopbackCallback.listen} listens, and with `issuer` which issuer
 * the callback must come from.
 *
 * @public
 */
export interface Options {
	/**
	 * The issuer that the callback must come from, and whether it must name it:
	 * the pair in what `OAuthClient.callbackIssuer` answers for a client. Left
	 * out, no callback's issuer is checked.
	 *
	 * Take it out with `Option.getOrThrow` and not with `Option.getOrUndefined`.
	 * A key that is there and holds `undefined`, or anything else than the pair,
	 * is a defect.
	 */
	readonly issuer?: OAuthClient.CallbackIssuer;
	/**
	 * Never set. It has the compiler refuse an `Option` spread in here, which
	 * would bring no `issuer`. Where the types do not stop it, `listen` dies on
	 * one that holds a pair. A spread of `none` leaves nothing to see.
	 */
	readonly _tag?: never;
	/**
	 * The port, for an issuer that accepts no other. Defaults to a free one, as
	 * `0` does. A number that is no port, such as 70000, is a defect.
	 */
	readonly port?: number;
	/**
	 * The path of the redirect URI, as a URL writes it: a leading slash, no
	 * query and no fragment. Any other text is a defect. Defaults to `/callback`.
	 */
	readonly path?: string;
	/** How long after `listen` a callback still counts. Defaults to 5 minutes. */
	readonly timeout?: Duration.Input;
	/**
	 * The HTML document that the browser shows once the code is here. It is sent
	 * as given, so put no text in it that you did not write. Inline styles work;
	 * scripts, images and anything else that would be loaded do not. After a
	 * refusal or the time limit the browser shows a page of this package.
	 */
	readonly page?: string;
}

/**
 * A server that waits for one sign-in's callback.
 *
 * @public
 */
export interface Listener {
	/** The redirect URI for the authorize URL and the exchange: `http://127.0.0.1`, the port and the path. */
	readonly redirectUri: string;
	/** The `state` for the authorize URL. A callback without it does not count. */
	readonly state: string;
	/**
	 * Waits for the authorization code. The first callback that counts, or the
	 * time limit, settles it, and it answers the same every time. A wait that is
	 * not settled when the scope closes is interrupted.
	 */
	readonly code: Effect.Effect<Redacted.Redacted<string>, CallbackError>;
}

/** A page of this package. Nothing in it comes from a request. */
const pageOf = (title: string, text: string): string =>
	`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1><p>${text}</p></body></html>`;

const RECEIVED = pageOf("Sign-in received", "You can close this window and return to the program.");
const NOT_COMPLETED = pageOf("Sign-in not completed", "You can close this window. Return to the program to try again.");
const NOT_FOUND: Answer = { status: 404, page: pageOf("Not found", "There is nothing here.") };
const NOT_ALLOWED: Answer = { status: 405, page: pageOf("Not allowed", "This address is only for signing in.") };
const NOT_OURS: Answer = {
	status: 400,
	page: pageOf("Not a sign-in", "This is not the answer the program is waiting for."),
};

const refusal = (errors: ReadonlyArray<string>): CallbackError => {
	const [code] = errors;
	return errors.length === 1 && code !== undefined && ERROR_CODE.test(code)
		? CallbackError.make({ reason: "refused", code, message: `the issuer refused the sign-in: ${code}` })
		: CallbackError.make({ reason: "refused", message: "the issuer refused the sign-in" });
};

const wrongIssuer = ({ length }: ReadonlyArray<string>): CallbackError => {
	const names =
		length === 0
			? "no issuer, and this issuer says that it always does"
			: length === 1
				? "another issuer than this sign-in's (a slash at its end counts)"
				: "an issuer more than once";
	return CallbackError.make({ reason: "issuer_mismatch", message: `the callback names ${names}` });
};

const portTaken = (port: number): CallbackError =>
	CallbackError.make({
		reason: "port_taken",
		message: `${port === 0 ? "no port" : `port ${port}`} on 127.0.0.1 could be listened on`,
	});

const isPair = (value: unknown): value is OAuthClient.CallbackIssuer =>
	Predicate.hasProperty(value, "issuer") &&
	Predicate.isString(value.issuer) &&
	Predicate.hasProperty(value, "issuerRequired") &&
	Predicate.isBoolean(value.issuerRequired);

/**
 * What is wrong with how a caller that the types did not stop names the issuer, and `undefined` where nothing is. Each of
 * these would check less than was asked for. By the keys, inherited ones too: `value` is what a spread `Option` leaves,
 * and an `issuer` that is `undefined` is what `Option.getOrUndefined` answers for a client with none.
 */
const misnamedIssuer = (options: Options): string | undefined => {
	if ("value" in options || "_tag" in options) return "the options are an Option, or one was spread into them";
	if ("issuerRequired" in options) return "issuerRequired is no option of its own: it belongs inside the pair";
	if (!("issuer" in options) || isPair(options.issuer)) return undefined;
	return Predicate.isNullish(options.issuer)
		? "issuer is there and holds nothing: leave the key out where no issuer is to be checked"
		: "issuer is not the pair of a string issuer and a boolean issuerRequired";
};

/** Whether a callback that names these issuers comes from the expected one. */
const isFrom = ({ issuer, issuerRequired }: OAuthClient.CallbackIssuer, named: ReadonlyArray<string>): boolean =>
	named.length === 0 ? !issuerRequired : named.length === 1 && named[0] === issuer;

/** What the server says to each request, settling `code` on the way. */
const answerer = (
	{
		path,
		state,
		page,
		expected,
	}: {
		readonly expected: OAuthClient.CallbackIssuer | undefined;
		readonly path: string;
		readonly state: string;
		readonly page: string;
	},
	code: Deferred.Deferred<Redacted.Redacted<string>, CallbackError>,
) => {
	let received = false;
	return ({ method, url = "" }: IncomingMessage): Answer => {
		const end = url.indexOf("?");
		if ((end === -1 ? url : url.slice(0, end)) !== path) return NOT_FOUND;
		if (method !== "GET") return NOT_ALLOWED;
		const query = new URLSearchParams(end === -1 ? "" : url.slice(end));

		const [given, ...others] = query.getAll("state");
		if (given === undefined || others.length > 0 || !ConstantTime.equal(state, given)) return NOT_OURS;
		const named = query.getAll("iss");
		const errors = query.getAll("error");
		// First, since neither a code nor an error of another issuer is this sign-in's.
		if (expected !== undefined && !isFrom(expected, named)) {
			Deferred.doneUnsafe(code, Effect.fail(wrongIssuer(named)));
		} else if (errors.length > 0) {
			Deferred.doneUnsafe(code, Effect.fail(refusal(errors)));
		} else {
			const [value, ...more] = query.getAll("code");
			if (!value || more.length > 0) return NOT_OURS;
			if (Deferred.doneUnsafe(code, Effect.succeed(Redacted.make(value)))) received = true;
		}
		// By what was settled and not by this request: a page that is loaded again says the same.
		return { status: 200, page: received ? page : NOT_COMPLETED };
	};
};

/**
 * Listens on `127.0.0.1` for the callback of one sign-in, until the scope
 * closes.
 *
 * @remarks
 * Any program on the machine can send a request to the port. Only a `GET` of
 * the path with the right `state`, given once, counts. Every other one is
 * refused and the wait goes on: another path is answered 404, another method
 * 405, and a wrong, missing or repeated `state` 400. So is the right one with
 * no `error` and without exactly one `code`.
 *
 * So a program that does not know the `state` cannot end the sign-in. One
 * that knows it can, with an `error` or a code of its own. The `state` is in
 * the authorize URL, and `Browser.open` shows that URL to programs that can
 * list process arguments, while its helper runs. The verifier stays unknown
 * to them.
 *
 * With `issuer`, a callback with the right `state` must also come from that
 * issuer. One that names another, or names one twice, or names none where
 * its `issuerRequired` is `true`, ends the wait as `issuer_mismatch` before
 * its `code` or `error` is used. `OAuthClient.callbackIssuer` says what that
 * protects from. Pass the pair it answers, as below: without it nothing is
 * checked.
 *
 * The pages are fixed and show nothing of a request. They are not stored and
 * send no referrer, since their address holds the code.
 *
 * Closing the scope frees the port. It ends every connection, but leaves the
 * page that is being sent up to a second to arrive.
 *
 * Provide `SecureRandom` from `effect/crypto`, for example
 * `SecureRandom.layerWebCrypto`.
 *
 * @example
 * ```ts
 * import { OAuthClient, Pkce } from "@effected/oauth";
 * import { Browser, LoopbackCallback } from "@effected/oauth/node";
 * import { Effect, Option } from "effect";
 *
 * const signIn = (client: OAuthClient.OAuthClient) =>
 *   Effect.gen(function* () {
 *     const { verifier, challenge } = yield* Pkce.make;
 *     const issuer = Option.getOrThrow(OAuthClient.callbackIssuer(client));
 *     const { redirectUri, state, code } = yield* LoopbackCallback.listen({ issuer });
 *     yield* Browser.open(client.authorizeUrl({ challenge, state, redirectUri }));
 *     return yield* client.exchange({ code: yield* code, verifier, redirectUri });
 *   }).pipe(Effect.scoped);
 * ```
 *
 * @public
 */
export const listen: (
	options?: Options,
) => Effect.Effect<Listener, CallbackError, Scope.Scope | SecureRandom.SecureRandom> = Effect.fnUntraced(function* (
	options: Options = {},
) {
	const { port = 0, path = "/callback", timeout = "5 minutes", page = RECEIVED, issuer: expected } = options;
	if (URL.parse(`http://127.0.0.1${path}`)?.pathname !== path) {
		return yield* Effect.die(new Error("LoopbackCallback.listen: path is not a URL path with a leading slash"));
	}
	const misnamed = misnamedIssuer(options);
	if (misnamed !== undefined) {
		return yield* Effect.die(
			new Error(
				`LoopbackCallback.listen: ${misnamed}. Pass Option.getOrThrow(OAuthClient.callbackIssuer(client)) as issuer.`,
			),
		);
	}
	const state = yield* Pkce.makeState;
	const code = yield* Effect.acquireRelease(
		Deferred.make<Redacted.Redacted<string>, CallbackError>(),
		// Nothing can settle it any more, so nobody is left waiting.
		Deferred.interrupt,
	);
	// The span is around the server alone: its end would show `state` with the rest of the answer.
	const bound = yield* serve(port, answerer({ expected, path, state, page }, code)).pipe(
		Effect.mapError(() => portTaken(port)),
		SpanSeal.seal,
		Effect.withSpan("effected.oauth.LoopbackCallback.listen"),
	);
	yield* Effect.sleep(timeout).pipe(
		Effect.andThen(
			Deferred.fail(code, CallbackError.make({ reason: "timeout", message: "no callback came within the time limit" })),
		),
		Effect.forkScoped({ startImmediately: true }),
	);
	return {
		redirectUri: `http://127.0.0.1:${bound}${path}`,
		state,
		code: Deferred.await(code).pipe(SpanSeal.seal, Effect.withSpan("effected.oauth.LoopbackCallback.code")),
	};
});
