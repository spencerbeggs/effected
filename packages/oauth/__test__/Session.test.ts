import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Deferred, Effect, Fiber, Redacted, Schema } from "effect";
import { TestClock } from "effect/testing";
import type { OAuthClient, OAuthExpired } from "../src/index.js";
import { OAuthRequestFailed, TokenSet } from "../src/index.js";
import type { SessionOptions, SignInRequired, TokenStoreError } from "../src/node.js";
import { Session, TokenStore } from "../src/node.js";
import type { TestAuthBehaviour } from "../src/testing.js";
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
		assertSame<Effect.Services<typeof made>, TokenStore>();
		assertSame<Effect.Error<typeof made>, never>();
		type Token = Session<"wrong account">["accessToken"];
		assertSame<Effect.Services<Token>, never>();
		assertSame<Effect.Error<Token>, SignInRequired | OAuthRequestFailed | TokenStoreError | "wrong account">();
		assertSame<Effect.Error<Session["signOut"]>, OAuthRequestFailed | TokenStoreError>();
	});
});

/** `OAuthSaveFailed` as another entry point's declarations have it: the same shape, declared a second time. */
class SaveFailedElsewhere<E = unknown> extends Schema.TaggedError<SaveFailedElsewhere<unknown>>()("OAuthSaveFailed", {
	tokens: TokenSet,
	cause: Schema.Unknown,
	message: Schema.String,
}) {
	declare readonly cause: E;
}
interface ClientElsewhere<E> extends Omit<OAuthClient<E>, "refresh"> {
	readonly refresh: {
		(options: {
			readonly tokens: TokenSet;
			readonly save?: undefined;
		}): Effect.Effect<TokenSet, OAuthExpired | OAuthRequestFailed | E>;
		<E2, R2>(options: {
			readonly tokens: TokenSet;
			readonly save: (next: TokenSet) => Effect.Effect<void, E2, R2>;
		}): Effect.Effect<TokenSet, OAuthExpired | OAuthRequestFailed | SaveFailedElsewhere<E2> | E, R2>;
	};
}

it("takes no other error than validate's from a client whose declarations are another entry point's", () => {
	const tokenOf = <E>(options: SessionOptions<E>) => Effect.flatMap(Session.make(options), (made) => made.accessToken);
	const own = () => tokenOf({ client: {} as ClientElsewhere<"wrong account"> });
	const none = () => tokenOf({ client: {} as ClientElsewhere<never> });
	type Common = SignInRequired | OAuthRequestFailed | TokenStoreError;
	assertSame<Effect.Error<ReturnType<typeof own>>, Common | "wrong account">();
	assertSame<Effect.Error<ReturnType<typeof none>>, Common>();
});

describe("accessToken", () => {
	inWorld("with nothing stored says that nobody is signed in, without the lock", {}, ({ makeSession, sent, state }) =>
		Effect.gen(function* () {
			const session = yield* makeSession();
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired none");
			assert.strictEqual(yield* outcome(session.refused(Redacted.make("any"))), "SignInRequired none");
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

	const unspent: ReadonlyArray<readonly [TestAuthBehaviour, string]> = [
		[{ status: 400, body: '{"error":"invalid_request"}' }, "refresh refused 400 invalid_request"],
		["refuse", "refresh refused 401 invalid_client"],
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

	const doubtful: ReadonlyArray<readonly [TestAuthBehaviour, string]> = [
		["drop_answer", "refresh no_answer"],
		["hang", "refresh no_answer"],
		["html", "refresh unreadable_answer 200"],
		[{ status: 502, body: "bad gateway" }, "refresh refused 502"],
		[{ status: 500, body: '{"error":"server_error"}' }, "refresh refused 500 server_error"],
		[{ status: 302, body: '{"error":"moved"}' }, "refresh refused 302 moved"],
		[{ status: 403, body: "<html>blocked</html>" }, "refresh refused 403"],
		[{ status: 401, body: '{"error":"invalid_grant"}' }, "refresh refused 401 invalid_grant"],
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
					assert.strictEqual(yield* outcome(again.accessToken), "SignInRequired in_doubt");
				}
				assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
				assert.isDefined((yield* world.stored)?.pending);
			}),
		);
	}

	inWorld("clears a sign-in the issuer has ended, and says so once", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			yield* world.server.next({ status: 400, body: '{"error":"invalid_grant"}' });
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired expired");
			assert.isUndefined(yield* world.stored);
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired none");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("clears a set that has ended and has no refresh token", {}, (world) =>
		Effect.gen(function* () {
			yield* world.store.write({ tokens: TokenSet.make({ accessToken: Redacted.make("only"), expiresAt: 0 }) });
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired expired");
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
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired none");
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
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired in_doubt");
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
			assert.strictEqual(yield* outcome(session.refused(tokens.accessToken)), "SignInRequired in_doubt");
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);
});

describe("resendWithin", () => {
	const GRACE = { graceMs: 60_000 };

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
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, REFRESH_1]);
		}),
	);

	inWorld("sends nothing once it has passed", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* TestClock.adjust("30 seconds");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
			assert.isFalse((yield* world.stored)?.pending?.resent, "it wrote down a second request that it did not send");
		}),
	);

	inWorld("sends nothing where the clock was set back, which hides how long ago it was", GRACE, (world) =>
		Effect.gen(function* () {
			yield* anHourLater;
			const { accessToken, refreshToken: spent } = yield* world.grant;
			assert.isDefined(spent);
			const tokens = TokenSet.make({ accessToken, refreshToken: spent, expiresAt: 0 });
			yield* world.store.write(interruptedRecord(tokens, 3_600_001));
			const session = yield* world.makeSession("30 seconds");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired in_doubt");
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("sends nothing where writing it down took until after the time", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* TestClock.adjust("20 seconds");
			// Counted from the first request, and not from this look.
			world.state.beforeWrite = TestClock.adjust("10 seconds");
			for (const _ of [1, 2]) assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired in_doubt");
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
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("nor does one that the issuer refused", GRACE, (world) =>
		Effect.gen(function* () {
			const session = yield* lostOnce(world);
			yield* world.server.next("refuse");
			assert.strictEqual(yield* outcome(session.accessToken), "refresh refused 401 invalid_client");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1, REFRESH_1]);
		}),
	);
});

