import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Deferred, Effect, Fiber, Redacted, Schema } from "effect";
import { TestClock } from "effect/testing";
import { Session, TokenStore } from "../src/node.js";
import * as OAuthClient from "../src/OAuthClient.js";
import * as TokenSet from "../src/TokenSet.js";
import type { TestAuthServer } from "../src/testing.js";
import type { World } from "./support/session.js";
import {
	access,
	anHourLater,
	assertHolds,
	inWorld,
	interruptedRecord,
	makeWorld,
	outcome,
	refreshToken,
	signedIn,
} from "./support/session.js";
import { makeMachine } from "./support/store.js";

/** Runs a step past the client's time limit. */
const pastLimit = <A, E, R>(step: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const fiber = yield* Effect.forkChild(step);
		yield* TestClock.adjust("30 seconds");
		return yield* Fiber.join(fiber);
	});

const REFRESH_1 = `refresh ${refreshToken(1)}`;
const REFRESH_2 = `refresh ${refreshToken(2)}`;

describe("the types", () => {
	it("making a session and asking for a token need no browser", () => {
		const made = Session.make({ client: {} as never });
		assertSame<Effect.Services<typeof made>, TokenStore.TokenStore>();
		assertSame<Effect.Error<typeof made>, never>();
		type Token = Session.Session<"wrong account">["accessToken"];
		assertSame<Effect.Services<Token>, never>();
		assertSame<
			Effect.Error<Token>,
			Session.SignInRequiredError | OAuthClient.OAuthRequestFailedError | TokenStore.TokenStoreError | "wrong account"
		>();
		assertSame<
			Effect.Error<Session.Session["signOut"]>,
			OAuthClient.OAuthRequestFailedError | TokenStore.TokenStoreError
		>();
	});
});

/** `OAuthSaveFailedError` as the declarations of another copy of the package have it: the same shape, declared a second time. */
class SaveFailedElsewhere<E = unknown> extends Schema.TaggedError<SaveFailedElsewhere<unknown>>()(
	"OAuthSaveFailedError",
	{
		tokens: TokenSet.TokenSet,
		cause: Schema.Unknown,
		message: Schema.String,
	},
) {
	declare readonly cause: E;
}
interface ClientElsewhere<E> extends Omit<OAuthClient.OAuthClient<E>, "refresh"> {
	readonly refresh: {
		(options: {
			readonly tokens: TokenSet.TokenSet;
			readonly save?: undefined;
		}): Effect.Effect<TokenSet.TokenSet, OAuthClient.OAuthExpiredError | OAuthClient.OAuthRequestFailedError | E>;
		<E2, R2>(options: {
			readonly tokens: TokenSet.TokenSet;
			readonly save: (next: TokenSet.TokenSet) => Effect.Effect<void, E2, R2>;
		}): Effect.Effect<
			TokenSet.TokenSet,
			OAuthClient.OAuthExpiredError | OAuthClient.OAuthRequestFailedError | SaveFailedElsewhere<E2> | E,
			R2
		>;
	};
}

it("takes no other error than validate's from a client whose declarations are another copy's", () => {
	const tokenOf = <E>(options: Session.Options<E>) => Effect.flatMap(Session.make(options), (made) => made.accessToken);
	const own = () => tokenOf({ client: {} as ClientElsewhere<"wrong account"> });
	const none = () => tokenOf({ client: {} as ClientElsewhere<never> });
	type Common = Session.SignInRequiredError | OAuthClient.OAuthRequestFailedError | TokenStore.TokenStoreError;
	assertSame<Effect.Error<ReturnType<typeof own>>, Common | "wrong account">();
	assertSame<Effect.Error<ReturnType<typeof none>>, Common>();
});

it("takes validate's error from exchange alone where a client is wrapped with a refresh of another copy", () => {
	const make = (
		client: OAuthClient.OAuthClient<"wrong account">,
		refresh: ClientElsewhere<"wrong account">["refresh"],
	) => Session.make({ client: { ...client, refresh } });
	assertSame<Effect.Success<ReturnType<typeof make>>, Session.Session<"wrong account">>();
});

describe("the type of a session", () => {
	type Own = OAuthClient.OAuthRequestFailedError;
	type Needs = TokenStore.TokenStore;
	const plain = {} as OAuthClient.OAuthClient;
	const validating = {} as OAuthClient.OAuthClient<"wrong account">;

	/** A wrapper whose `refresh` takes no `save`. */
	const withoutSave = <E>(client: OAuthClient.OAuthClient<E>) => ({
		...client,
		refresh: ({ tokens }: { readonly tokens: TokenSet.TokenSet }) => client.refresh({ tokens }),
	});
	/** A wrapper whose `refresh` passes `save` on. */
	const withSave = <E>(client: OAuthClient.OAuthClient<E>) => {
		const refresh: OAuthClient.OAuthClient<E>["refresh"] = client.refresh;
		return { ...client, refresh };
	};

	it("is the plain Session over a client that validates nothing, wrapped or not", () => {
		const made = Session.make({ client: plain });
		assertSame<Effect.Success<typeof made>, Session.Session>();
		const annotated: Effect.Effect<Session.Session, never, Needs> = Session.make({ client: plain });
		assertSame<Effect.Error<typeof annotated>, never>();
		const bare = Session.make({ client: withoutSave(plain) });
		assertSame<Effect.Success<typeof bare>, Session.Session>();
		const saving = Session.make({ client: withSave(plain) });
		assertSame<Effect.Success<typeof saving>, Session.Session>();
		const elsewhere = Session.make({ client: { ...plain, refresh: ({} as ClientElsewhere<never>).refresh } });
		assertSame<Effect.Success<typeof elsewhere>, Session.Session>();
	});

	it("names what validate fails with, wrapped, piped or over a type parameter", () => {
		const made = Session.make({ client: validating });
		assertSame<Effect.Success<typeof made>, Session.Session<"wrong account">>();
		assertSame<Effect.Services<typeof made>, Needs>();
		const bare = Session.make({ client: withoutSave(validating) });
		assertSame<Effect.Success<typeof bare>, Session.Session<"wrong account">>();
		const saving = Session.make({ client: withSave(validating) });
		assertSame<Effect.Success<typeof saving>, Session.Session<"wrong account">>();
		const piped = Effect.flatMap(Effect.succeed({ client: validating }), Session.make);
		assertSame<Effect.Success<typeof piped>, Session.Session<"wrong account">>();
		const generic = <E>(client: OAuthClient.OAuthClient<E>) => {
			const over = Session.make({ client });
			assertSame<Effect.Success<typeof over>, Session.Session<E>>();
			return over;
		};
		assertSame<Effect.Success<ReturnType<typeof generic<"wrong account">>>, Session.Session<"wrong account">>();
		// @ts-expect-error the error of `validate` cannot be dropped
		const dropped: Effect.Effect<Session.Session, never, Needs> = made;
		assert.strictEqual<unknown>(dropped, made);
	});

	it("leaves out the client's own class where validate fails with it too", () => {
		const own = Session.make({ client: {} as OAuthClient.OAuthClient<Own> });
		assertSame<Effect.Success<typeof own>, Session.Session>();
		const both = Session.make({ client: {} as OAuthClient.OAuthClient<Own | "wrong account"> });
		assertSame<Effect.Success<typeof both>, Session.Session<"wrong account">>();
		assertSame<
			Effect.Error<Effect.Success<typeof both>["accessToken"]>,
			Session.SignInRequiredError | Own | TokenStore.TokenStoreError | "wrong account"
		>();
	});
});

