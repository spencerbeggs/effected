// A store, a client and a session from two installed copies of the package: what one marks, the other reads.
import { assert, describe, it, vi } from "@effect/vitest";
import type { Exit } from "effect";
import { Cause, Context, Effect, Layer, Redacted, Schema } from "effect";
import { Session, TokenStore } from "../src/node.js";
import * as OAuthClient from "../src/OAuthClient.js";
import { CLIENT_ID, ENDPOINTS, ISSUER } from "./support/client.js";
import type { World } from "./support/session.js";
import {
	access,
	anHourLater,
	assertHolds,
	consentAt,
	inWorld,
	outcome,
	refreshToken,
	signedIn,
} from "./support/session.js";
import { Crypto, makeMachine } from "./support/store.js";

/** The modules once more, each a new instance. `effect` is the same one, as the peer asks for. */
const otherCopy = Effect.promise(async () => {
	vi.resetModules();
	const [root, node, store] = await Promise.all([
		import("../src/index.js"),
		import("../src/node.js"),
		import("./support/store.js"),
	]);
	assert.notStrictEqual<unknown>(root.OAuthClient.make, OAuthClient.make);
	assert.notStrictEqual<unknown>(root.OAuthClient.OAuthExpiredError, OAuthClient.OAuthExpiredError);
	assert.notStrictEqual<unknown>(node.Session.make, Session.make);
	assert.notStrictEqual<unknown>(node.TokenStore.TokenStore, TokenStore.TokenStore);
	return { ...root, ...node, makeMachine: store.makeMachine };
});

const memory = Effect.map(Layer.build(TokenStore.layerMemory), (built) => Context.get(built, TokenStore.TokenStore));

/** What a session that was not made says, or `undefined`. */
const defectOf = (exit: Exit.Exit<unknown, unknown>): string | undefined =>
	exit._tag === "Success" ? undefined : String(Cause.squash(exit.cause));

const CLIENT = { issuer: ISSUER, clientId: CLIENT_ID, scopes: ["read"], endpoints: ENDPOINTS };
const OTHER = { clientId: "other-client" };

describe("with two copies of the package", () => {
	it.effect("a store of one and a client of the other are compared", () =>
		Effect.gen(function* () {
			const other = yield* otherCopy;
			const made = yield* makeMachine();
			const theirs = yield* other.makeMachine();
			const http = (yield* Effect.promise(() => import("../src/testing.js"))).TestAuthServer.make().layer;
			const client = yield* OAuthClient.make(CLIENT).pipe(Effect.provide(http));
			const theirClient = yield* other.OAuthClient.make(CLIENT).pipe(Effect.provide(http));
			const make = (from: OAuthClient.OAuthClient, store: TokenStore.Shape) =>
				Effect.map(
					Effect.exit(Session.make({ client: from }).pipe(Effect.provideService(TokenStore.TokenStore, store))),
					defectOf,
				);
			assert.isUndefined(yield* make(client, yield* theirs.store("layerFile")));
			assert.include(yield* make(client, yield* theirs.store("layerFile", OTHER)), "They differ in: clientId.");
			assert.isUndefined(
				yield* make(theirClient as unknown as OAuthClient.OAuthClient, yield* made.store("layerFile")),
			);
			assert.include(
				yield* make(theirClient as unknown as OAuthClient.OAuthClient, yield* made.store("layerFile", OTHER)),
				"They differ in: clientId.",
			);
		}),
	);

	inWorld("the keychain of the other's store is asked for before anything is opened", {}, (world) =>
		Effect.gen(function* () {
			const machine = yield* (yield* otherCopy).makeMachine("linux");
			machine.keychain.state.fault = "not_installed";
			const session = yield* Session.make({ client: world.client }).pipe(
				Effect.provideService(TokenStore.TokenStore, yield* machine.store("layerKeychain")),
			);
			const step = session.signIn({ open: () => Effect.die(new Error("it opened")) }).pipe(Effect.provide(Crypto));
			assert.strictEqual(yield* outcome(step), "TokenStoreError keychain_unavailable");
		}),
	);
});

/** The two errors of a refresh as version 0.3 of the package tags them. */
class ExpiredOf03 extends Schema.TaggedError<ExpiredOf03>()("OAuthExpired", { message: Schema.String }) {}
class RequestFailedOf03 extends Schema.TaggedError<RequestFailedOf03>()("OAuthRequestFailed", {
	operation: Schema.Literals(["exchange", "refresh", "revoke"]),
	reason: Schema.Literals(["not_sent", "no_answer", "refused", "unreadable_answer", "not_validated"]),
	message: Schema.String,
}) {}

