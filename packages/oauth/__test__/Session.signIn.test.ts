import { assert, describe, it } from "@effect/vitest";
import { ScriptedSpawner } from "@effected/commands/testing";
import { assertSame } from "@effected/testing";
import { Deferred, Effect, Fiber } from "effect";
import type { Digest, SecureRandom } from "effect/crypto";
import type { ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import { Platform } from "../src/node/internal/platform.js";
import type { Browser, LoopbackCallback } from "../src/node.js";
import { Session, TokenStore } from "../src/node.js";
import type * as OAuthClient from "../src/OAuthClient.js";
import type * as TokenSet from "../src/TokenSet.js";
import { TestAuthServer } from "../src/testing.js";
import { ask } from "./support/loopback.js";
import type { World } from "./support/session.js";
import {
	access,
	anHourLater,
	assertHolds,
	consentAt,
	inWorld,
	interruptedRecord,
	outcome,
	refreshToken,
	signedIn,
} from "./support/session.js";
import type { FileLayer } from "./support/store.js";
import { Crypto, FILE, makeMachine } from "./support/store.js";

type Machine = Effect.Success<ReturnType<typeof makeMachine>>;

const REVOKE_1 = `revoke ${refreshToken(1)}`;

/** Waits until `sent` has `count` requests, with real work between two looks. */
const until = (condition: Effect.Effect<boolean>): Effect.Effect<void> =>
	Effect.flatMap(condition, (met) => (met ? Effect.void : Effect.andThen(Effect.yieldNow, until(condition))));

describe("the types", () => {
	it("say who brings the person to the URL, and what that needs", () => {
		const session = { signIn: () => undefined } as unknown as Session.Session<"wrong account">;
		const opened = session.signIn({ open: () => Effect.void });
		type Common =
			| LoopbackCallback.CallbackError
			| OAuthClient.OAuthRequestFailedError
			| TokenStore.TokenStoreError
			| "wrong account";
		assertSame<Effect.Error<typeof opened>, Common>();
		assertSame<Effect.Services<typeof opened>, SecureRandom.SecureRandom | Digest.Digest>();
		assertSame<Effect.Success<typeof opened>, TokenSet.TokenSet>();
		const byBrowser = session.signIn({ timeout: "1 minute" });
		assertSame<Effect.Error<typeof byBrowser>, Common | Browser.BrowserError>();
		assertSame<
			Effect.Services<typeof byBrowser>,
			SecureRandom.SecureRandom | Digest.Digest | ChildProcessSpawner.ChildProcessSpawner
		>();
		// @ts-expect-error an `open` that can fail has not shown the URL to anybody.
		session.signIn({ open: () => Effect.fail("no browser") });
	});
});

describe("signIn", () => {
	inWorld("opens the URL, receives the code and stores the tokens", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* world.makeSession();
			const step = session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto));
			assert.strictEqual(yield* outcome(step), access(1));
			assertHolds(yield* world.stored, { refreshToken: refreshToken(1), pending: undefined });
			assert.strictEqual(yield* outcome(session.accessToken), access(1));
			assert.strictEqual(world.state.locks, 1);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("replaces a sign-in that is in doubt", {}, (world) =>
		Effect.gen(function* () {
			yield* world.store.write(interruptedRecord(yield* world.grant, 0));
			yield* anHourLater;
			const session = yield* world.makeSession();
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError in_doubt");
			yield* session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto));
			assert.strictEqual(yield* outcome(session.accessToken), access(2));
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("asks for the lock again where it slept for a day before it stored them, and then says busy", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* world.makeSession();
			const step = session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto));
			let sleeps = 1;
			world.state.afterLock = Effect.suspend(() => (sleeps-- > 0 ? TestClock.adjust("23 hours") : Effect.void));
			assert.strictEqual(yield* outcome(step), access(1));
			assert.strictEqual(world.state.locks, 2);
			sleeps = 2;
			assert.strictEqual(yield* outcome(step), "TokenStoreError busy");
			assertHolds(yield* world.stored, { refreshToken: refreshToken(1) });
			assert.deepStrictEqual(yield* world.sent, [`revoke ${refreshToken(2)}`]);
		}),
	);

	inWorld("replaces also the tokens that a sign-out could not revoke", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			yield* world.server.next("offline");
			assert.strictEqual(yield* outcome(session.signOut), "revoke not_sent");
			yield* session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto));
			yield* world.store.clear;
			assert.strictEqual(yield* outcome(session.signOut), "done");
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld("opens the default browser where the caller opens nothing", {}, (world) =>
		Effect.gen(function* () {
			let opened: string | undefined;
			const { layer, spawns } = ScriptedSpawner.make((_, args) => {
				opened = args[0];
				return {};
			});
			const session = yield* world.makeSession();
			const fiber = yield* Effect.forkChild(
				outcome(session.signIn().pipe(Effect.provide([Crypto, layer]), Effect.provideService(Platform, "linux"))),
			);
			yield* until(Effect.sync(() => opened !== undefined));
			yield* consentAt(world.server, opened ?? "");
			assert.strictEqual(yield* Fiber.join(fiber), access(1));
			assert.deepStrictEqual(
				spawns.map(({ command }) => command),
				["xdg-open"],
			);
			// What other programs can list: the URL, and neither the code nor the verifier.
			const [exchanged] = yield* world.server.requests;
			for (const secret of [exchanged?.form.code, exchanged?.form.code_verifier]) {
				assert.isString(secret);
				assert.isFalse(spawns.some(({ args }) => args.join(" ").includes(String(secret))));
			}
		}),
	);

	inWorld("ends where the default browser does not open, since nobody saw the URL", {}, (world) =>
		Effect.gen(function* () {
			const { layer } = ScriptedSpawner.make((command) => ScriptedSpawner.notFound(command));
			const session = yield* world.makeSession();
			const step = session.signIn().pipe(Effect.provide([Crypto, layer]), Effect.provideService(Platform, "linux"));
			assert.strictEqual(yield* outcome(step), "BrowserError not_opened");
			assert.isUndefined(yield* world.stored);
		}),
	);

	inWorld("goes on where the caller's own way ends early, and ends one that goes on", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* world.makeSession();
			const shown = yield* Deferred.make<string>();
			const early = yield* Effect.forkChild(
				outcome(session.signIn({ open: (url) => Deferred.succeed(shown, url) }).pipe(Effect.provide(Crypto))),
			);
			yield* consentAt(world.server, yield* Deferred.await(shown));
			assert.strictEqual(yield* Fiber.join(early), access(1));

			let ended = false;
			const open = (url: string) =>
				Effect.andThen(consentAt(world.server, url), Effect.never).pipe(
					Effect.onInterrupt(() =>
						Effect.sync(() => {
							ended = true;
						}),
					),
				);
			assert.strictEqual(yield* outcome(session.signIn({ open }).pipe(Effect.provide(Crypto))), access(2));
			assert.isTrue(ended);
		}),
	);

	inWorld("ends when the time is up, and stores nothing", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* world.makeSession();
			const shown = yield* Deferred.make<string>();
			const open = (url: string) => Effect.andThen(Deferred.succeed(shown, url), Effect.never);
			const fiber = yield* Effect.forkChild(
				outcome(session.signIn({ open, timeout: "1 minute" }).pipe(Effect.provide(Crypto))),
			);
			yield* Deferred.await(shown);
			yield* TestClock.adjust("1 minute");
			assert.strictEqual(yield* Fiber.join(fiber), "CallbackError timeout");
			assert.isUndefined(yield* world.stored);
		}),
	);

	inWorld("ends when the person says no, and listens on the port that was asked for", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* world.makeSession();
			let port = 0;
			const no = (url: string) => {
				const query = new URL(url).searchParams;
				const callback = new URL(query.get("redirect_uri") ?? "");
				port = Number(callback.port);
				callback.search = new URLSearchParams({ error: "access_denied", state: query.get("state") ?? "" }).toString();
				return Effect.asVoid(ask(callback.href));
			};
			assert.strictEqual(
				yield* outcome(session.signIn({ open: no }).pipe(Effect.provide(Crypto))),
				"CallbackError refused",
			);
			const first = port;
			yield* outcome(session.signIn({ open: no, port: first }).pipe(Effect.provide(Crypto)));
			assert.strictEqual(port, first);
			assert.deepStrictEqual(yield* world.server.requests, []);
		}),
	);

	/** Consents at `server`, and changes the callback before the browser follows it. */
	const consentWith = (server: TestAuthServer.TestAuthServer, url: string, change: (query: URLSearchParams) => void) =>
		Effect.gen(function* () {
			const callback = new URL(new URL(url).searchParams.get("redirect_uri") ?? "");
			for (const [name, value] of Object.entries(yield* server.authorize(url))) callback.searchParams.set(name, value);
			change(callback.searchParams);
			yield* ask(callback.href);
		});

	inWorld("sends no code or verifier when another issuer's code comes back", {}, (world) =>
		Effect.gen(function* () {
			const honest = TestAuthServer.make({ issuer: "https://honest.example.com", issuerInCallback: true });
			const session = yield* world.makeSession();
			// This client's issuer sends the browser on to an honest one, with this sign-in's state and challenge.
			const open = (url: string) => {
				const onward = new URL("https://honest.example.com/oauth/authorize");
				onward.search = new URL(url).search;
				return consentAt(honest, onward.href);
			};
			const step = session.signIn({ open }).pipe(Effect.provide(Crypto));
			assert.strictEqual(yield* outcome(step), "CallbackError issuer_mismatch");
			assert.deepStrictEqual(yield* world.server.requests, []);
			assert.deepStrictEqual(yield* honest.requests, []);
			assert.isUndefined(yield* world.stored);
		}),
	);

	inWorld(
		"takes a callback that names the client's issuer, as its metadata says",
		{ issuerInCallback: true },
		(world) =>
			Effect.gen(function* () {
				const session = yield* world.makeSession();
				const signIn = (open: (url: string) => Effect.Effect<void>) =>
					outcome(session.signIn({ open }).pipe(Effect.provide(Crypto)));
				assert.strictEqual(yield* signIn((url) => consentAt(world.server, url)), access(1));
				const without = (url: string) => consentWith(world.server, url, (query) => query.delete("iss"));
				assert.strictEqual(yield* signIn(without), "CallbackError issuer_mismatch");
				assert.lengthOf(yield* world.server.requests, 1);
			}),
	);

	inWorld("checks the issuer of a client that is a copy, and of one with endpoints of its own", {}, (world) =>
		Effect.gen(function* () {
			const { authorization, token } = {
				authorization: `${world.server.issuer}/oauth/authorize`,
				token: `${world.server.issuer}/oauth/token`,
			};
			const own = yield* world.clientWith({ endpoints: { authorization, token } });
			for (const client of [{ ...world.client }, own] as ReadonlyArray<typeof world.client>) {
				const session = yield* Session.make({ client }).pipe(Effect.provideService(TokenStore.TokenStore, world.store));
				const foreign = (url: string) =>
					consentWith(world.server, url, (query) => query.set("iss", "https://honest.example.com"));
				const step = session.signIn({ open: foreign }).pipe(Effect.provide(Crypto));
				assert.strictEqual(yield* outcome(step), "CallbackError issuer_mismatch");
				assert.lengthOf(yield* world.server.requests, 0);
			}
		}),
	);

	inWorld("opens nothing where the store cannot be read", {}, (world) =>
		Effect.gen(function* () {
			world.state.fails.read = true;
			const session = yield* world.makeSession();
			const step = session.signIn({ open: () => Effect.die(new Error("it opened")) }).pipe(Effect.provide(Crypto));
			assert.strictEqual(yield* outcome(step), "TokenStoreError io");
		}),
	);

	/** Signs in over a store with a keychain, and notes what the keychain was asked before the URL was shown. */
	const signInOver = (world: World, { store, keychain }: Machine, layer: FileLayer) =>
		Effect.gen(function* () {
			const session = yield* Session.make({ client: world.client }).pipe(
				Effect.provideService(TokenStore.TokenStore, yield* store(layer)),
			);
			const asked = keychain.spawns.length;
			let before: ReadonlyArray<string> | undefined;
			const open = (url: string) => {
				before = keychain.steps().slice(asked);
				return consentAt(world.server, url);
			};
			const says = yield* outcome(session.signIn({ open }).pipe(Effect.provide(Crypto)));
			return { says, before, steps: keychain.steps().slice(asked) };
		});

	for (const [what, platform, fault, steps] of [
		["there is none", "win32", "none", []],
		["its program is not installed", "linux", "not_installed", ["find"]],
		["it cannot be reached", "darwin", "no_session", ["find"]],
	] as const) {
		inWorld(`with layerKeychain opens nothing where the keychain is needed and ${what}`, {}, (world) =>
			Effect.gen(function* () {
				const machine = yield* makeMachine(platform);
				machine.keychain.state.fault = fault;
				const refused = { says: "TokenStoreError keychain_unavailable", before: undefined, steps };
				assert.deepStrictEqual<unknown>(yield* signInOver(world, machine, "layerKeychain"), refused);
				// A plain file would have to be encrypted, so it needs the keychain as well.
				yield* (yield* machine.store("layerFile")).write({ tokens: yield* world.grant });
				const exchanged = (yield* world.server.requests).length;
				assert.deepStrictEqual<unknown>(yield* signInOver(world, machine, "layerKeychain"), refused);
				assert.lengthOf(yield* world.server.requests, exchanged);
			}),
		);
	}

	inWorld("asks the keychain once before the URL is shown, and only for layerKeychain", {}, (world) =>
		Effect.gen(function* () {
			const machine = yield* makeMachine("darwin");
			const first = yield* signInOver(world, machine, "layerKeychain");
			assert.deepStrictEqual([first.says, first.before], [access(1), ["find"]]);
			assert.include(yield* machine.disk.fileSystem.readFileString(FILE), '"keychain"');
			// The read has opened the file with its key, which is all there is to ask.
			const second = yield* signInOver(world, machine, "layerKeychain");
			assert.deepStrictEqual([second.says, second.before], [access(2), ["find"]]);
		}),
	);

	for (const layer of ["layer", "layerFile"] as const) {
		inWorld(`with ${layer} asks no keychain before the URL is shown, and signs in without one`, {}, (world) =>
			Effect.gen(function* () {
				const machine = yield* makeMachine("darwin");
				machine.keychain.state.fault = "no_session";
				const { says, before } = yield* signInOver(world, machine, layer);
				assert.deepStrictEqual([says, before], [access(1), []]);
			}),
		);
	}

	inWorld("holds no lock while the person is in the browser", {}, (world) =>
		Effect.gen(function* () {
			yield* signedIn(world);
			const session = yield* world.makeSession();
			let free = false;
			const open = (url: string) =>
				world.store
					.withLock(
						Effect.sync(() => {
							free = true;
						}),
					)
					.pipe(Effect.orDie, Effect.andThen(consentAt(world.server, url)));
			assert.strictEqual(yield* outcome(session.signIn({ open }).pipe(Effect.provide(Crypto))), access(2));
			assert.isTrue(free);
		}),
	);

	inWorld("revokes tokens that it cannot store, and says why", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* world.makeSession();
			world.state.fails.write = true;
			const step = session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto));
			assert.strictEqual(yield* outcome(step), "TokenStoreError io");
			assert.deepStrictEqual(yield* world.sent, [REVOKE_1]);
		}),
	);

	inWorld("waits 5 seconds for that revocation, and no longer", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* world.makeSession();
			world.state.fails.write = true;
			world.state.beforeWrite = world.server.next("hang");
			const fiber = yield* Effect.forkChild(
				outcome(session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto))),
			);
			yield* until(Effect.map(world.sent, (sent) => sent.length === 1));
			yield* TestClock.adjust("5 seconds");
			assert.strictEqual(yield* Fiber.join(fiber), "TokenStoreError io");
		}),
	);

	inWorld("revokes them where it is interrupted before they are stored", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* world.makeSession();
			const holder = yield* Effect.forkChild(world.store.withLock(Effect.never));
			yield* Effect.yieldNow;
			const fiber = yield* Effect.forkChild(
				session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto)),
			);
			yield* until(Effect.sync(() => world.state.locks === 2));
			yield* Fiber.interrupt(fiber);
			yield* Fiber.interrupt(holder);
			assert.deepStrictEqual(yield* world.sent, [REVOKE_1]);
			assert.isUndefined(yield* world.stored);
		}),
	);

	inWorld("keeps them where it is interrupted while it stores them", {}, (world) =>
		Effect.gen(function* () {
			const session = yield* world.makeSession();
			const arrived = yield* Deferred.make<void>();
			const go = yield* Deferred.make<void>();
			world.state.beforeWrite = Effect.andThen(Deferred.succeed(arrived, undefined), Deferred.await(go));
			const fiber = yield* Effect.forkChild(
				session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto)),
			);
			yield* Deferred.await(arrived);
			const interrupting = yield* Effect.forkChild(Fiber.interrupt(fiber));
			yield* Effect.yieldNow;
			yield* Deferred.succeed(go, undefined);
			yield* Fiber.join(interrupting);
			assertHolds(yield* world.stored, { accessToken: access(1) });
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	inWorld(
		"stores nothing where the client's validate refuses the tokens",
		{ validate: () => Effect.fail("wrong account" as const) },
		(world) =>
			Effect.gen(function* () {
				const session = yield* world.makeSession();
				const step = session.signIn({ open: (url) => consentAt(world.server, url) }).pipe(Effect.provide(Crypto));
				assert.strictEqual(yield* outcome(step), "wrong account");
				assert.isUndefined(yield* world.stored);
				assert.deepStrictEqual(yield* world.sent, [REVOKE_1]);
			}),
	);
});