inWorld("a session is a plain object, and a copy of it is as good", {}, (world) =>
	Effect.gen(function* () {
		yield* signedIn(world);
		const session = yield* world.makeSession();
		assert.strictEqual(Object.getPrototypeOf(session), Object.prototype);
		assert.hasAllKeys(session, ["signIn", "accessToken", "replaceToken", "signOut"]);
		assert.strictEqual(yield* outcome({ ...session }.accessToken), access(1));
	}),
);

describe("accessToken", () => {
	inWorld("with nothing stored says that nobody is signed in, without the lock", {}, ({ makeSession, sent, state }) =>
		Effect.gen(function* () {
			const session = yield* makeSession();
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			assert.strictEqual(yield* outcome(session.replaceToken(Redacted.make("any"))), "SignInRequiredError none");
			assert.strictEqual(state.locks, 0);
			assert.deepStrictEqual(yield* sent, []);
		}),
	);

	inWorld("answers a good token with no request and no lock", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			for (const _ of [1, 2]) assert.strictEqual(yield* outcome(session.accessToken), access(1));
			assert.strictEqual(world.state.locks, 0);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("refreshes an ended token once, and stores the new one with nothing pending", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			for (const _ of [1, 2]) assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			assertHolds(yield* world.stored, { refreshToken: refreshToken(2), pending: undefined });
		}),
	);

	inWorld("writes that a refresh is pending before it is sent", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const seen: Array<unknown> = [];
			world.hooks.afterRequest = Effect.map(world.stored, (stored) => void seen.push(stored));
			yield* (yield* world.makeSession()).accessToken;
			const [record] = seen as ReadonlyArray<Effect.Success<World["stored"]>>;
			assert.strictEqual(record?.refreshToken, refreshToken(1));
			assert.deepInclude(record?.pending, { sentAt: 3_600_000, resent: false });
			assert.match(record?.pending?.id ?? "", /^[0-9a-f-]{36}$/);
		}),
	);

	inWorld("offline keeps the sign-in, which works again once online", {}, (world) =>
		Effect.gen(function* () {
			const tokens = yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			for (const _ of [1, 2]) {
				yield* world.server.next("offline");
				assert.strictEqual(yield* outcome(session.accessToken), "refresh not_sent");
				assertHolds(yield* world.stored, { expiresAt: tokens.expiresAt, pending: undefined });
			}
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("a connection that timed out before it opened keeps the sign-in, and the next call refreshes", {}, (world) =>
		Effect.gen(function* () {
			const { expiresAt } = yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			const connect = (code: string) => Object.assign(new Error(`connect ${code}`), { code, syscall: "connect" });
			world.hooks.loses = new TypeError("fetch failed", {
				cause: Object.assign(new AggregateError([connect("ETIMEDOUT"), connect("ENETUNREACH")]), { code: "ETIMEDOUT" }),
			});
			assert.strictEqual(yield* outcome(session.accessToken), "refresh not_sent");
			assertHolds(yield* world.stored, { expiresAt, pending: undefined });
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	const unspent: ReadonlyArray<readonly [TestAuthServer.TestAuthBehaviour, string]> = [
		[{ status: 400, body: '{"error":"invalid_request"}' }, "refresh refused 400 invalid_request"],
		["refuse", "refresh refused 401 invalid_client"],
		// RFC 8707 has this for a resource that the issuer does not know or allow.
		[{ status: 400, body: '{"error":"invalid_target"}' }, "refresh refused 400 invalid_target"],
		[{ status: 429, body: '{"error":"slow_down"}' }, "refresh refused 429 slow_down"],
	];
	for (const [behaviour, says] of unspent) {
		inWorld(`keeps the sign-in after "${says}", which the issuer itself said`, {}, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession();
				yield* world.server.next(behaviour);
				assert.strictEqual(yield* outcome(session.accessToken), says);
				assert.isUndefined((yield* world.stored)?.pending);
				assert.strictEqual(yield* outcome(session.accessToken), access(2));
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1, REFRESH_1]);
			}),
		);
	}

	const doubtful: ReadonlyArray<readonly [TestAuthServer.TestAuthBehaviour, string]> = [
		["drop_answer", "refresh no_answer"],
		["hang", "refresh no_answer"],
		["html", "refresh unreadable_answer 200"],
		[{ status: 502, body: "bad gateway" }, "refresh refused 502"],
		[{ status: 500, body: '{"error":"server_error"}' }, "refresh refused 500 server_error"],
		[{ status: 302, body: '{"error":"moved"}' }, "refresh refused 302 moved"],
		[{ status: 403, body: "<html>blocked</html>" }, "refresh refused 403"],
		[{ status: 500, body: '{"error":"invalid_grant"}' }, "refresh refused 500 invalid_grant"],
	];
	for (const [behaviour, says] of doubtful) {
		const what = typeof behaviour === "string" ? behaviour : says;
		inWorld(`after ${what} is in doubt, and sends nothing more`, {}, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession();
				yield* world.server.next(behaviour);
				assert.strictEqual(yield* pastLimit(outcome(session.accessToken)), says);
				for (const again of [session, session, yield* world.makeSession()]) {
					assert.strictEqual(yield* outcome(again.accessToken), "SignInRequiredError in_doubt");
				}
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
				assert.isDefined((yield* world.stored)?.pending);
			}),
		);
	}

	for (const status of [400, 401, 403]) {
		inWorld(`clears a sign-in the issuer has ended with ${status}, and says so once`, {}, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession();
				yield* world.server.next({ status, body: '{"error":"invalid_grant"}' });
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError expired");
				assert.isUndefined(yield* world.stored);
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			}),
		);
	}

	inWorld("clears a set that has ended and has no refresh token", {}, (world) =>
		Effect.gen(function* () {
			yield* world.store.write({
				tokens: TokenSet.TokenSet.make({ accessToken: Redacted.make("only"), expiresAt: 0 }),
			});
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError expired");
			assert.isUndefined(yield* world.stored);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("keeps nothing in memory: a sign-out elsewhere counts at once", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			yield* session.accessToken;
			yield* world.store.clear;
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
		}),
	);

	inWorld("sends nothing where it cannot write that the refresh is pending", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.state.fails.write = true;
			assert.strictEqual(yield* outcome(session.accessToken), "TokenStoreError io");
			assert.deepStrictEqual(yield* world.sent, []);
			world.state.fails.write = false;
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
		}),
	);

	inWorld("fails with the store's error where it cannot be read", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			world.state.fails.read = true;
			assert.strictEqual(yield* outcome((yield* world.makeSession()).accessToken), "TokenStoreError io");
		}),
	);
});

describe("a record left by a program that crashed", () => {
	for (const resent of [false, true]) {
		inWorld(`is in doubt${resent ? ", all the more after a second request" : ""}`, {}, (world) =>
			Effect.gen(function* () {
				yield* anHourLater;
				yield* world.store.write(interruptedRecord(yield* world.grant, 3_600_000, resent));
				yield* anHourLater;
				const session = yield* world.makeSession();
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
				assert.deepStrictEqual(yield* world.sent, []);
			}),
		);
	}

	inWorld("still answers an access token that is good by the clock", {}, (world) =>
		Effect.gen(function* () {
			const tokens = yield* world.grant;
			yield* world.store.write(interruptedRecord(tokens, 0));
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.accessToken), access(1));
			assert.strictEqual(yield* outcome(session.replaceToken(tokens.accessToken)), "SignInRequiredError in_doubt");
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);
});

