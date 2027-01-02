/**
 * One person's stored sign-in, shared by several processes: it signs the
 * person in and out, and answers an access token that is refreshed when it has
 * to be.
 *
 * @packageDocumentation
 */

import { randomUUID } from "node:crypto";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import type { Digest, SecureRandom } from "effect/crypto";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import type { ChildProcessSpawner } from "effect/process";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { callbackIssuerOf } from "../internal/callbackIssuer.js";
import { differences } from "../internal/identity.js";
import { isRefreshTokenUnspent } from "../internal/oauthError.js";
import type { Point } from "../internal/reached.js";
import { Reached } from "../internal/reached.js";
import { DISCARD_TIMEOUT } from "../internal/request.js";
import type * as OAuthClient from "../OAuthClient.js";
import * as Pkce from "../Pkce.js";
import * as TokenSet from "../TokenSet.js";
import * as Browser from "./Browser.js";
import { preflightOf } from "./internal/preflight.js";
import * as LoopbackCallback from "./LoopbackCallback.js";
import type { SignInRecord } from "./TokenStore.js";
import { TokenStore, TokenStoreError } from "./TokenStore.js";

/**
 * How far the clock may be, on or back, from the {@link Times} of a lock for it to be this holder's still: an hour less
 * than the day after which the store lets another program have it.
 */
const SURE_HOLD = Duration.toMillis(Duration.hours(23));

/** The lock may be another program's by now. Never leaves this module. */
class Stopped {
	readonly _tag = "Stopped";
}
const isStopped = (error: unknown): boolean => error instanceof Stopped;

/** When the lock was asked for, and when it was taken: the clock may be set while the holder waits for it. */
type Times = readonly [asked: number, taken: number];

/** Fails as {@link Stopped} unless the lock of these times is certainly held still. */
const stillHeld = (times: Times): Effect.Effect<void, Stopped> =>
	Effect.flatMap(Clock.currentTimeMillis, (now) =>
		times.every((time) => Math.abs(now - time) < SURE_HOLD) ? Effect.void : Effect.fail(new Stopped()),
	);

/**
 * There is no usable sign-in, and the person signs in again.
 *
 * @remarks
 * `reason` is the routing key:
 *
 * - `none`: nothing is stored. Nobody signed in, or somebody signed out.
 * - `expired`: the issuer has ended the sign-in, or the access token is no
 *   longer good and there is no refresh token. The store is cleared, so the
 *   next call says `none`.
 * - `in_doubt`: a refresh was sent and it is not known what became of it: no
 *   usable answer came, or the program that sent it was ended. The issuer may
 *   have spent the refresh token, and may end the sign-in on a second use, so
 *   it is not sent again. The record stays until the person signs in or out.
 *
 * @public
 */
export class SignInRequiredError extends Schema.TaggedError<SignInRequiredError>()("SignInRequiredError", {
	/** Why the person signs in again; the routing key. */
	reason: Schema.Literals(["none", "expired", "in_doubt"]),
	/** What happened, for a person. */
	message: Schema.String,
}) {}

const MESSAGES: Readonly<Record<SignInRequiredError["reason"], string>> = {
	none: "nobody is signed in: sign in first",
	expired: "the sign-in has ended: sign in again",
	in_doubt: "the sign-in could not be renewed, and it is not known whether it is still good: sign in again",
};

const signInRequired = (reason: SignInRequiredError["reason"]) =>
	SignInRequiredError.make({ reason, message: MESSAGES[reason] });

/**
 * What {@link Session.make} takes.
 *
 * @typeParam E - What the client's `validate` fails with.
 *
 * @public
 */