describe("a holder that was suspended", () => {
	inWorld("for half a day while it wrote sends nothing", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.state.beforeWrite = TestClock.adjust("12 hours");
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired in_doubt");
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("for less goes on", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			world.state.beforeWrite = TestClock.adjust("5 hours");
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
		}),
	);

	/** What each end of a refresh does to a record that another program has replaced meanwhile. */
	const ends: ReadonlyArray<readonly [string, TestAuthBehaviour | undefined]> = [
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
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired none");
				assert.isUndefined(yield* world.stored);
			}),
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
					sessions.map((session) => outcome(session.refused(accessToken))),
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
				stores.map((store) => Session.make({ client: world.client }).pipe(Effect.provideService(TokenStore, store))),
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

describe("refused", () => {
	inWorld("refreshes a token that the clock calls good", {}, (world) =>
		Effect.gen(function* () {
			const { accessToken } = yield* signedIn(world);
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.refused(accessToken)), access(2));
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);

	inWorld("answers the one that replaced it with no request and no lock", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.refused(Redacted.make("an-older-one"))), access(1));
			assert.strictEqual(world.state.locks, 0);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("refreshes where the one that replaced it has ended as well", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			yield* anHourLater;
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.refused(Redacted.make("an-older-one"))), access(2));
		}),
	);

	inWorld("of a set with no refresh token ends the sign-in", {}, (world) =>
		Effect.gen(function* () {
			const accessToken = Redacted.make("only");
			yield* world.store.write({ tokens: TokenSet.make({ accessToken }) });
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.refused(accessToken)), "SignInRequired expired");
			assert.isUndefined(yield* world.stored);
		}),
	);

	inWorld("after a lost answer leaves the token usable elsewhere until it ends, and is then in doubt", {}, (world) =>
		Effect.gen(function* () {
			const { accessToken } = yield* signedIn(world);
			const session = yield* world.makeSession();
			yield* world.server.next("drop_answer");
			assert.strictEqual(yield* outcome(session.refused(accessToken)), "refresh no_answer");
			assert.strictEqual(yield* outcome(session.accessToken), access(1));
			assert.strictEqual(yield* outcome(session.refused(accessToken)), "SignInRequired in_doubt");
			yield* anHourLater;
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired in_doubt");
			assert.deepStrictEqual(yield* world.sent, [REFRESH_1]);
		}),
	);
});

describe("validate", () => {
	const ofAnotherClient = OAuthRequestFailed.make({
		operation: "refresh",
		reason: "not_sent",
		message: "another request, to another place",
	});
	const failures: ReadonlyArray<readonly [string, Effect.Effect<never, "wrong account" | OAuthRequestFailed>, string]> =
		[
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
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired none");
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
			assert.strictEqual(yield* outcome(another.accessToken), "SignInRequired in_doubt");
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
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired none");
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
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired expired");
			world.state.fails.clear = false;
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired none");
			assert.isUndefined(yield* world.stored);
		}),
	);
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
		}),
	);

	const failing: ReadonlyArray<readonly [TestAuthBehaviour, string]> = [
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
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequired none");
		}),
	);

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