describe("resendWithin", () => {
	const GRACE = { grace: "1 minute" } as const;

	/** A session whose first refresh got no answer. */
	const lostOnce = (world: World) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession("30 seconds");
			yield* world.server.next("drop_answer");
			assert.strictEqual(yield* outcome(session.accessToken), "refresh no_answer");
			return session;
		});

	inWorld("sends the token a second time, and recovers", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* TestClock.adjust("29 seconds");
			// The first use was answered with tokens 2, which were lost.
			assert.strictEqual(yield* outcome(session.accessToken), access(3));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, REFRESH_1]);
			assert.isUndefined((yield* world.stored)?.pending);
		}),
	);

	inWorld("never sends it a third time", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* world.server.next("drop_answer");
			assert.strictEqual(yield* outcome(session.accessToken), "refresh no_answer");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, REFRESH_1]);
		}),
	);

	inWorld("sends nothing once it has passed", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* TestClock.adjust("30 seconds");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			assert.isFalse((yield* world.stored)?.pending?.resent, "it wrote down a second request that it did not send");
		}),
	);

	inWorld("sends nothing where the clock was set back, which hides how long ago it was", GRACE, (world) =>
		Effect.gen(function* () {
			yield* anHourLater;
			const { accessToken, refreshToken: spent } = yield* world.grant;
			assert.isDefined(spent);
			const tokens = TokenSet.TokenSet.make({ accessToken, refreshToken: spent, expiresAt: 0 });
			yield* world.store.write(interruptedRecord(tokens, 3_600_001));
			const session = yield* world.makeSession("30 seconds");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("sends nothing where writing it down took until after the time", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* TestClock.adjust("20 seconds");
			// Counted from the first request, and not from this look.
			world.state.beforeWrite = TestClock.adjust("10 seconds");
			for (const _ of [1, 2]) assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("offline, the second request may still be sent, but only within the time", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* world.server.next("offline");
			assert.strictEqual(yield* outcome(session.accessToken), "refresh not_sent");
			assert.deepInclude((yield* world.stored)?.pending, { sentAt: 3_600_000, resent: false });
			assert.strictEqual(yield* outcome(session.accessToken), access(3));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, REFRESH_1]);
		}),
	);

	inWorld("a second request that was not sent says nothing of the first", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* world.server.next("offline");
			yield* outcome(session.accessToken);
			yield* TestClock.adjust("1 hour");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("nor does one that the issuer refused", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* world.server.next("refuse");
			assert.strictEqual(yield* outcome(session.accessToken), "refresh refused 401 invalid_client");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, REFRESH_1]);
		}),
	);
});

describe("a holder that was suspended", () => {
	/** Runs `step` in the next write alone. */
	const inNextWrite = (world: World, step: Effect.Effect<unknown, unknown>) => {
		world.state.beforeWrite = Effect.suspend(() => {
			world.state.beforeWrite = Effect.void;
			return Effect.asVoid(Effect.orDie(step));
		});
	};

	for (const [what, move] of [
		["25 hours", TestClock.adjust("25 hours")],
		["until the clock was set back by more than a day", TestClock.setTime(3_600_000)],
	] as const) {
		// The lock may be another program's by then, and the write has hidden what that one stored.
		inWorld(`for ${what} in the write sends no token that another program has spent`, {}, (world) =>
			Effect.gen(function* () {
				const tokens = yield* signedIn(world);
				yield* TestClock.adjust("40 hours");
				const session = yield* world.makeSession();
				const theirs = Effect.flatMap(world.client.refresh({ tokens }), (next) => world.store.write({ tokens: next }));
				inNextWrite(world, Effect.andThen(move, theirs));
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			}),
		);
	}

	inWorld("while the clock was set back goes on", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			inNextWrite(world, TestClock.setTime(3_599_999));
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.strictEqual(world.state.locks, 1);
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("for less goes on", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			inNextWrite(world, TestClock.adjust("22 hours"));
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
		}),
	);

	/** What each end of a refresh does to a record that another program has replaced meanwhile. */
	const ends: ReadonlyArray<readonly [string, TestAuthServer.TestAuthBehaviour | undefined]> = [
		["new tokens", undefined],
		["invalid_grant", { status: 400, body: '{"error":"invalid_grant"}' }],
		["a refusal", "refuse"],
		["no connection", "offline"],
	];
	for (const [what, behaviour] of ends) {
		inWorld(`and gets ${what} leaves another program's sign-in alone, and answers it`, {}, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const other = yield* world.grant;
				const session = yield* world.makeSession();
				world.hooks.afterRequest = Effect.orDie(world.store.write({ tokens: other }));
				if (behaviour !== undefined) yield* world.server.next(behaviour);
				assert.strictEqual(yield* outcome(session.accessToken), Redacted.value(other.accessToken));
				assertHolds(yield* world.stored, { refreshToken: refreshToken(2) });
				assert.deepStrictEqual(
					(yield* world.sent).filter((request) => request.startsWith("revoke")),
					[],
				);
			}),
		);

		inWorld(`and gets ${what} says busy where another refresh is pending, and leaves it`, {}, (world) =>
			Effect.gen(function* () {
				const tokens = yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession();
				const theirs = interruptedRecord(tokens, 1);
				world.hooks.afterRequest = Effect.orDie(world.store.write(theirs));
				if (behaviour !== undefined) yield* world.server.next(behaviour);
				assert.strictEqual(yield* outcome(session.accessToken), "TokenStoreError busy");
				assert.deepStrictEqual((yield* world.stored)?.pending, theirs.pending);
			}),
		);

		inWorld(`and gets ${what} says that nobody is signed in where another signed out`, {}, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession();
				world.hooks.afterRequest = Effect.orDie(world.store.clear);
				if (behaviour !== undefined) yield* world.server.next(behaviour);
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
				assert.isUndefined(yield* world.stored);
			}),
		);
	}
});