export interface Options<E> {
	/**
	 * The client. It must be for the issuer, client id and `resource` that the
	 * `TokenStore` keeps. Its `validate` uses the tokens it is given and never
	 * this session, which would wait for the lock that its own refresh holds.
	 *
	 * Wrap a client as `{ ...client, refresh }`. One rebuilt member by member has
	 * no issuer to check a callback against, and `make` dies on it.
	 *
	 * A `refresh` of your own passes `save` on to the client's. The new tokens
	 * are then stored before the client answers. Where `save` was not called,
	 * the session stores the new tokens that `refresh` answers, and whatever
	 * fails or stops between the client's answer and the wrapper's own loses
	 * them. A wrapper that answers the set it was given, as a fallback, has no
	 * new ones: the refresh stays pending, as after one that got no answer, and
	 * the next call that needs one fails as `in_doubt`, unless `resendWithin`
	 * allows one more try. That holds offline too, where the failure itself would
	 * have left the sign-in as it was. Such a fallback answers the set it was
	 * given and never an earlier one: the session takes any other set for a new
	 * one, and would store and send a refresh token that is already spent.
	 *
	 * The type of `exchange` here also names `E` as a service it needs, which is
	 * how `E` is read. A function that is passed `options.client.exchange` itself
	 * then seems to need that service: call it there instead, or annotate it as
	 * `OAuthClient.OAuthClient<E>["exchange"]`.
	 *
	 * The client and the store are the program's own and are trusted: a getter
	 * or proxy of theirs that throws is a defect here.
	 */
	readonly client: OAuthClient.OAuthClient<NoInfer<E> | OAuthClient.OAuthRequestFailedError> & {
		// A `validate` may fail with the client's own class too. A session fails with it in any case, so `E` leaves it out.
		// The one place `E` is read from. A wrapper, or a client of another copy of this package, brings a `refresh` of its
		// own, whose failures would go into `E`, such as the other copy's `OAuthSaveFailedError`. The session's type leaves
		// them out. At run time the session passes one on.
		// `E` stands for what the exchange needs as well, which is always `never`. Without that, a client that fails as
		// `OAuthRequestFailedError` alone has this class read as its `E`, and its session is not assignable to `Session`.
		readonly exchange: (
			...request: Parameters<OAuthClient.OAuthClient["exchange"]>
		) => Effect.Effect<TokenSet.TokenSet, OAuthClient.OAuthRequestFailedError | E, E>;
	};
	/**
	 * For an issuer that documents a grace period, in which it answers a second
	 * use of a refresh token: how long after a refresh that got no usable answer
	 * its token is sent once more. The time is counted from just before the
	 * first request, and the second one needs time to arrive, so make it
	 * clearly shorter than the issuer's period. Left out, no token is ever sent
	 * a second time. With an issuer that has no such period, it ends sign-ins.
	 */
	readonly resendWithin?: Duration.Input;
}

/**
 * How {@link Session.Session.signIn} receives the callback.
 *
 * @public
 */
export interface SignInOptions {
	/** How long the person may take. Defaults to 5 minutes. */
	readonly timeout?: Duration.Input;
	/** The port of the callback, for an issuer that accepts no other. Defaults to a free one. */
	readonly port?: number;
}

/**
 * {@link Session.SignInOptions}, and the caller's own way to bring the person to the
 * issuer.
 *
 * @typeParam R - What `open` needs.
 *
 * @public
 */
export interface SignInWithOpenOptions<R> extends SignInOptions {
	/**
	 * Is given the URL to sign in at, to open or to print it. It has no error
	 * to fail with: where the browser cannot be opened, show the URL, and the
	 * sign-in goes on waiting for the callback. It may run for as long as it
	 * likes, and is interrupted when the callback is here or the time is up.
	 */
	readonly open: (url: string) => Effect.Effect<void, never, R>;
}

/** What is still to be done to the stored record that `owns` knows: put `record` in its place, or clear it for `undefined`. */
interface Settlement {
	readonly owns: (stored: SignInRecord) => boolean;
	readonly record: SignInRecord | undefined;
}

/** The token in the clear, to compare it. */
const plain = (token: Redacted.Redacted<string> | undefined): string | undefined =>
	token === undefined ? undefined : Redacted.value(token);

