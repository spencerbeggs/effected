import { randomUUID } from "node:crypto";
import { Cause, Clock, Duration, Effect, Exit, Option, Redacted, Schema } from "effect";
import type { Digest, SecureRandom } from "effect/crypto";
import type { ChildProcessSpawner } from "effect/process";
import type { BrowserError } from "./Browser.js";
import { Browser } from "./Browser.js";
import type { Point } from "./internal/reached.js";
import { Reached } from "./internal/reached.js";
import type { CallbackError } from "./LoopbackCallback.js";
import { LoopbackCallback } from "./LoopbackCallback.js";
import type { OAuthClient } from "./OAuthClient.js";
import type { OAuthExpired, OAuthRequestFailed } from "./OAuthError.js";
import { Pkce } from "./Pkce.js";
import { TokenSet } from "./TokenSet.js";
import type { SignInRecord } from "./TokenStore.js";
import { TokenStore, TokenStoreError } from "./TokenStore.js";

/** The most that revoking tokens nobody gets may take: the caller is waiting for another error. */
const DISCARD_TIMEOUT = Duration.seconds(5);

/**
 * How long the write before a request may take. A holder that was suspended for longer in the middle of it may have lost
 * the lock, which lasts a day, and with it the right to send the token it had read.
 */
const LONGEST_WRITE = Duration.hours(12);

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
export class SignInRequired extends Schema.TaggedError<SignInRequired>()("SignInRequired", {
	/** Why the person signs in again; the routing key. */
	reason: Schema.Literals(["none", "expired", "in_doubt"]),
	/** What happened, for a person. */
	message: Schema.String,
}) {}

const MESSAGES: Readonly<Record<SignInRequired["reason"], string>> = {
	none: "nobody is signed in: sign in first",
	expired: "the sign-in has ended: sign in again",
	in_doubt: "the sign-in could not be renewed, and it is not known whether it is still good: sign in again",
};

const signInRequired = (reason: SignInRequired["reason"]) => SignInRequired.make({ reason, message: MESSAGES[reason] });

/**
 * What {@link Session.make} takes.
 *
 * @typeParam E - What the client's `validate` fails with.
 *
 * @public
 */