describe("a holder that was stopped between its read and what it writes", () => {
	/** Stops the holder `times` times for `hours`, each time after a read under the lock; others do `meanwhile` at the end. */
	const stopped = (world: World, hours: number, meanwhile: Effect.Effect<unknown, unknown>, times = 1) => {
		let left = times;
		world.state.afterLockedRead = Effect.suspend(() => {
			if (left === 0) return Effect.void;
			left -= 1;
			return Effect.andThen(TestClock.adjust(`${hours} hours`), Effect.asVoid(Effect.orDie(meanwhile)));
		});
	};
	/** Another process refreshes `tokens` and stores what it got. */
	const refreshes = (world: World, tokens: TokenSet.TokenSet) =>
		Effect.flatMap(world.client.refresh({ tokens }), (next) => world.store.write({ tokens: next }));

	inWorld("answers what another process refreshed meanwhile", {}, (world) =>
		Effect.gen(function* () {
			const tokens = yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			stopped(world, 25, refreshes(world, tokens));
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assertHolds(yield* world.stored, { refreshToken: refreshToken(2), pending: undefined });
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			assert.strictEqual(world.state.locks, 2);
		}),
	);

	inWorld("does not bring back what another process signed out of", {}, (world) =>
		Effect.gen(function* () {
			const { accessToken, refreshToken: first } = yield* world.grant;
			assert.isDefined(first);
			// Without `expiresAt` it would be answered again for ever.
			yield* world.store.write({ tokens: TokenSet.TokenSet.make({ accessToken, refreshToken: first }) });
			const session = yield* world.makeSession();
			stopped(world, 25, world.store.clear);
			assert.strictEqual(yield* outcome(session.replaceToken(accessToken)), "SignInRequiredError none");
			assert.isUndefined(yield* world.stored);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("refreshes after all where nobody did anything", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			stopped(world, 23, Effect.void);
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("reads again where the clock was set back, and keeps the lock", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			stopped(world, 0, TestClock.setTime(3_599_999));
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.strictEqual(world.state.locks, 1);
		}),
	);

	inWorld("reads again where the clock was set back over a sleep that lost the lock", {}, (world) =>
		Effect.gen(function* () {
			const tokens = yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			// By the clock no time has passed, and what was read is a day old.
			stopped(world, 25, Effect.andThen(refreshes(world, tokens), TestClock.setTime(3_599_999)));
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			assertHolds(yield* world.stored, { refreshToken: refreshToken(2), pending: undefined });
		}),
	);

	inWorld("sends no spent token where a clock set back in the wait for the lock hides that it was lost", {}, (world) =>
		Effect.gen(function* () {
			const tokens = yield* signedIn(world);
			yield* TestClock.adjust("4 hours");
			const session = yield* world.makeSession();
			world.state.beforeLock = Effect.suspend(() => {
				world.state.beforeLock = Effect.void;
				return TestClock.setTime(2 * 3_600_000);
			});
			// By the clock 22.5 hours after it asked for the lock, and 24.5 after it got it.
			stopped(world, 24.5, refreshes(world, tokens));
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			assertHolds(yield* world.stored, { refreshToken: refreshToken(2), pending: undefined });
			assert.strictEqual(world.state.locks, 2);
		}),
	);

	inWorld("goes on after less", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			stopped(world, 22, Effect.void);
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.strictEqual(world.state.locks, 1);
		}),
	);

	inWorld("says busy the second time, and has written and sent nothing", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			stopped(world, 25, Effect.void, 2);
			assert.strictEqual(yield* outcome(session.accessToken), "TokenStoreError busy");
			assert.strictEqual(world.state.locks, 2);
			assertHolds(yield* world.stored, { refreshToken: refreshToken(1), pending: undefined });
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("sends no second request of a long resendWithin once the lock may be lost", { grace: "10 days" }, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession("4 days");
			yield* world.server.next("drop_answer");
			yield* outcome(session.accessToken);
			world.state.beforeWrite = TestClock.adjust("23 hours");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("stores no new tokens over another sign-in", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			const other = TokenSet.TokenSet.make({ accessToken: Redacted.make("another") });
			world.hooks.afterRequest = Effect.sync(() => stopped(world, 25, world.store.write({ tokens: other })));
			assert.strictEqual(yield* outcome(session.accessToken), "another");
			assertHolds(yield* world.stored, { accessToken: "another", pending: undefined });
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("stores its new tokens after all where nobody did anything, and answers no ended one", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.hooks.afterRequest = Effect.sync(() => {
				world.hooks.afterRequest = Effect.void;
				stopped(world, 25, Effect.void);
			});
			assert.strictEqual(yield* outcome(session.accessToken), access(3));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, REFRESH_2]);
		}),
	);

	inWorld("clears no other sign-in after a refresh that failed", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			const other = TokenSet.TokenSet.make({ accessToken: Redacted.make("another") });
			world.hooks.afterRequest = Effect.sync(() => stopped(world, 25, world.store.write({ tokens: other })));
			yield* world.server.next({ status: 400, body: '{"error":"invalid_grant"}' });
			assert.strictEqual(yield* outcome(session.accessToken), "another");
		}),
	);

	inWorld("signs out of what is stored by then", {}, (world) =>
		Effect.gen(function* () {
			const tokens = yield* signedIn(world);
			const session = yield* world.makeSession();
			stopped(world, 25, refreshes(world, tokens));
			assert.strictEqual(yield* outcome(session.signOut), "done");
			assert.isUndefined(yield* world.stored);
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
		}),
	);

	inWorld("says busy the second time it signs out, and has done nothing", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			stopped(world, 25, Effect.void, 2);
			assert.strictEqual(yield* outcome(session.signOut), "TokenStoreError busy");
			assert.isDefined(yield* world.stored);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);
});

/** Begins `step` beside the caller, and lets it go on for a while: to its end, or until it waits for the clock. */
const beside = (step: Effect.Effect<unknown, unknown>) =>
	Effect.gen(function* () {
		const fiber = yield* Effect.forkDetach(step);
		for (let turns = 0; turns < 20 && fiber.pollUnsafe() === undefined; turns++) {
			yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));
		}
		return fiber;
	});

describe("a refresh that slept for over a day, and somebody who waited for its lock", () => {
	const sleeps = ["in the read before it stores the new tokens", "in its request"] as const;
	const waiters = [
		["another program signs out", "SignInRequiredError none"],
		["this one signs out", "SignInRequiredError none"],
		["this one asks for a token", access(3)],
	] as const;
	for (const sleep of sleeps) {
		for (const [who, next] of waiters) {
			// The other one gets the lock right after the next read, between the check of what is stored and the write.
			inWorld(`${sleep}: ${who}, and that holds`, { timeout: "2 days" }, (world) =>
				Effect.gen(function* () {
					yield* signedIn(world);
					yield* anHourLater;
					const session = yield* world.makeSession();
					const other = yield* world.makeSession();
					const step: Effect.Effect<unknown, unknown> =
						who === "another program signs out"
							? other.signOut
							: who === "this one signs out"
								? session.signOut
								: session.accessToken;
					let waiter: Fiber.Fiber<unknown, unknown> | undefined;
					const letIn = Effect.gen(function* () {
						world.state.afterLockedRead = Effect.void;
						// Not revoked, a sign-in that comes back would work.
						if (who !== "this one asks for a token") yield* world.server.next("offline");
						waiter = yield* beside(step);
					});
					world.hooks.afterRequest = Effect.suspend(() => {
						world.hooks.afterRequest = Effect.void;
						if (sleep === "in its request") {
							world.state.afterLockedRead = letIn;
							return TestClock.adjust("25 hours");
						}
						world.state.afterLockedRead = Effect.suspend(() => {
							world.state.afterLockedRead = letIn;
							return TestClock.adjust("25 hours");
						});
						return Effect.void;
					});
					yield* outcome(session.accessToken);
					assert.isDefined(waiter);
					while (waiter.pollUnsafe() === undefined) yield* TestClock.adjust("1 second");
					assert.strictEqual(yield* outcome((yield* world.makeSession()).accessToken), next);
				}),
			);
		}
	}
});

inWorld(
	"a refresh that slept for over a day does not undo a sign-out of the session that failed",
	{ timeout: "2 days" },
	(world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.hooks.afterRequest = Effect.gen(function* () {
				world.hooks.afterRequest = Effect.void;
				yield* TestClock.adjust("25 hours");
				world.state.fails.clear = true;
				yield* world.server.next("offline");
				yield* beside(session.signOut);
				world.state.fails.clear = false;
			});
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			assert.strictEqual(yield* outcome((yield* world.makeSession()).accessToken), "SignInRequiredError none");
		}),
);