/** A record with this set of tokens, whether a refresh of it is pending or not. An issuer may repeat one of the two. */
const hasTokens =
	(set: TokenSet.TokenSet): Settlement["owns"] =>
	({ tokens }) =>
		plain(tokens.accessToken) === plain(set.accessToken) && plain(tokens.refreshToken) === plain(set.refreshToken);

/** Runs a step of the client, and hears what it reached. */
const heeding =
	(reached: Set<Point>) =>
	<A, E, R>(step: Effect.Effect<A, E, R>) =>
		Effect.provideService(step, Reached, (point) => {
			reached.add(point);
		});

/** Whether `then` is less than `millis` ago. A clock that was set back does not say, which counts as too long. */
const isWithin = (then: number, millis: number): Effect.Effect<boolean> =>
	Effect.map(Clock.currentTimeMillis, (now) => now >= then && now - then < millis);

/** The stored access token, where it is good now and is not the one that was refused. */
const usable = (
	{ tokens }: SignInRecord,
	refused: Redacted.Redacted<string> | undefined,
): Effect.Effect<Redacted.Redacted<string> | undefined> =>
	Effect.map(Clock.currentTimeMillis, (now) =>
		TokenSet.isExpired(tokens, now) ||
		(refused !== undefined && Redacted.value(refused) === Redacted.value(tokens.accessToken))
			? undefined
			: tokens.accessToken,
	);

/**
 * One person's sign-in, shared by every process that uses the same
 * `TokenStore`.
 *
 * @remarks
 * Many issuers accept a refresh token once, and end the whole sign-in when it
 * is used again. So one caller refreshes at a time, under the store's lock,
 * and the others use what it saved. Before a refresh is sent, the store
 * records that it is pending. A process that finds such a record under the
 * lock knows that a refresh was not finished, for example because the program
 * crashed, and does not send the token again: it fails as
 * {@link Session.SignInRequiredError} with the reason `in_doubt`.
 *
 * What a failed refresh leaves:
 *
 * - `not_sent`, or a refusal by the issuer itself (a status from 400 to 499
 *   with an OAuth error code other than `invalid_grant`): the sign-in is as it
 *   was, and a later call tries again. A laptop that is offline keeps its
 *   sign-in.
 * - `invalid_grant` with such a status, or tokens that the client's `validate`
 *   did not accept: the sign-in is gone, and the store is cleared.
 * - No answer, an unreadable one, or any other refusal, such as a proxy's 502:
 *   the call fails as `OAuthRequestFailedError`, and the next one that needs a
 *   refresh as `in_doubt`. `resendWithin` allows one more attempt.
 *
 * `not_sent` is only as true as the client's `HttpClient`. One with a retry of
 * its own below a step such as `transform` or `timeout`, or a transport that
 * redirects or retries by itself, can send a token twice and end the sign-in,
 * and nothing here can tell. Give the client one without.
 *
 * A refresh that has begun cannot be interrupted until its new tokens are
 * stored, or until the store has failed to take them. It takes as long as the
 * client's limits and the store allow, about a minute at most with the
 * defaults and a store that answers.
 *
 * A call can wait for the lock twice. Where the program was stopped for 23
 * hours or more while it had the lock, or the clock was set by as much, the
 * call gives the lock back and starts over once. That second wait can be
 * interrupted, and the new tokens of a refresh are then only in memory.
 *
 * Nothing of a good sign-in is kept in memory, because another process may
 * sign out: each call reads the store. Only what a failed write or clear left
 * to do is remembered, and done before anything else by the next call, and
 * the tokens that `signOut` could not revoke, for the next `signOut`. Both are
 * lost when the program ends.
 *
 * @example
 * ```ts
 * import { OAuthClient } from "@effected/oauth";
 * import { Session } from "@effected/oauth/node";
 * import { Console, Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const client = yield* OAuthClient.make({
 *     issuer: "https://issuer.example.com",
 *     clientId: "example-client",
 *     scopes: ["read", "offline_access"],
 *   });
 *   const session = yield* Session.make({ client });
 *   return yield* session.accessToken.pipe(
 *     Effect.catchTag("SignInRequiredError", ({ message }) =>
 *       Effect.gen(function* () {
 *         yield* Console.error(message);
 *         const tokens = yield* session.signIn({ open: (url) => Console.error(`Sign in at ${url}`) });
 *         return tokens.accessToken;
 *       }),
 *     ),
 *   );
 * });
 * // Provide a `TokenStore` layer, an `HttpClient`, and `SecureRandom` and `Digest` at the program's edge.
 * ```
 *
 * @typeParam E - What the client's `validate` fails with.
 *
 * @public
 */
