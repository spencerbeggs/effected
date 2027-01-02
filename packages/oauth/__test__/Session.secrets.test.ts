// No token, code, verifier or state in anything a whole life of a session can be read by.
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Logger, Redacted, References } from "effect";
import { Session, TokenStore } from "../src/node.js";
import type * as TokenSet from "../src/TokenSet.js";
import { everyText, recordSpans, spanText } from "./support/client.js";
import { anHourLater, consentAt, faulty, makeWorld } from "./support/session.js";
import { Crypto, DIRECTORY, makeMachine } from "./support/store.js";

/** Signs in, refreshes, fails in each way that a session tells apart, and signs out, over a store in a file. */
const wholeLife = Effect.gen(function* () {
	const world = yield* makeWorld();
	const machine = yield* makeMachine();
	const { store, state } = faulty(yield* machine.store("layerFile"));
	const provided = Effect.provideService(TokenStore.TokenStore, store);
	const session = yield* Session.make({ client: world.client }).pipe(provided);
	const picky = yield* Session.make({
		client: yield* world.clientWith({ validate: () => Effect.fail("wrong account") }),
	}).pipe(provided);

	const secrets = new Set<string>();
	const modes = new Set<number>();
	const open = (url: string) => {
		secrets.add(new URL(url).searchParams.get("state") ?? "");
		return consentAt(world.server, url);
	};
	const signIn = session.signIn({ open }).pipe(Effect.provide(Crypto));
	const exits: Array<unknown> = [];
	/** Runs one step, and looks at every file it left. */
	const step = <E>(effect: Effect.Effect<Redacted.Redacted<string> | TokenSet.TokenSet | void, E>) =>
		Effect.gen(function* () {
			exits.push(yield* Effect.exit(effect));
			for (const name of yield* machine.disk.fileSystem.readDirectory(DIRECTORY)) {
				modes.add(yield* machine.modeOf(`${DIRECTORY}/${name}`));
			}
		});

	yield* step(signIn);
	yield* step(session.accessToken);
	yield* anHourLater;
	yield* step(session.accessToken);
	yield* step(session.replaceToken(Redacted.make("test-access-token-2")));
	yield* anHourLater;
	yield* world.server.next("offline");
	yield* step(session.accessToken);
	world.hooks.afterRequest = Effect.sync(() => {
		state.fails.write = true;
	});
	yield* step(session.accessToken);
	world.hooks.afterRequest = Effect.void;
	state.fails.write = false;
	yield* step(session.accessToken);
	yield* anHourLater;
	yield* world.server.next("drop_answer");
	yield* step(session.accessToken);
	yield* step(session.accessToken);
	yield* step(signIn);
	yield* anHourLater;
	yield* step(picky.accessToken);
	state.fails.write = true;
	yield* step(signIn);
	state.fails.write = false;
	yield* step(signIn);
	yield* world.server.next("refuse");
	yield* step(session.signOut);
	yield* step(session.accessToken);

	for (const { form } of yield* world.server.requests) {
		for (const name of ["code", "code_verifier", "refresh_token", "token"]) {
			if (typeof form[name] === "string") secrets.add(form[name]);
		}
	}
	return { exits, modes, secrets };
});

const assertHidden = (text: string, secrets: ReadonlySet<string>, where: string) => {
	// By their common beginnings as well, for the tokens that were never sent back.
	for (const secret of [...secrets, "test-access-token", "test-refresh-token", "test-code"]) {
		assert.isFalse(text.includes(secret), `${where} holds ${secret}`);
	}
};

describe("a whole life of a session", () => {
	it.effect("shows no secret in what its steps end with, in a span, a log line or a file others can read", () => {
		const logged: Array<string> = [];
		const capture = Logger.make(({ message, cause }) => {
			logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
		});
		return Effect.gen(function* () {
			yield* Effect.logTrace("control line");
			const { exit, spans } = yield* recordSpans(wholeLife);
			if (exit._tag === "Failure") return assert.fail(Cause.pretty(exit.cause));
			const { exits, modes, secrets } = exit.value;
			// Codes, verifiers, states and refresh tokens, each found where it was sent: the search has something to find.
			assert.isAtLeast(secrets.size, 16);
			assert.isFalse(secrets.has(""));
			assert.deepStrictEqual([...modes], [0o600]);

			const shown = exits.map(everyText);
			for (const said of ["not_sent", "no_answer", "in_doubt", "none", "wrong account", "the disk is full", "revoke"]) {
				assert.isTrue(
					shown.some((text) => text.includes(said)),
					`no step ended with ${said}`,
				);
			}
			for (const text of shown) assertHidden(text, secrets, "an end");

			// Whole names, since the span of `replaceToken` is called `refused`.
			for (const name of [
				"effected.oauth.Session.signIn",
				"effected.oauth.Session.accessToken",
				"effected.oauth.Session.refused",
				"effected.oauth.Session.signOut",
			]) {
				assert.isTrue(
					spans.some((span) => span.name === name),
					name,
				);
			}
			for (const span of spans) assertHidden(spanText(span), secrets, span.name);
			assert.include(logged.join("\n"), "control line");
			assertHidden(logged.join("\n"), secrets, "the log");
		}).pipe(Effect.provide(Logger.layer([capture])), Effect.provideService(References.MinimumLogLevel, "All"));
	});
});