describe("a clock that steps in the middle of a call, after which the program ends", () => {
	// "Ends" is after the call: what is owed in memory is gone. A program that ends within a refresh leaves `pending`,
	// wherever the clock is, which "a record left by a program that crashed" has.
	const steps: ReadonlyArray<readonly [string, number]> = [
		["back by 1 ms", -1],
		["back by 2 s", -2_000],
		["on by 13 hours", 13 * 3_600_000],
		["on by 25 hours", 25 * 3_600_000],
	];
	const TOKEN = /^test-access-token-\d$/;
	const NONE = /^SignInRequiredError none$/;
	/** The call, and the points of the store it passes where the clock stands still. */
	const calls = [
		{
			name: "a refresh",
			run: (session: Session.Session) => session.accessToken,
			points: ["read", "read", "write", "read", "write"],
			next: TOKEN,
		},
		{
			name: "an offline refresh",
			offline: true,
			run: (session: Session.Session) => session.accessToken,
			points: ["read", "read", "write", "read", "write"],
			next: TOKEN,
		},
		{ name: "a sign-out", run: (session: Session.Session) => session.signOut, points: ["read", "clear"], next: NONE },
	];
	/** What a second program does, which waits for the lock from `lag` points after the step on, or takes it over. */
	const seconds = [
		{ name: "nobody", run: undefined, next: undefined },
		{
			name: "a sign-out",
			run: (session: Session.Session): Effect.Effect<unknown, unknown> => session.signOut,
			next: NONE,
		},
		{
			name: "a caller",
			run: (session: Session.Session): Effect.Effect<unknown, unknown> => session.accessToken,
			next: undefined,
		},
	];
	/** One cell: the clock moves by `by` at the point number `at`. Answers the points passed, and what is wrong. */
	const cell = (call: (typeof calls)[number], second: (typeof seconds)[number], at: number, by: number, lag = 0) =>
		Effect.gen(function* () {
			const world = yield* makeWorld();
			yield* signedIn(world);
			yield* anHourLater;
			const passed: Array<string> = [];
			const others: Array<Fiber.Fiber<unknown, unknown>> = [];
			const other = yield* world.makeSession();
			world.state.around = (point) =>
				Effect.suspend(() => {
					passed.push(point);
					const now = passed.length - 1;
					const move = now !== at ? Effect.void : by < 0 ? TestClock.setTime(3_600_000 + by) : TestClock.adjust(by);
					if (now !== at + lag || second.run === undefined) return move;
					world.state.around = () => Effect.void;
					const begin = Effect.map(beside(second.run(other)), (fiber) => void others.push(fiber));
					// Not revoked, a sign-in that comes back would work.
					const offline = second.next === NONE ? world.server.next("offline") : Effect.void;
					return move.pipe(Effect.andThen(offline), Effect.andThen(begin));
				});
			if (call.offline) yield* world.server.next("offline");
			yield* outcome<unknown, never>(call.run(yield* world.makeSession()));
			world.state.around = () => Effect.void;
			for (const fiber of others) while (fiber.pollUnsafe() === undefined) yield* TestClock.adjust("1 second");
			const last = yield* world.makeSession();
			let next = yield* outcome(last.accessToken);
			// An answer that was meant for an earlier request.
			while (next === "refresh not_sent") next = yield* outcome(last.accessToken);
			const wrong: Array<string> = [];
			// The one exception: a sleep past the lock's day within the store's own write or clear, after the last look at the
			// clock. What it writes late may hide what others did, and nothing here can stop it. No token is sent twice.
			const late = by >= 24 * 3_600_000 && /write|clear/.test(passed[at] ?? "");
			if (!late && !((others.length > 0 ? second.next : undefined) ?? call.next).test(next))
				wrong.push(`the next program got "${next}"`);
			const sent = (yield* world.sent).filter((request) => request.startsWith("refresh"));
			if (new Set(sent).size !== sent.length) wrong.push(`sent twice: ${sent.join(", ")}`);
			if (yield* world.server.signInEnded) wrong.push("the issuer ended the sign-in");
			return { passed, wrong };
		}).pipe(Effect.scoped, Effect.provide(TestClock.layer()));

	for (const call of calls) {
		it.live(
			`${call.name} sends no token twice, and leaves the next program what it should`,
			() =>
				Effect.gen(function* () {
					const { passed } = yield* cell(call, { name: "nobody", run: undefined, next: undefined }, -1, 0);
					assert.deepStrictEqual(
						passed,
						call.points.flatMap((name) => [`before ${name}`, `after ${name}`]),
					);
					const wrong: Array<string> = [];
					for (const second of seconds) {
						for (const [what, by] of steps) {
							for (const [at, point] of passed.entries()) {
								for (const lag of second.run === undefined ? [0] : [0, 1, 2, 3]) {
									const found = yield* cell(call, second, at, by, lag);
									for (const each of found.wrong)
										wrong.push(`${what}, ${point} (${at}), ${second.name} +${lag}: ${each}`);
								}
							}
						}
					}
					assert.strictEqual(wrong.join("\n"), "");
				}),
			// Hundreds of small runs in one test: under a second alone, longer than the default limit on a busy machine.
			60_000,
		);
	}
});

describe("interrupted", () => {
	/** Interrupts `step` while it is in the step of the store that `hold` puts the wait into, and lets it go on. */
	const interruptedIn = <A, E>(hold: (wait: Effect.Effect<void>) => void, step: Effect.Effect<A, E>) =>
		Effect.gen(function* () {
			const arrived = yield* Deferred.make<void>();
			const go = yield* Deferred.make<void>();
			hold(Effect.andThen(Deferred.succeed(arrived, undefined), Deferred.await(go)));
			const fiber = yield* Effect.forkChild(step);
			yield* Deferred.await(arrived);
			const interrupting = yield* Effect.forkChild(Fiber.interrupt(fiber));
			yield* Effect.yieldNow;
			yield* Deferred.succeed(go, undefined);
			yield* Fiber.join(interrupting);
			hold(Effect.void);
		});

	inWorld("while its request is under way, a refresh is still stored", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			yield* interruptedIn((wait) => {
				world.hooks.afterRequest = wait;
			}, session.accessToken);
			assertHolds(yield* world.stored, { accessToken: access(2), pending: undefined });
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("while it writes that it is pending, a refresh goes on to its end", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			yield* interruptedIn((wait) => {
				world.state.beforeWrite = wait;
			}, session.accessToken);
			assertHolds(yield* world.stored, { accessToken: access(2), pending: undefined });
		}),
	);

	inWorld("while it stores new tokens after the clock was set back, it still stores them", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			let reads = 0;
			world.state.afterLockedRead = Effect.suspend(() => {
				reads += 1;
				return reads === 2 ? TestClock.setTime(3_599_999) : Effect.void;
			});
			yield* interruptedIn((wait) => {
				world.hooks.afterRequest = wait;
			}, session.accessToken);
			assertHolds(yield* world.stored, { accessToken: access(2), pending: undefined });
			assert.strictEqual(yield* outcome((yield* world.makeSession()).accessToken), access(2));
		}),
	);

	inWorld("while it stores what an earlier call could not, that write goes on to its end", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.hooks.afterRequest = Effect.sync(() => {
				world.state.fails.write = true;
			});
			yield* outcome(session.accessToken);
			world.state.fails.write = false;
			yield* interruptedIn((wait) => {
				world.state.beforeWrite = wait;
			}, session.accessToken);
			assertHolds(yield* world.stored, { accessToken: access(2), pending: undefined });
		}),
	);

	inWorld("while it clears the store, a sign-out goes on until that is done", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			yield* interruptedIn((wait) => {
				world.state.beforeClear = wait;
			}, session.signOut);
			assert.isUndefined(yield* world.stored);
		}),
	);

	inWorld("while it waits for the lock, it stops at once and sends nothing", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			const held = yield* Effect.forkChild(world.store.withLock(Effect.never));
			yield* Effect.yieldNow;
			const fiber = yield* Effect.forkChild(session.accessToken);
			yield* TestClock.adjust("1 second");
			assert.strictEqual(world.state.locks, 2);
			yield* Fiber.interrupt(fiber);
			yield* Fiber.interrupt(held);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);
});