export interface SessionOptions<E> {
	/** The client. It must be for the issuer, client id and `resource` that the `TokenStore` keeps. */
	readonly client: OAuthClient<NoInfer<E>> & {
		// The one place `E` is read from. Each entry point has declarations of its own, so a client from the root is matched
		// by its shape here, and `refresh` would add `OAuthSaveFailed` to `E`, which a session never fails with.
		readonly exchange: OAuthClient<E>["exchange"];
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
 * How {@link Session.signIn} receives the callback.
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
 * {@link SignInOptions}, and the caller's own way to bring the person to the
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

/**
 * What is still to be done to the stored record of the refresh `id`: put `record` in its place, or clear it for
 * `undefined`.
 */
interface Settlement {
	readonly id: string;
	readonly record: SignInRecord | undefined;
}

/** Runs a step of the client, and hears what it reached. */
const heeding =
	(reached: Set<Point>) =>
	<A, E, R>(step: Effect.Effect<A, E, R>) =>
		Effect.provideService(step, Reached, (point) => {
			reached.add(point);
		});

/** Whether the issuer itself refused a refresh and spent nothing. A proxy sends no OAuth error code. */
const isRefusedUnspent = ({ status, error }: OAuthRequestFailed): boolean =>
	status !== undefined && status >= 400 && status < 500 && error !== undefined && error !== "invalid_grant";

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
 * {@link SignInRequired} with the reason `in_doubt`.
 *
 * What a failed refresh leaves:
 *
 * - `not_sent`, or a refusal by the issuer itself (a status from 400 to 499
 *   with an OAuth error code other than `invalid_grant`): the sign-in is as it
 *   was, and a later call tries again. A laptop that is offline keeps its
 *   sign-in.
 * - `invalid_grant`, or tokens that the client's `validate` did not accept: the
 *   sign-in is gone, and the store is cleared.
 * - No answer, an unreadable one, or any other refusal, such as a proxy's 502:
 *   the call fails as `OAuthRequestFailed`, and the next one that needs a
 *   refresh as `in_doubt`. `resendWithin` allows one more attempt.
 *
 * `not_sent` is only as true as the client's `HttpClient`. One with a retry of
 * its own below a step such as `transform` or `timeout`, or a transport that
 * redirects or retries by itself, can send a token twice and end the sign-in,
 * and nothing here can tell. Give the client one without.
 *
 * A refresh that has begun cannot be interrupted, so that no new token is
 * lost. It takes as long as the client's limits and the store allow, about a
 * minute at most with the defaults and a store that answers.
 *
 * Nothing of a good sign-in is kept in memory, because another process may
 * sign out: each call reads the store. Only what a failed write left to do is
 * remembered, and done before anything else by the next call that takes the
 * lock.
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
 *     Effect.catchTag("SignInRequired", ({ message }) =>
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
export class Session<E = never> {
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
	 * The store is read first, so a store that cannot be used fails before the
	 * person has signed in for nothing. No lock is held while the person is in
	 * the browser. Of two sign-ins at once the one stored last stays. The one it
	 * replaces, like an earlier sign-in, is not revoked: call `signOut` first
	 * for that.
	 *
	 * When the tokens cannot be stored, or it is interrupted before they are,
	 * they are revoked within 5 seconds, as far as that goes.
	 */
	readonly signIn: {
		/** With the caller's own way to show the URL. */
		<R = never>(
			options: SignInWithOpenOptions<R>,
		): Effect.Effect<
			TokenSet,
			CallbackError | OAuthRequestFailed | TokenStoreError | E,
			SecureRandom.SecureRandom | Digest.Digest | R
		>;
		/** With the default browser, whose failure fails the sign-in. */
		(
			options?: SignInOptions & { readonly open?: undefined },
		): Effect.Effect<
			TokenSet,
			BrowserError | CallbackError | OAuthRequestFailed | TokenStoreError | E,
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
	 * refused: see `refused`.
	 *
	 * When the tokens were refreshed and could not be stored, it fails as
	 * `TokenStoreError` although they are good, because the sign-in is lost if
	 * the program ends now. This session keeps them, and its next call stores
	 * and answers them. So call again once. No other process can use the
	 * sign-in meanwhile.
	 *
	 * `busy` also says that another process took the lock over during a refresh,
	 * which it can after a day. Then nothing of the other's is touched. Try
	 * again.
	 */
	readonly accessToken: Effect.Effect<
		Redacted.Redacted<string>,
		SignInRequired | OAuthRequestFailed | TokenStoreError | E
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
	readonly refused: (
		token: Redacted.Redacted<string>,
	) => Effect.Effect<Redacted.Redacted<string>, SignInRequired | OAuthRequestFailed | TokenStoreError | E>;

	/**
	 * Signs the person out: clears the store, then revokes the sign-in at the
	 * issuer. It succeeds where nobody is signed in, and where the issuer has no
	 * revocation endpoint.
	 *
	 * @remarks
	 * The store is cleared whatever becomes of the revocation, which is sent
	 * once. `OAuthRequestFailed` then says that the issuer may still accept the
	 * tokens. A store that cannot be read is cleared too, without a revocation,
	 * and the failure is the read's. A store that cannot be cleared is the
	 * failure that counts most: the sign-in is still there.
	 *
	 * Where it cannot get the store's lock, it fails as `TokenStoreError` and has
	 * done nothing.
	 *
	 * An access token already given out may stay good until it expires.
	 */
	readonly signOut: Effect.Effect<void, OAuthRequestFailed | TokenStoreError>;

	private constructor(steps: Pick<Session<E>, "signIn" | "accessToken" | "refused" | "signOut">) {
		this.signIn = steps.signIn;
		this.accessToken = steps.accessToken;
		this.refused = steps.refused;
		this.signOut = steps.signOut;
	}

	/**
	 * A session over `client` and the `TokenStore` provided here. It reads and
	 * sends nothing yet. Make one for the program and share it.
	 */
	static readonly make: <E = never>(options: SessionOptions<E>) => Effect.Effect<Session<E>, never, TokenStore> = <
		E = never,
	>({
		client,
		resendWithin,
	}: SessionOptions<E>) =>
		Effect.gen(function* () {
			const store = yield* TokenStore;
			const resendMillis = resendWithin === undefined ? 0 : Duration.toMillis(resendWithin);
			/** What a write or clear that failed left to do. Set and settled under the lock alone. */
			let owed: Settlement | undefined;

			/**
			 * Does what is due to the record of one refresh, and answers whether the record was still that refresh's. A
			 * holder that lost the lock finds another one, which is not its to change. What fails stays owed.
			 */
			const settle = (due: Settlement): Effect.Effect<boolean, TokenStoreError> =>
				Effect.gen(function* () {
					owed = due;
					const found = yield* store.read;
					const own = Option.isSome(found) && found.value.pending?.id === due.id;
					if (own) yield* due.record === undefined ? store.clear : store.write(due.record);
					owed = undefined;
					return own;
				});

			/** What is stored now, and its access token where that can be used. */
			const look = (refused: Redacted.Redacted<string> | undefined) =>
				Effect.gen(function* () {
					const found = yield* store.read;
					if (Option.isNone(found)) return yield* signInRequired("none");
					return { record: found.value, good: yield* usable(found.value, refused) };
				});

			/** The answer of a holder that lost the lock: what the store has now, and no request. */
			const answerStored = (refused: Redacted.Redacted<string> | undefined) =>
				Effect.gen(function* () {
					const { good } = yield* look(refused);
					if (good !== undefined) return good;
					return yield* TokenStoreError.make({
						reason: "busy",
						message: "another program changed the stored sign-in meanwhile: try again",
					});
				});

			/** What a failed refresh leaves to do, or `undefined` where the old token may be spent and `pending` stays. */
			const dueAfter = (
				id: string,
				previous: SignInRecord,
				granted: boolean,
				error: unknown,
			): Settlement | undefined => {
				// Before the error is looked at, which is `validate`'s own by now: the old token is spent and the new one revoked.
				if (granted) return { id, record: undefined };
				// Anything else is a defect of the transport, or one of the client's own two errors.
				const failure = error as OAuthExpired | OAuthRequestFailed | undefined;
				if (failure?._tag === "OAuthExpired") return { id, record: undefined };
				if (failure?._tag !== "OAuthRequestFailed") return undefined;
				// With the `pending` that was there: that this request was not sent says nothing of an earlier one.
				if (failure.reason === "not_sent") return { id, record: previous };
				return isRefusedUnspent(failure) && previous.pending === undefined ? { id, record: previous } : undefined;
			};

			/** Sends the refresh token of `previous`, from the write of `pending` to the record's settling. */
			const refresh = (
				previous: SignInRecord,
				readAt: number,
				refused: Redacted.Redacted<string> | undefined,
			): Effect.Effect<Redacted.Redacted<string>, SignInRequired | OAuthRequestFailed | TokenStoreError | E> =>
				Effect.gen(function* () {
					const { tokens, pending } = previous;
					const id = yield* Effect.sync(() => randomUUID());
					const sentAt = pending?.sentAt ?? readAt;
					yield* store.write({ tokens, pending: { id, sentAt, resent: pending !== undefined } });
					// The write can take long, and a laptop can sleep in it.
					const longest = pending === undefined ? Duration.toMillis(LONGEST_WRITE) : resendMillis;
					if ((yield* Clock.currentTimeMillis) - sentAt >= longest) return yield* signInRequired("in_doubt");

					const reached = new Set<Point>();
					const saving: { ended?: Exit.Exit<boolean, TokenStoreError> } = {};
					const exit = yield* client
						.refresh({
							tokens,
							save: (next) =>
								Effect.map(Effect.exit(settle({ id, record: { tokens: next } })), (ended) => {
									saving.ended = ended;
								}),
						})
						.pipe(heeding(reached), Effect.exit);

					if (Exit.isSuccess(exit)) {
						const own = saving.ended === undefined || (yield* saving.ended);
						return own ? exit.value.accessToken : yield* answerStored(refused);
					}
					const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause));
					const due = dueAfter(id, previous, reached.has("granted"), error);
					if (due !== undefined) {
						// A store that fails now changes nothing about the refresh's own failure, and stays owed.
						const own = yield* Effect.orElseSucceed(settle(due), () => true);
						if (!own) return yield* answerStored(refused);
					}
					if (!reached.has("granted") && (error as OAuthExpired | undefined)?._tag === "OAuthExpired") {
						return yield* signInRequired("expired");
					}
					// `save` cannot fail here, so `OAuthSaveFailed` is not among them.
					return yield* Effect.failCause(exit.cause as Cause.Cause<OAuthRequestFailed | E>);
				});

			/** A good token under the lock: the one another caller saved, or a new one. */
			const renew = (refused: Redacted.Redacted<string> | undefined) =>
				Effect.gen(function* () {
					if (owed !== undefined) yield* Effect.uninterruptible(settle(owed));
					const readAt = yield* Clock.currentTimeMillis;
					const { record, good } = yield* look(refused);
					if (good !== undefined) return good;
					const { pending } = record;
					if (pending !== undefined) {
						// A clock that was set back does not say how long ago it was.
						const mayResend = !pending.resent && readAt >= pending.sentAt && readAt - pending.sentAt < resendMillis;
						if (!mayResend) return yield* signInRequired("in_doubt");
					}
					return yield* Effect.uninterruptible(refresh(record, readAt, refused));
				});

			const answer = (refused?: Redacted.Redacted<string>) =>
				Effect.gen(function* () {
					if (owed === undefined) {
						const { good } = yield* look(refused);
						if (good !== undefined) return good;
					}
					return yield* store.withLock(renew(refused));
				});

			/** Revokes tokens that could not be stored. Its failure changes nothing for the caller. */
			const discard = (tokens: TokenSet): Effect.Effect<void> =>
				client.revoke({ tokens }).pipe(Effect.timeoutOption(DISCARD_TIMEOUT), Effect.ignoreCause);

			const signIn = Effect.fn("effected.oauth.Session.signIn")(function* <R>(
				options: SignInOptions & { readonly open?: SignInWithOpenOptions<R>["open"] | undefined } = {},
			) {
				const { timeout, port } = options;
				const open: (url: string) => Effect.Effect<void, BrowserError, R | ChildProcessSpawner.ChildProcessSpawner> =
					options.open ?? Browser.open;
				yield* store.read;
				const authorized = Effect.scoped(
					Effect.gen(function* () {
						const { verifier, challenge } = yield* Pkce.make;
						const { redirectUri, state, code } = yield* LoopbackCallback.listen({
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
						const write = Effect.gen(function* () {
							yield* store.write({ tokens });
							stored = true;
							owed = undefined;
						});
						// The wait for the lock can be interrupted, and the write cannot.
						yield* restore(store.withLock(Effect.uninterruptible(write))).pipe(
							Effect.onError(() => (stored ? Effect.void : discard(tokens))),
						);
						return tokens;
					}),
				);
			}) as Session<E>["signIn"];

			const signOut = store.withLock(
				Effect.uninterruptibleMask((restore) =>
					Effect.gen(function* () {
						const read = yield* Effect.exit(store.read);
						const record = Exit.isSuccess(read) ? Option.getOrUndefined(read.value) : undefined;
						// The newest tokens of the sign-in, which may be ones that could not be stored.
						const newest = record !== undefined && owed?.id === record.pending?.id ? owed?.record : undefined;
						const tokens = (newest ?? record)?.tokens;
						if (owed !== undefined) owed = { id: owed.id, record: undefined };
						const cleared = yield* Effect.exit(store.clear);
						if (Exit.isSuccess(cleared)) owed = undefined;

						const reached = new Set<Point>();
						const revoked =
							tokens === undefined
								? Exit.void
								: yield* Effect.exit(restore(client.revoke({ tokens }).pipe(heeding(reached))));
						yield* cleared;
						yield* read;
						if (!reached.has("no_revocation_endpoint")) yield* revoked;
					}),
				),
			);

			return new Session<E>({
				signIn,
				accessToken: answer().pipe(Effect.withSpan("effected.oauth.Session.accessToken")),
				refused: Effect.fn("effected.oauth.Session.refused")((token: Redacted.Redacted<string>) => answer(token)),
				signOut: signOut.pipe(Effect.withSpan("effected.oauth.Session.signOut")),
			});
		});
}
