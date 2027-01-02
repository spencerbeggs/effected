// One person's sign-in for the session's tests: the authorization server, a client, and a store that fails on request.

import { assert, it } from "@effect/vitest";
import type { Duration, Scope } from "effect";
import { Context, Effect, Exit, Layer, Option, Redacted } from "effect";
import { HttpClient, HttpClientError } from "effect/http";
import { TestClock } from "effect/testing";
import type { SignInRecord, TokenStoreShape } from "../../src/node.js";
import { Session, TokenStore, TokenStoreError } from "../../src/node.js";
import * as OAuthClient from "../../src/OAuthClient.js";
import * as Pkce from "../../src/Pkce.js";
import * as TokenSet from "../../src/TokenSet.js";
import type { TestAuthServerOptions } from "../../src/testing.js";
import { TestAuthServer } from "../../src/testing.js";
import { CLIENT_ID, REDIRECT_URI } from "./client.js";
import { agedLock } from "./lock.js";
import { ask } from "./loopback.js";
import { Crypto, plainOf } from "./store.js";

const DISK_FULL = TokenStoreError.make({ reason: "io", message: "the disk is full" });

/** `inner` with faults that a test turns on, and what was done to it. */
export const faulty = (inner: TokenStoreShape) => {
	const state = {
		/** What fails from now on. */
		fails: { read: false, write: false, clear: false },
		/** Runs before each write, inside whatever region the write is in. */
		beforeWrite: Effect.void as Effect.Effect<void>,
		/** The same before each clear. */
		beforeClear: Effect.void as Effect.Effect<void>,
		/** Runs after each read that a holder of the lock made, before it hears what was read. */
		afterLockedRead: Effect.void as Effect.Effect<void>,
		/** Runs at the start and at the end of each step of the store. */
		around: (_point: string): Effect.Effect<void> => Effect.void,
		/** Runs while a caller waits for the lock, before it is taken. */
		beforeLock: Effect.void as Effect.Effect<void>,
		/** Runs when the lock was taken, before its holder does anything. */
		afterLock: Effect.void as Effect.Effect<void>,
		locks: 0,
	};
	const lock = agedLock();
	const unless = <A>(step: keyof typeof state.fails, effect: Effect.Effect<A, TokenStoreError>) =>
		Effect.suspend(() => (state.fails[step] ? Effect.fail(DISK_FULL) : effect));
	/** `step` with `around` told of its start and its end. */
	const told = <A, E>(name: keyof typeof state.fails, step: Effect.Effect<A, E>) =>
		Effect.suspend(() => state.around(`before ${name}`)).pipe(
			Effect.andThen(step),
			Effect.tap(() => state.around(`after ${name}`)),
		);
	const store: TokenStoreShape = {
		read: told(
			"read",
			Effect.tap(unless("read", inner.read), () =>
				Effect.suspend(() => (lock.isHeld() ? state.afterLockedRead : Effect.void)),
			),
		),
		write: (record) =>
			told(
				"write",
				Effect.suspend(() => Effect.andThen(state.beforeWrite, unless("write", inner.write(record)))),
			),
		clear: told(
			"clear",
			Effect.suspend(() => Effect.andThen(state.beforeClear, unless("clear", inner.clear))),
		),
		withLock: (effect) =>
			Effect.suspend(() => {
				state.locks += 1;
				return Effect.andThen(
					state.beforeLock,
					lock.withLock(
						Effect.andThen(
							Effect.suspend(() => state.afterLock),
							effect,
						),
					),
				);
			}),
		protection: inner.protection,
	};
	return { store, state };
};

export interface WorldOptions<E> extends Omit<TestAuthServerOptions, "endpoints"> {
	readonly validate?: OAuthClient.Options<E, never>["validate"];
	readonly endpoints?: OAuthClient.Options<E, never>["endpoints"];
	/** How long a request may take. */
	readonly timeout?: Duration.Input;
}