describe("two callers", () => {
	inWorld("of one session send one request, and both get the new token", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const { accessToken } = yield* world.makeSession();
			const fiber = yield* Effect.forkChild(
				Effect.all([outcome(accessToken), outcome(accessToken)], { concurrency: "unbounded" }),
			);
			yield* TestClock.adjust("1 second");
			assert.deepStrictEqual(yield* Fiber.join(fiber), [access(2), access(2)]);
			assert.strictEqual(world.state.locks, 2);
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("that both report one refused token send one request", {}, (world) =>
		Effect.gen(function* () {
			const { accessToken } = yield* signedIn(world);
			const sessions = [yield* world.makeSession(), yield* world.makeSession()];
			const fiber = yield* Effect.forkChild(
				Effect.all(
					sessions.map((session) => outcome(session.replaceToken(accessToken))),
					{ concurrency: "unbounded" },
				),
			);
			yield* TestClock.adjust("1 second");
			assert.deepStrictEqual(yield* Fiber.join(fiber), [access(2), access(2)]);
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("with a store each on one file send one request", {}, (world) =>
		Effect.gen(function* () {
			const machine = yield* makeMachine();
			const stores = [yield* machine.store("layerFile"), yield* machine.store("layerFile")] as const;
			yield* stores[0].write({ tokens: yield* world.grant });
			yield* anHourLater;
			const sessions = yield* Effect.all(
				stores.map((store) =>
					Session.make({ client: world.client }).pipe(Effect.provideService(TokenStore.TokenStore, store)),
				),
			);
			const fiber = yield* Effect.forkChild(
				Effect.all(
					sessions.map((session) => outcome(session.accessToken)),
					{ concurrency: "unbounded" },
				),
			);
			while (fiber.pollUnsafe() === undefined) yield* TestClock.adjust("100 millis");
			assert.deepStrictEqual(yield* Fiber.join(fiber), [access(2), access(2)]);
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);
});

describe("replaceToken", () => {
	inWorld("refreshes a token that the clock calls good", {}, (world) =>
		Effect.gen(function* () {
			const { accessToken } = yield* signedIn(world);
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.replaceToken(accessToken)), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("answers the one that replaced it with no request and no lock", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.replaceToken(Redacted.make("an-older-one"))), access(1));
			assert.strictEqual(world.state.locks, 0);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("refreshes where the one that replaced it has ended as well", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.replaceToken(Redacted.make("an-older-one"))), access(2));
		}),
	);

	inWorld("of a set with no refresh token ends the sign-in", {}, (world) =>
		Effect.gen(function* () {
			const accessToken = Redacted.make("only");
			yield* world.store.write({ tokens: TokenSet.TokenSet.make({ accessToken }) });
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.replaceToken(accessToken)), "SignInRequiredError expired");
			assert.isUndefined(yield* world.stored);
		}),
	);

	inWorld("after a lost answer leaves the token usable elsewhere until it ends, and is then in doubt", {}, (world) =>
		Effect.gen(function* () {
			const { accessToken } = yield* signedIn(world);
			const session = yield* world.makeSession();
			yield* world.server.next("drop_answer");
			assert.strictEqual(yield* outcome(session.replaceToken(accessToken)), "refresh no_answer");
			assert.strictEqual(yield* outcome(session.accessToken), access(1));
			assert.strictEqual(yield* outcome(session.replaceToken(accessToken)), "SignInRequiredError in_doubt");
			yield* anHourLater;
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);
});

describe("validate", () => {
	const ofAnotherClient = OAuthClient.OAuthRequestFailedError.make({
		operation: "refresh",
		reason: "not_sent",
		message: "another request, to another place",
	});
	const failures: ReadonlyArray<
		readonly [string, Effect.Effect<never, "wrong account" | OAuthClient.OAuthRequestFailedError>, string]
	> = [
		["fails", Effect.fail("wrong account"), "wrong account"],
		["fails as another client's request that was not sent", Effect.fail(ofAnotherClient), "refresh not_sent"],
		["takes too long", Effect.never, "refresh not_validated 200"],
		["dies", Effect.die(new Error("a fault")), "Die"],
	];
	for (const [what, validate, says] of failures) {
		inWorld(`that ${what} after a refresh leaves an empty store`, { validate: () => validate }, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession("30 minutes");
				assert.strictEqual(yield* pastLimit(outcome(session.accessToken)), says);
				assert.isUndefined(yield* world.stored);
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
			}),
		);
	}
});

describe("a store that fails after the refresh", () => {
	/** A session whose refresh worked and whose new tokens could not be stored. */
	const unsaved = (world: World) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.hooks.afterRequest = Effect.sync(() => {
				world.state.fails.write = true;
			});
			assert.strictEqual(yield* outcome(session.accessToken), "TokenStoreError io");
			return session;
		});

	inWorld("keeps the new tokens, and the next call stores and answers them", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* unsaved(world);
			assert.isDefined((yield* world.stored)?.pending);
			const another = yield* world.makeSession();
			assert.strictEqual(yield* outcome(another.accessToken), "SignInRequiredError in_doubt");
			assert.strictEqual(yield* outcome(session.accessToken), "TokenStoreError io");
			world.state.fails.write = false;
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assertHolds(yield* world.stored, { refreshToken: refreshToken(2), pending: undefined });
			assert.strictEqual(yield* outcome(another.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("keeps them also while the store cannot be read", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* unsaved(world);
			world.state.fails = { read: true, write: false, clear: false };
			assert.strictEqual(yield* outcome(session.accessToken), "TokenStoreError io");
			world.state.fails.read = false;
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
		}),
	);

	inWorld("refreshes them first where they have ended by then", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* unsaved(world);
			world.hooks.afterRequest = Effect.void;
			world.state.fails.write = false;
			yield* anHourLater;
			assert.strictEqual(yield* outcome(session.accessToken), access(3));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, REFRESH_2]);
		}),
	);

	inWorld("drops them where the person signed out, or in again, meanwhile", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* unsaved(world);
			world.hooks.afterRequest = Effect.void;
			world.state.fails.write = false;
			yield* world.store.clear;
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			const other = yield* signedIn(world);
			assert.strictEqual(yield* outcome(session.accessToken), Redacted.value(other.accessToken));
		}),
	);

	inWorld("is told apart from the refresh's own failure, which is what the call says", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.hooks.afterRequest = Effect.sync(() => {
				world.state.fails.write = true;
			});
			yield* world.server.next("offline");
			assert.strictEqual(yield* outcome(session.accessToken), "refresh not_sent");
			world.hooks.afterRequest = Effect.void;
			world.state.fails.write = false;
			// Not in doubt: this session still knows that nothing was sent.
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("clears an ended sign-in by the next call", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.state.fails.clear = true;
			yield* world.server.next({ status: 400, body: '{"error":"invalid_grant"}' });
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError expired");
			world.state.fails.clear = false;
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			assert.isUndefined(yield* world.stored);
		}),
	);
});