describe("a refresh that failed in another copy's client", () => {
	const message = "it failed";
	const request = { operation: "refresh", reason: "not_sent", message } as const;

	/** A session of a signed-in person whose token has ended, over a client whose first refresh fails with `error`. */
	const failingOnce = (world: World, error: unknown) =>
		Effect.gen(function* () {
			const calls = { count: 0 };
			const refresh = (options: Parameters<World["client"]["refresh"]>[0]) =>
				Effect.suspend(() => {
					calls.count += 1;
					return calls.count === 1 ? Effect.fail(error) : world.client.refresh(options);
				});
			yield* signedIn(world);
			yield* anHourLater;
			const client = { ...world.client, refresh: refresh as World["client"]["refresh"] };
			const session = yield* Session.make({ client }).pipe(Effect.provideService(TokenStore.TokenStore, world.store));
			return { session, calls };
		});

	for (const [error, says] of [
		[RequestFailedOf03.make(request), "OAuthRequestFailed not_sent"],
		[ExpiredOf03.make({ message }), "OAuthExpired"],
	] as const) {
		inWorld(`as ${says}, a tag this copy does not know, sends nothing again`, {}, (world) =>
			Effect.gen(function* () {
				const { session, calls } = yield* failingOnce(world, error);
				assert.strictEqual(yield* outcome(session.accessToken), says);
				const left = yield* world.stored;
				assertHolds(left, { accessToken: access(1), refreshToken: refreshToken(1) });
				assert.isDefined(left?.pending);
				assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
				assert.deepStrictEqual(yield* world.stored, left);
				assert.strictEqual(calls.count, 1);
			}),
		);
	}

	inWorld("the control: this copy's not_sent leaves nothing pending, and the next call refreshes", {}, (world) =>
		Effect.gen(function* () {
			const { session, calls } = yield* failingOnce(world, OAuthClient.OAuthRequestFailedError.make(request));
			assert.strictEqual(yield* outcome(session.accessToken), "refresh not_sent");
			assertHolds(yield* world.stored, { refreshToken: refreshToken(1), pending: undefined });
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.strictEqual(calls.count, 2);
		}),
	);

	inWorld("as not_sent of an exchange, which says nothing of the refresh token, sends nothing again", {}, (world) =>
		Effect.gen(function* () {
			const error = OAuthClient.OAuthRequestFailedError.make({ ...request, operation: "exchange" });
			const { session, calls } = yield* failingOnce(world, error);
			assert.strictEqual(yield* outcome(session.accessToken), "exchange not_sent");
			const left = yield* world.stored;
			assertHolds(left, { refreshToken: refreshToken(1) });
			assert.isDefined(left?.pending);
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			assert.strictEqual(calls.count, 1);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("the control: this copy's OAuthExpiredError empties the store", {}, (world) =>
		Effect.gen(function* () {
			const { session, calls } = yield* failingOnce(world, OAuthClient.OAuthExpiredError.make({ message }));
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError expired");
			assert.isUndefined(yield* world.stored);
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
			assert.strictEqual(calls.count, 1);
		}),
	);
});

describe("what another version may have put there", () => {
	const wiped = Redacted.make([ISSUER, "other-client", null]);
	Redacted.wipeUnsafe(wiped);

	for (const [what, value, says] of [
		["the three values", Redacted.make([ISSUER, "other-client", null]), "They differ in: clientId."],
		["undefined", undefined, undefined],
		["null", null, undefined],
		["values that are not redacted", [ISSUER, "other-client", null], undefined],
		["a redacted value that this copy of effect cannot open", wiped, undefined],
		["null, redacted", Redacted.make(null), undefined],
		["a text", Redacted.make("abc"), undefined],
		["two values", Redacted.make([ISSUER, "other-client"]), undefined],
		["four values", Redacted.make([ISSUER, "other-client", null, "more"]), undefined],
		["an issuer that is no text", Redacted.make([1, CLIENT_ID, null]), undefined],
		["a client id that is no text", Redacted.make([ISSUER, null, null]), undefined],
		["a resource that is neither text nor null", Redacted.make([ISSUER, CLIENT_ID, undefined]), undefined],
	] as const) {
		inWorld(`as an identity, ${what}: ${says === undefined ? "counts as none" : "is compared"}`, {}, (world) =>
			Effect.gen(function* () {
				const store = { ...(yield* memory), [Symbol.for("@effected/oauth/identity/1")]: value };
				const exit = yield* Effect.exit(
					Session.make({ client: world.client }).pipe(Effect.provideService(TokenStore.TokenStore, store)),
				);
				if (says === undefined) assert.isUndefined(defectOf(exit));
				else assert.include(defectOf(exit), says);
			}),
		);
	}

	const failure = TokenStore.TokenStoreError.make({ reason: "keychain_unavailable", message: "none" });
	for (const [what, value, says] of [
		["an effect", Effect.fail(failure), "TokenStoreError keychain_unavailable"],
		["undefined", undefined, access(1)],
		["null", null, access(1)],
		["a function", () => Effect.fail(failure), access(1)],
		["an object", { _tag: "Fail" }, access(1)],
	] as const) {
		inWorld(`as a check before a sign-in, ${what}: ${says}`, {}, (world) =>
			Effect.gen(function* () {
				const store = { ...(yield* memory), [Symbol.for("@effected/oauth/preflight/1")]: value };
				const session = yield* Session.make({ client: world.client }).pipe(
					Effect.provideService(TokenStore.TokenStore, store),
				);
				const step = session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto));
				assert.strictEqual(yield* outcome(step), says);
			}),
		);
	}
});