export interface Session<E = never> {
	/**
	 * Signs the person in: opens the issuer's page, waits for the callback on
	 * `127.0.0.1`, trades its code for tokens and stores them in place of the
	 * sign-in that was there.
	 *
	 * @remarks
	 * With `open`, the caller brings the person to the URL, and a browser that
	 * does not open is the caller's to handle: print the URL. Without it,
	 * `Browser.open` is used, and its `BrowserError` ends the sign-in, since
	 * nobody has seen the URL.
	 *
	 * The store is read first, and with `layerKeychain` the keychain is asked
	 * for, so that neither fails after the person has signed in for nothing. A
	 * directory that cannot be written, and a keychain that answers and then
	 * keeps no new key, show only when the tokens are stored. No lock is held
	 * while the person is in the browser. Of two sign-ins at once the one stored
	 * last stays. The one it replaces, like an earlier sign-in, is not revoked:
	 * call `signOut` first for that.
	 *
	 * When the tokens cannot be stored, or it is interrupted before they are,
	 * they are revoked within 5 seconds, as far as that goes. An interrupt after
	 * the issuer acted on the exchange, and before its answer arrived, revokes
	 * nothing: this program never had those tokens.
	 */
	readonly signIn: {
		/** With the caller's own way to show the URL. */
		<R = never>(
			options: SignInWithOpenOptions<R>,
		): Effect.Effect<
			TokenSet.TokenSet,
			LoopbackCallback.CallbackError | OAuthClient.OAuthRequestFailedError | TokenStoreError | E,
			SecureRandom.SecureRandom | Digest.Digest | R
		>;
		/** With the default browser, whose failure fails the sign-in. */
		(
			options?: SignInOptions & { readonly open?: undefined },
		): Effect.Effect<
			TokenSet.TokenSet,
			Browser.BrowserError | LoopbackCallback.CallbackError | OAuthClient.OAuthRequestFailedError | TokenStoreError | E,
			SecureRandom.SecureRandom | Digest.Digest | ChildProcessSpawner.ChildProcessSpawner
		>;
	};

	/**
	 * An access token for the next request, refreshed first where it has ended
	 * or is about to. Ask for it anew for each request.
	 *
	 * @remarks
	 * A token that is good by the clock is answered with no request and no lock,
	 * also while a refresh of it is pending. Only the API can say that it was
	 * refused: see `replaceToken`.
	 *
	 * When the tokens were refreshed and could not be stored, it fails as
	 * `TokenStoreError` although they are good, because the sign-in is lost if
	 * the program ends now. This session keeps them, and its next call stores
	 * and answers them. So call again once. No other process can use the
	 * sign-in meanwhile.
	 *
	 * `busy` also says that another process took the lock over during a refresh,
	 * which it can after a day, or that this one was stopped twice while it
	 * held the lock, for about a day or by a clock that was set that far. Then
	 * nothing of the other's is touched. Try again.
	 */
	readonly accessToken: Effect.Effect<
		Redacted.Redacted<string>,
		SignInRequiredError | OAuthClient.OAuthRequestFailedError | TokenStoreError | E
	>;

	/**
	 * Says that the API refused `token`, as with a 401, and answers another one.
	 *
	 * @remarks
	 * Where the stored token is already another good one, that is the answer and
	 * nothing is sent. Otherwise it refreshes, although the clock says that the
	 * token is good. Call it once for a refused request, and give up when the
	 * new token is refused too.
	 */
	readonly replaceToken: (
		token: Redacted.Redacted<string>,
	) => Effect.Effect<
		Redacted.Redacted<string>,
		SignInRequiredError | OAuthClient.OAuthRequestFailedError | TokenStoreError | E
	>;