describe("a wrapped client", () => {
	const forgetful = (client: World["client"]): World["client"] => ({
		...client,
		refresh: ({ tokens }: { readonly tokens: TokenSet.TokenSet }) => client.refresh({ tokens }),
	});

	/** A session over `client` for a sign-in whose access token has ended. */
	const ended = (world: World, client: World["client"]) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			return yield* Session.make({ client }).pipe(Effect.provideService(TokenStore.TokenStore, world.store));
		});

	inWorld("that drops save has its new tokens stored by the session", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* ended(world, forgetful(world.client));
			for (const _ of [1, 2]) assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			assertHolds(yield* world.stored, { refreshToken: refreshToken(2), pending: undefined });
		}),
	);

	inWorld("that drops save has them kept where the store refuses them", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* ended(world, forgetful(world.client));
			world.hooks.afterRequest = Effect.sync(() => {
				world.state.fails.write = true;
			});
			assert.strictEqual(yield* outcome(session.accessToken), "TokenStoreError io");
			world.state.fails.write = false;
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			assertHolds(yield* world.stored, { refreshToken: refreshToken(2), pending: undefined });
		}),
	);

	inWorld("that drops save has them revoked where the person signed out meanwhile", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* ended(world, forgetful(world.client));
			world.hooks.afterRequest = Effect.suspend(() => {
				world.hooks.afterRequest = Effect.void;
				return Effect.orDie(world.store.clear);
			});
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
			assert.isUndefined(yield* world.stored);
		}),
	);

	/** A `forgetful` client whose `refresh` goes on to `step` once the client has answered. */
	const thenDoing = (client: World["client"], step: Effect.Effect<unknown, OAuthClient.OAuthRequestFailedError>) => ({
		...client,
		refresh: ({ tokens }: { readonly tokens: TokenSet.TokenSet }) => Effect.tap(client.refresh({ tokens }), () => step),
	});

	inWorld(
		"that drops save has them stored in a second turn where the lock may have been lost",
		{ expiresIn: 172_800 },
		(world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* TestClock.adjust("2 days");
				const session = yield* Session.make({ client: thenDoing(world.client, TestClock.adjust("25 hours")) }).pipe(
					Effect.provideService(TokenStore.TokenStore, world.store),
				);
				assert.strictEqual(yield* outcome(session.accessToken), access(2));
				assert.strictEqual(world.state.locks, 2);
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
				assertHolds(yield* world.stored, { refreshToken: refreshToken(2), pending: undefined });
			}),
	);

	inWorld("that drops save loses them where it fails after the client's answer", {}, (world) =>
		Effect.gen(function* () {
			const late = OAuthClient.OAuthRequestFailedError.make({
				operation: "refresh",
				reason: "not_sent",
				message: "the wrapper's own",
			});
			const session = yield* ended(world, thenDoing(world.client, Effect.fail(late)));
			assert.strictEqual(yield* outcome(session.accessToken), "refresh not_sent");
			// The old token is spent, so it is not put back, whatever the wrapper says.
			assert.isUndefined(yield* world.stored);
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	const passing = (client: World["client"]): World["client"] => ({
		...client,
		refresh: ((options: Parameters<typeof client.refresh>[0]) => client.refresh(options)) as World["client"]["refresh"],
	});
	/** The client's `refresh`, with `save` passed on or not, and the set it was given where that fails. */
	const fallingBack = <E>(client: OAuthClient.OAuthClient<E>, passesSave: boolean): OAuthClient.OAuthClient<E> => ({
		...client,
		// Through `unknown`, since a function that always succeeds overlaps with no overload.
		refresh: ((options: Parameters<typeof client.refresh>[0]) =>
			Effect.catch(passesSave ? client.refresh(options) : client.refresh({ tokens: options.tokens }), () =>
				Effect.succeed(options.tokens),
			)) as unknown as OAuthClient.OAuthClient<E>["refresh"],
	});
	for (const passesSave of [true, false]) {
		const how = `and ${passesSave ? "passes save on" : "drops save"}`;

		inWorld(`stays in doubt where the wrapper falls back to the old tokens ${how}`, {}, (world) =>
			Effect.gen(function* () {
				const session = yield* ended(world, fallingBack(world.client, passesSave));
				yield* world.server.next("drop_answer");
				assert.strictEqual(yield* outcome(session.accessToken), access(1));
				assertHolds(yield* world.stored, { refreshToken: refreshToken(1) });
				assert.isDefined((yield* world.stored)?.pending);
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
				assert.isFalse(yield* world.server.signInEnded);
			}),
		);

		inWorld(`stays in doubt where validate refused the new tokens and the wrapper falls back ${how}`, {}, (world) =>
			Effect.gen(function* () {
				const refusing = yield* world.clientWith({ validate: () => Effect.fail("wrong account" as const) });
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* Session.make({ client: fallingBack(refusing, passesSave) }).pipe(
					Effect.provideService(TokenStore.TokenStore, world.store),
				);
				assert.strictEqual(yield* outcome(session.accessToken), access(1));
				assert.isDefined((yield* world.stored)?.pending);
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
				assert.isFalse(yield* world.server.signInEnded);
			}),
		);
	}

	for (const [what, wrap] of [
		["as it was made", (client: World["client"]) => client],
		["wrapped, with save passed on", passing],
	] as const) {
		inWorld(`the control: a client ${what} writes pending and the tokens, and nothing else`, {}, (world) =>
			Effect.gen(function* () {
				const session = yield* ended(world, wrap(world.client));
				const steps: Array<string> = [];
				world.state.around = (point) => Effect.sync(() => void steps.push(point));
				assert.strictEqual(yield* outcome(session.accessToken), access(2));
				// Without the lock and under it, then `pending`, then the tokens after a read of their own, once.
				assert.deepStrictEqual(
					steps.filter((point) => point.startsWith("before ")),
					["before read", "before read", "before write", "before read", "before write"],
				);
				world.state.around = () => Effect.void;
				assertHolds(yield* world.stored, { refreshToken: refreshToken(2), pending: undefined });
			}),
		);
	}
});

describe("signOut", () => {
	inWorld("clears the store and revokes the refresh token once", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			for (const _ of [1, 2]) assert.strictEqual(yield* outcome(session.signOut), "done");
			assert.isUndefined(yield* world.stored);
			assert.deepStrictEqual(yield* world.sent, [`revoke ${refreshToken(1)}`]);
			assert.strictEqual(world.state.locks, 2);
			// Nothing is left to do, so the next call needs no lock.
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			assert.strictEqual(world.state.locks, 2);
		}),
	);

	const failing: ReadonlyArray<readonly [TestAuthServer.TestAuthBehaviour, string]> = [
		["refuse", "revoke refused 401 invalid_client"],
		["offline", "revoke not_sent"],
		["drop_answer", "revoke no_answer"],
	];
	for (const [behaviour, says] of failing) {
		inWorld(`clears the store though the revocation ends as "${says}", and says so`, {}, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				const session = yield* world.makeSession();
				yield* world.server.next(behaviour);
				assert.strictEqual(yield* outcome(session.signOut), says);
				assert.isUndefined(yield* world.stored);
				assert.isAtMost((yield* world.sent).length, 1);
			}),
		);
	}

	inWorld("has cleared the store when it is interrupted in the revocation", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			yield* world.server.next("hang");
			const fiber = yield* Effect.forkChild(session.signOut);
			while ((yield* world.sent).length === 0) yield* Effect.yieldNow;
			yield* Fiber.interrupt(fiber);
			assert.isUndefined(yield* world.stored);
		}),
	);

	it.effect("succeeds where the issuer has no revocation endpoint", () =>
		Effect.gen(function* () {
			const world = yield* makeWorld({
				endpoints: {
					authorization: "https://issuer.example.com/oauth/authorize",
					token: "https://issuer.example.com/oauth/token",
				},
			});
			yield* signedIn(world);
			assert.strictEqual(yield* outcome((yield* world.makeSession()).signOut), "done");
			assert.isUndefined(yield* world.stored);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("clears a store that cannot be read, and says why it revoked nothing", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			world.state.fails.read = true;
			assert.strictEqual(yield* outcome((yield* world.makeSession()).signOut), "TokenStoreError io");
			world.state.fails.read = false;
			assert.isUndefined(yield* world.stored);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("revokes though the store cannot be cleared, and says that it is still there", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			world.state.fails.clear = true;
			yield* world.server.next("refuse");
			assert.strictEqual(yield* outcome((yield* world.makeSession()).signOut), "TokenStoreError io");
			assert.deepStrictEqual(yield* world.sent, [`revoke ${refreshToken(1)}`]);
		}),
	);

	inWorld("revokes a sign-in that is in doubt too", {}, (world) =>
		Effect.gen(function* () {
			yield* world.store.write(interruptedRecord(yield* world.grant, 0));
			assert.strictEqual(yield* outcome((yield* world.makeSession()).signOut), "done");
			assert.isUndefined(yield* world.stored);
			assert.deepStrictEqual(yield* world.sent, [`revoke ${refreshToken(1)}`]);
		}),
	);

	inWorld("revokes the tokens that could not be stored, and forgets them", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.hooks.afterRequest = Effect.sync(() => {
				world.state.fails.write = true;
			});
			yield* outcome(session.accessToken);
			world.state.fails.write = false;
			world.hooks.afterRequest = Effect.void;
			assert.strictEqual(yield* outcome(session.signOut), "done");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
		}),
	);

	describe("whose clear failed", () => {
		/** A session that has revoked tokens 1, which are good by the clock and still stored. */
		const uncleared = (world: World) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				const session = yield* world.makeSession();
				world.state.fails.clear = true;
				assert.strictEqual(yield* outcome(session.signOut), "TokenStoreError io");
				return session;
			});

		inWorld("answers the revoked token no more, and clears it by the next call", {}, (world) =>
			Effect.gen(function* () {
				const session = yield* uncleared(world);
				for (const _ of [1, 2]) assert.strictEqual(yield* outcome(session.accessToken), "TokenStoreError io");
				assert.strictEqual(yield* outcome(session.replaceToken(Redacted.make("any"))), "TokenStoreError io");
				world.state.fails.clear = false;
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
				assert.isUndefined(yield* world.stored);
				assert.deepStrictEqual(yield* world.sent, [`revoke ${refreshToken(1)}`]);
			}),
		);

		inWorld("answers it no more either once another process marked it as pending", {}, (world) =>
			Effect.gen(function* () {
				const tokens = yield* signedIn(world);
				const session = yield* world.makeSession();
				world.state.fails.clear = true;
				yield* outcome(session.signOut);
				world.state.fails.clear = false;
				yield* world.store.write(interruptedRecord(tokens, 0));
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			}),
		);

		inWorld("answers a sign-in that somebody stored since", {}, (world) =>
			Effect.gen(function* () {
				const session = yield* uncleared(world);
				const other = yield* signedIn(world);
				// The clear still fails, and is not needed.
				assert.strictEqual(yield* outcome(session.accessToken), Redacted.value(other.accessToken));
				world.state.fails.clear = false;
				assert.strictEqual(yield* outcome(session.accessToken), Redacted.value(other.accessToken));
				assert.isDefined(yield* world.stored);
			}),
		);

		inWorld("of a record that is in doubt clears that too", {}, (world) =>
			Effect.gen(function* () {
				yield* world.store.write(interruptedRecord(yield* world.grant, 0));
				const session = yield* world.makeSession();
				world.state.fails.clear = true;
				yield* outcome(session.signOut);
				world.state.fails.clear = false;
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			}),
		);

		inWorld("forgets new tokens it could not store, and never stores them", {}, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession();
				world.hooks.afterRequest = Effect.sync(() => {
					world.state.fails.write = true;
				});
				yield* outcome(session.accessToken);
				world.hooks.afterRequest = Effect.void;
				world.state.fails = { read: true, write: false, clear: true };
				// What is stored cannot be read, so it is told by the refresh that it still waits for.
				assert.strictEqual(yield* outcome(session.signOut), "TokenStoreError io");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
				world.state.fails = { read: false, write: false, clear: false };
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
				assert.isUndefined(yield* world.stored);
			}),
		);
	});

	describe("that did not revoke the newest tokens", () => {
		/** Tokens 2 could not be stored, and a sign-out could neither clear the store nor revoke them. */
		const unrevoked = (world: World) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession();
				world.hooks.afterRequest = Effect.sync(() => {
					world.state.fails.write = true;
				});
				yield* outcome(session.accessToken);
				world.hooks.afterRequest = Effect.void;
				world.state.fails = { read: false, write: false, clear: true };
				yield* world.server.next("offline");
				assert.strictEqual(yield* outcome(session.signOut), "TokenStoreError io");
				world.state.fails.clear = false;
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
				return session;
			});

		inWorld("revokes them the second time, and then no more", {}, (world) =>
			Effect.gen(function* () {
				const session = yield* unrevoked(world);
				for (const _ of [1, 2]) assert.strictEqual(yield* outcome(session.signOut), "done");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
			}),
		);

		inWorld("does so also where a call in between cleared the store", {}, (world) =>
			Effect.gen(function* () {
				const session = yield* unrevoked(world);
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
				yield* world.server.next("offline");
				assert.strictEqual(yield* outcome(session.signOut), "revoke not_sent");
				assert.strictEqual(yield* outcome(session.signOut), "done");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
			}),
		);

		inWorld("leaves them once a later sign-in is stored, which it revokes instead", {}, (world) =>
			Effect.gen(function* () {
				const session = yield* unrevoked(world);
				yield* signedIn(world);
				for (const _ of [1, 2]) assert.strictEqual(yield* outcome(session.signOut), "done");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(3)}`]);
			}),
		);

		inWorld("revokes them as soon as it finds that another program has signed out", {}, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession();
				world.hooks.afterRequest = Effect.sync(() => {
					world.state.fails.write = true;
				});
				yield* outcome(session.accessToken);
				world.hooks.afterRequest = Effect.void;
				yield* world.store.clear;
				yield* world.server.next("offline");
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
				// It could not, so the sign-out does.
				assert.strictEqual(yield* outcome(session.signOut), "done");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
			}),
		);

		inWorld("revokes them where another program has cleared the store meanwhile", {}, (world) =>
			Effect.gen(function* () {
				yield* signedIn(world);
				yield* anHourLater;
				const session = yield* world.makeSession();
				world.hooks.afterRequest = Effect.sync(() => {
					world.state.fails.write = true;
				});
				yield* outcome(session.accessToken);
				yield* world.store.clear;
				assert.strictEqual(yield* outcome(session.signOut), "done");
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1, `revoke ${refreshToken(2)}`]);
			}),
		);
	});

	// An issuer may answer one of the two again.
	for (const same of ["accessToken", "refreshToken"] as const) {
		inWorld(`whose clear failed leaves a newer set with the same ${same}`, {}, (world) =>
			Effect.gen(function* () {
				const tokens = yield* signedIn(world);
				const session = yield* world.makeSession();
				world.state.fails.clear = true;
				yield* outcome(session.signOut);
				world.state.fails.clear = false;
				const newer = TokenSet.TokenSet.make({
					accessToken: Redacted.make("newer"),
					refreshToken: Redacted.make("newer"),
					[same]: tokens[same],
				});
				yield* world.store.write({ tokens: newer });
				assert.strictEqual(yield* outcome(session.accessToken), Redacted.value(newer.accessToken));
				assert.isDefined(yield* world.stored);
			}),
		);
	}

	inWorld("does nothing where it cannot get the lock", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			const holder = yield* Effect.forkChild(world.store.withLock(Effect.never));
			yield* Effect.yieldNow;
			const fiber = yield* Effect.forkChild(outcome(session.signOut));
			yield* TestClock.adjust("91 seconds");
			assert.strictEqual(yield* Fiber.join(fiber), "TokenStoreError busy");
			yield* Fiber.interrupt(holder);
			assert.isDefined(yield* world.stored);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);
});

it.effect("the control: the issuer does end a sign-in whose token is sent twice", () =>
	Effect.gen(function* () {
		const world = yield* makeWorld();
		const tokens = yield* world.grant;
		yield* world.client.refresh({ tokens });
		yield* Effect.exit(world.client.refresh({ tokens }));
		assert.isTrue(yield* world.server.signInEnded);
	}),
);