export const makeWorld = <E = never>({ validate, endpoints, timeout, ...serverOptions }: WorldOptions<E> = {}) =>
	Effect.gen(function* () {
		const server = TestAuthServer.make(serverOptions);
		const issuer = Context.get(yield* Layer.build(server.layer), HttpClient.HttpClient);
		/** `afterRequest` runs when the issuer has acted on a request, before the client hears of it. `loses` is why the next one does not reach it. */
		const hooks: { afterRequest: Effect.Effect<void>; loses?: unknown } = { afterRequest: Effect.void };
		const http = HttpClient.make((request) =>
			Effect.suspend(() => {
				const { loses: cause } = hooks;
				if (cause === undefined) {
					return issuer.execute(request).pipe(Effect.ensuring(Effect.suspend(() => hooks.afterRequest)));
				}
				delete hooks.loses;
				return Effect.fail(
					new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request, cause }) }),
				);
			}),
		);
		const clientWith = <E2 = never>(over: Pick<WorldOptions<E2>, "validate" | "endpoints"> = {}) =>
			OAuthClient.make({
				issuer: server.issuer,
				clientId: CLIENT_ID,
				scopes: ["read", "offline_access"],
				...(timeout === undefined ? {} : { timeout }),
				...(over.validate === undefined ? {} : { validate: over.validate }),
				...(over.endpoints === undefined ? {} : { endpoints: over.endpoints }),
			}).pipe(Effect.provideService(HttpClient.HttpClient, http), Effect.orDie);
		const client = yield* clientWith<E>({
			...(validate === undefined ? {} : { validate }),
			...(endpoints === undefined ? {} : { endpoints }),
		});

		const { store, state } = faulty(Context.get(yield* Layer.build(TokenStore.layerMemory), TokenStore));
		const makeSession = (resendWithin?: Duration.Input) =>
			Session.make({ client, ...(resendWithin === undefined ? {} : { resendWithin }) }).pipe(
				Effect.provideService(TokenStore, store),
			);

		/** The tokens of one more sign-in, which nothing stores. */
		const grant = Effect.gen(function* () {
			const plain = yield* clientWith();
			const { verifier, challenge } = yield* Pkce.make;
			const { code } = yield* server.authorize(
				plain.authorizeUrl({ challenge, state: "the-state", redirectUri: REDIRECT_URI }),
			);
			return yield* plain.exchange({ code: Redacted.make(code), verifier, redirectUri: REDIRECT_URI });
		}).pipe(Effect.provide(Crypto), Effect.orDie);
		const stored = Effect.map(Effect.orDie(store.read), (found) => Option.getOrUndefined(Option.map(found, plainOf)));
		/** What was sent to the issuer after the exchanges, as the operation and its token. */
		const sent = Effect.map(server.requests, (requests) =>
			requests.flatMap(({ operation, form }) =>
				operation === "exchange" ? [] : [`${operation} ${form.refresh_token ?? form.token}`],
			),
		);
		return { server, hooks, client, clientWith, store, state, makeSession, grant, stored, sent };
	});

export type World = Effect.Success<ReturnType<typeof makeWorld<never>>>;

/** Signs in and stores it, without a session. */
export const signedIn = (world: Pick<World, "grant" | "store">) =>
	Effect.tap(world.grant, (tokens) => Effect.orDie(world.store.write({ tokens })));

/** Lets the access token, good for an hour, end. */
export const anHourLater = TestClock.adjust("1 hour");

/** A test in a world of its own, at whose end the issuer must not have seen a token used twice. */
export const inWorld = <E = never>(
	name: string,
	options: WorldOptions<E>,
	body: (world: Effect.Success<ReturnType<typeof makeWorld<E>>>) => Effect.Effect<void, unknown, Scope.Scope>,
) =>
	it.effect(name, () =>
		Effect.gen(function* () {
			const world = yield* makeWorld<E>(options);
			yield* body(world);
			assert.isFalse(yield* world.server.signInEnded, "the issuer saw a token used twice");
		}),
	);

/** What a step ends with: its token in the clear, or its failure as one line. */
export const outcome = <E, R>(step: Effect.Effect<Redacted.Redacted<string> | TokenSet.TokenSet | void, E, R>) =>
	Effect.map(Effect.exit(step), (exit) => {
		if (Exit.isSuccess(exit)) {
			const { value } = exit;
			if (value === undefined) return "done";
			return Redacted.value(value instanceof TokenSet.TokenSet ? value.accessToken : value);
		}
		const [reason] = exit.cause.reasons;
		if (reason === undefined || reason._tag !== "Fail") return reason?._tag ?? "empty";
		const error = reason.error as
			| string
			| OAuthClient.OAuthExpiredError
			| { readonly _tag: string; readonly reason: string };
		if (typeof error === "string") return error;
		if (error instanceof OAuthClient.OAuthRequestFailedError) {
			return [error.operation, error.reason, error.status, error.code].filter((part) => part !== undefined).join(" ");
		}
		return "reason" in error ? `${error._tag} ${error.reason}` : error._tag;
	});

/** A record whose refresh was begun and not finished. */
export const interruptedRecord = (tokens: TokenSet.TokenSet, sentAt: number, resent = false): SignInRecord => ({
	tokens,
	pending: { id: "refresh-of-a-crashed-program", sentAt, resent },
});

export const access = (n: number) => `test-access-token-${n}`;
export const refreshToken = (n: number) => `test-refresh-token-${n}`;

/** Asserts these fields of a stored record, `pending: undefined` meaning that nothing is. */
export const assertHolds = (
	record: ReturnType<typeof plainOf> | undefined,
	fields: { readonly [K in keyof ReturnType<typeof plainOf>]?: ReturnType<typeof plainOf>[K] | undefined },
) => {
	assert.isDefined(record);
	assert.deepStrictEqual<unknown>({ ...record, ...fields }, record);
};

/** The person in the browser: consents at `url`, and is sent back to the program. */
export const consentAt = (server: TestAuthServer, url: string) =>
	Effect.gen(function* () {
		const callback = new URL(new URL(url).searchParams.get("redirect_uri") ?? "");
		for (const [name, value] of Object.entries(yield* server.authorize(url))) callback.searchParams.set(name, value);
		assert.strictEqual((yield* ask(callback.href)).status, 200);
	});