	/**
	 * Signs the person out: clears the store, then revokes the sign-in at the
	 * issuer. It succeeds where nobody is signed in, and where the issuer has no
	 * revocation endpoint.
	 *
	 * @remarks
	 * The store is cleared whatever becomes of the revocation, which is sent
	 * once. `OAuthRequestFailedError` then says that the issuer may still accept the
	 * tokens. Call it again to revoke them: this session keeps them for that,
	 * unless another sign-in is stored by then. A store that cannot be read is cleared
	 * too, without a revocation of what it held, and the failure is the read's.
	 *
	 * A store that cannot be cleared is the failure that counts most: the
	 * sign-in is still there. This session then answers no token of that set,
	 * and its next call clears it first. Another process may still use what is
	 * stored until then. Where the revocation failed too, it may also refresh:
	 * its new set is another one, which brings the sign-in back, here as well.
	 * Where the store could not be read either, sign out again.
	 *
	 * Where it cannot get the store's lock, or was stopped twice while it
	 * held it, it fails as `TokenStoreError` with `busy` and has done nothing.
	 *
	 * An access token already given out may stay good until it expires.
	 */
	readonly signOut: Effect.Effect<void, OAuthClient.OAuthRequestFailedError | TokenStoreError>;
}

/**
 * A session over `client` and the `TokenStore` provided here. It reads and
 * sends nothing yet. Make one for the program and share it.
 *
 * @remarks
 * It dies where the store is one of `TokenStore`'s own in a file and is for
 * another issuer, client id or `resource` than the client: the tokens of the
 * one would be stored as the other's. The defect names the fields that
 * differ, and no value of them. Give both one constant, as
 * `TokenStore.Options` shows. `layerMemory` and a store of the caller's own
 * are for whatever client they are given. A copy such as
 * `{ ...store, write }` is still checked. Build a store of your own member by
 * member.
 *
 * It also dies where `OAuthClient.callbackIssuer` answers `none` for the
 * client, since `signIn` would then take a callback from any issuer. Build
 * the client with `OAuthClient.make`, or copy one with a spread.
 *
 * @public
 */
export const make = <E = never>({ client, resendWithin }: Options<E>): Effect.Effect<Session<E>, never, TokenStore> =>
	Effect.gen(function* () {
		const store = yield* TokenStore;
		const issuer = Option.getOrUndefined(callbackIssuerOf(client));
		if (issuer === undefined) {
			return yield* Effect.die(
				new Error(
					"Session.make: the client names no issuer that a callback could be checked against. Build it with OAuthClient.make, or copy such a client with a spread, as in { ...client, refresh }, which keeps its issuer.",
				),
			);
		}
		const differ = differences(store, client);
		if (differ.length > 0) {
			return yield* Effect.die(
				new Error(
					`Session.make: the TokenStore and the client are for different sign-ins. They differ in: ${differ.join(", ")}. Give both the same values, from one constant.`,
				),
			);
		}
		const resendMillis = resendWithin === undefined ? 0 : Duration.toMillis(resendWithin);
		/** What a write or clear left to do that failed or was not done. Set and settled under the lock alone. */
		let owed: Settlement | undefined;
		/** The tokens of a sign-out whose revocation failed, for the next one, unless that finds another sign-in stored. */
		let unrevoked: TokenSet.TokenSet | undefined;

		/** Revokes tokens that nobody gets. Its failure changes nothing for the caller. */
		const discard = (tokens: TokenSet.TokenSet): Effect.Effect<void> =>
			client.revoke({ tokens }).pipe(Effect.timeoutOption(DISCARD_TIMEOUT), Effect.ignoreCause);

		/**
		 * Runs `step` under the lock, with its times. One that may have lost the lock has given it back, and starts over once.
		 */
		const underLock = <A, E1, R>(
			step: (times: Times) => Effect.Effect<A, E1 | Stopped, R>,
		): Effect.Effect<A, Exclude<E1, Stopped> | TokenStoreError, R> => {
			const once = Effect.flatMap(Clock.currentTimeMillis, (asked) =>
				store.withLock(Effect.flatMap(Clock.currentTimeMillis, (taken) => step([asked, taken]))),
			);
			const busy = TokenStoreError.make({
				reason: "busy",
				message: "the program was stopped, or the clock was set, while it used the stored sign-in: try again",
			});
			const orElse = <E2>(next: Effect.Effect<A, E2, R>) => Effect.catchIf(once, isStopped, () => next);
			// None is left. The types cannot tell, since `E1` may be anything.
			return orElse(orElse(Effect.fail(busy))) as Effect.Effect<A, Exclude<E1, Stopped> | TokenStoreError, R>;
		};

		/**
		 * The one way to a write or a clear: reads the store, and runs `step` with what it read. `step` changes the store
		 * before it does anything else that takes time, so the change is made only where the lock is certainly held, and
		 * on a read that is not older than the clock can tell: where the clock was set back since, it reads again.
		 */
		const onRead = <A, E1, R>(
			times: Times,
			step: (read: Exit.Exit<Option.Option<SignInRecord>, TokenStoreError>) => Effect.Effect<A, E1, R>,
		): Effect.Effect<A, E1 | Stopped, R> =>
			Effect.gen(function* () {
				const readAt = yield* Clock.currentTimeMillis;
				const read = yield* Effect.exit(store.read);
				yield* stillHeld(times);
				return yield* (yield* Clock.currentTimeMillis) < readAt ? onRead(times, step) : step(read);
			});

		/**
		 * Does what is owed to one record, and answers whether that was still the one stored. Another one is not this
		 * session's to change. What fails, or is not done, stays owed.
		 */
		const settle = (times: Times) =>
			onRead(times, (read) =>
				Effect.gen(function* () {
					const found = yield* read;
					if (owed === undefined) return false;
					const { owns, record } = owed;
					const own = Option.isSome(found) && owns(found.value);
					if (own) yield* record === undefined ? store.clear : store.write(record);
					owed = undefined;
					if (Option.isNone(found) && record !== undefined) {
						// Somebody signed out. The next sign-out here revokes them again, since this one may fail.
						unrevoked = record.tokens;
						yield* discard(record.tokens);
					}
					return own;
				}),
			);

		/** What was read, and its access token where that can be used. */
		const look = (
			read: Effect.Effect<Option.Option<SignInRecord>, TokenStoreError>,
			refused: Redacted.Redacted<string> | undefined,
		) =>
			Effect.gen(function* () {
				const found = yield* read;
				if (Option.isNone(found)) return yield* signInRequired("none");
				return { record: found.value, good: yield* usable(found.value, refused) };
			});

		/** The answer where the record is no longer this refresh's: what the store has now, and no request. */
		const answerStored = (refused: Redacted.Redacted<string> | undefined) =>
			Effect.gen(function* () {
				const { good } = yield* look(store.read, refused);
				if (good !== undefined) return good;
				return yield* TokenStoreError.make({
					reason: "busy",
					message: "another program changed the stored sign-in meanwhile: try again",
				});
			});

		/** What a failed refresh leaves to do, or `undefined` where the old token may be spent and `pending` stays. */
		const dueAfter = (
			owns: Settlement["owns"],
			previous: SignInRecord,
			granted: boolean,
			error: unknown,
		): Settlement | undefined => {
			// Before the error is looked at, which is `validate`'s own by now: the old token is spent and the new one revoked.
			if (granted) return { owns, record: undefined };
			// Anything else is a defect of the transport, or one of the client's own two errors.
			const failure = error as OAuthClient.OAuthExpiredError | OAuthClient.OAuthRequestFailedError | undefined;
			if (failure?._tag === "OAuthExpiredError") return { owns, record: undefined };
			if (!isRefreshTokenUnspent(failure)) return undefined;
			// With the `pending` that was there: that this request was not sent says nothing of an earlier one.
			return failure?.reason === "not_sent" || previous.pending === undefined ? { owns, record: previous } : undefined;
		};

		/** Sends the refresh token of `previous`, from the write of `pending` to the record's settling. */
		const refresh = (previous: SignInRecord, times: Times, refused: Redacted.Redacted<string> | undefined) =>
			Effect.gen(function* () {
				const { tokens, pending } = previous;
				const id = yield* Effect.sync(() => randomUUID());
				const owns: Settlement["owns"] = (stored) => stored.pending?.id === id;
				const sentAt = pending?.sentAt ?? (yield* Clock.currentTimeMillis);
				yield* store.write({ tokens, pending: { id, sentAt, resent: pending !== undefined } });
				// The write can take long. Where the lock may be lost, this one hides what others stored, and `pending` stays.
				yield* stillHeld(times);
				if (pending !== undefined && !(yield* isWithin(sentAt, resendMillis))) return yield* signInRequired("in_doubt");

				const reached = new Set<Point>();
				const saving: { ended?: Exit.Exit<boolean, TokenStoreError | Stopped> } = {};
				/** Puts the new tokens in the record's place: for the client's `save`, or below where a wrapped client did not call it. */
				const keep = (next: TokenSet.TokenSet) =>
					Effect.suspend(() => {
						owed ??= { owns, record: { tokens: next } };
						return Effect.exit(settle(times));
					});
				const exit = yield* client
					.refresh({
						tokens,
						save: (next) =>
							Effect.map(keep(next), (ended) => {
								saving.ended = ended;
							}),
					})
					.pipe(heeding(reached), Effect.exit);

				if (Exit.isSuccess(exit)) {
					// The set that was sent is no new one: a wrapper fell back to it, and it may be spent. `pending` stays.
					if (saving.ended === undefined && hasTokens(tokens)({ tokens: exit.value })) return exit.value.accessToken;
					const own = yield* saving.ended ?? (yield* keep(exit.value));
					return own ? exit.value.accessToken : yield* answerStored(refused);
				}
				const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause));
				const due = dueAfter(owns, previous, reached.has("granted"), error);
				if (due !== undefined) {
					// A store that fails now changes nothing about the refresh's own failure, and stays owed.
					owed ??= due;
					const own = yield* Effect.catchTag(settle(times), "TokenStoreError", () => Effect.succeed(true));
					if (!own) return yield* answerStored(refused);
				}
				if (
					!reached.has("granted") &&
					(error as OAuthClient.OAuthExpiredError | undefined)?._tag === "OAuthExpiredError"
				) {
					return yield* signInRequired("expired");
				}
				// `save` cannot fail here, so `OAuthSaveFailedError` is not among them.
				return yield* Effect.failCause(exit.cause as Cause.Cause<OAuthClient.OAuthRequestFailedError | E>);
			});

		/** A good token under the lock: the one another caller saved, or a new one. */
		const renew = (times: Times, refused: Redacted.Redacted<string> | undefined) =>
			Effect.gen(function* () {
				if (owed !== undefined) yield* Effect.uninterruptible(settle(times));
				return yield* onRead(times, (read) =>
					Effect.gen(function* () {
						const { record, good } = yield* look(read, refused);
						if (good !== undefined) return good;
						const { pending } = record;
						if (pending !== undefined) {
							const mayResend = !pending.resent && (yield* isWithin(pending.sentAt, resendMillis));
							if (!mayResend) return yield* signInRequired("in_doubt");
						}
						return yield* Effect.uninterruptible(refresh(record, times, refused));
					}),
				);
			});

		const answer = (refused?: Redacted.Redacted<string>) =>
			Effect.gen(function* () {
				if (owed === undefined) {
					const { good } = yield* look(store.read, refused);
					if (good !== undefined) return good;
				}
				return yield* underLock((times) => renew(times, refused));
			});

		const signIn = Effect.fn("effected.oauth.Session.signIn")(function* <R>(
			options: SignInOptions & { readonly open?: SignInWithOpenOptions<R>["open"] | undefined } = {},
		) {
			const { timeout, port } = options;
			const open: (
				url: string,
			) => Effect.Effect<void, Browser.BrowserError, R | ChildProcessSpawner.ChildProcessSpawner> =
				options.open ?? Browser.open;
			yield* store.read;
			yield* preflightOf(store) ?? Effect.void;
			const authorized = Effect.scoped(
				Effect.gen(function* () {
					const { verifier, challenge } = yield* Pkce.make;
					const { redirectUri, state, code } = yield* LoopbackCallback.listen({
						issuer,
						...(timeout === undefined ? {} : { timeout }),
						...(port === undefined ? {} : { port }),
					});
					const url = client.authorizeUrl({ challenge, state, redirectUri });
					// Beside each other: `open` may wait for something, and the callback or the time limit ends it.
					const opened = Effect.andThen(open(url), Effect.never);
					return { code: yield* Effect.raceFirst(code, opened), verifier, redirectUri };
				}),
			);
			return yield* Effect.uninterruptibleMask((restore) =>
				Effect.gen(function* () {
					const tokens = yield* restore(Effect.flatMap(authorized, client.exchange));
					let stored = false;
					// It rests on no read: the later write stays, whatever it replaces.
					const write = (times: Times) =>
						Effect.gen(function* () {
							yield* stillHeld(times);
							yield* store.write({ tokens });
							stored = true;
							owed = undefined;
							unrevoked = undefined;
						});
					// The wait for the lock can be interrupted, and the write cannot.
					yield* restore(underLock((times) => Effect.uninterruptible(write(times)))).pipe(
						Effect.onError(() => (stored ? Effect.void : discard(tokens))),
					);
					return tokens;
				}),
			);
		}, SpanSeal.seal) as Session<E>["signIn"];

		const signOut = underLock((times) =>
			Effect.uninterruptibleMask((restore) =>
				onRead(times, (read) =>
					Effect.gen(function* () {
						const record = Exit.isSuccess(read) ? Option.getOrUndefined(read.value) : undefined;
						// The newest tokens of the sign-in, which may be ones that could not be stored, or not be revoked by the last
						// sign-out. Another sign-in that is stored now has replaced them.
						const replaced = record !== undefined && owed?.owns(record) !== true;
						const newest = replaced ? undefined : (owed?.record?.tokens ?? unrevoked);
						const tokens = newest ?? record?.tokens;
						// Until it is cleared, no token of it is answered. One that cannot be read is known only by what was owed.
						if (record !== undefined) owed = { owns: hasTokens(record.tokens), record: undefined };
						else if (owed !== undefined) owed = { owns: owed.owns, record: undefined };
						const cleared = yield* Effect.exit(store.clear);
						if (Exit.isSuccess(cleared)) owed = undefined;

						unrevoked = tokens;
						const reached = new Set<Point>();
						const revoked =
							tokens === undefined
								? Exit.void
								: yield* Effect.exit(restore(client.revoke({ tokens }).pipe(heeding(reached))));
						if (Exit.isSuccess(revoked)) unrevoked = undefined;
						yield* cleared;
						yield* read;
						if (!reached.has("no_revocation_endpoint")) yield* revoked;
					}),
				),
			),
		);

		return {
			signIn,
			accessToken: answer().pipe(SpanSeal.seal, Effect.withSpan("effected.oauth.Session.accessToken")),
			// The span keeps its name, which dashboards ask for.
			replaceToken: Effect.fn("effected.oauth.Session.refused")(
				(token: Redacted.Redacted<string>) => answer(token),
				SpanSeal.seal,
			),
			signOut: signOut.pipe(SpanSeal.seal, Effect.withSpan("effected.oauth.Session.signOut")),
		};
	});
