import { once } from "node:events";
import { networkInterfaces } from "node:os";
import { assert, describe, it } from "@effect/vitest";
import type { Scope } from "effect";
import { Cause, Effect, Exit, Fiber, Option, Redacted, Scope as Scopes } from "effect";
import { SecureRandom } from "effect/crypto";
import { TestClock } from "effect/testing";
import { LastPageMillis } from "../src/node/internal/callbackServer.js";
import { LoopbackCallback } from "../src/node.js";
import * as OAuthClient from "../src/OAuthClient.js";
import { options as clientOptions, everyText, recordSpans, spanText } from "./support/client.js";
import { fakeFetch, never } from "./support/fetch.js";
import { ask, hold } from "./support/loopback.js";

const listen = (
	options?: LoopbackCallback.Options,
): Effect.Effect<LoopbackCallback.Listener, LoopbackCallback.CallbackError, Scope.Scope> =>
	LoopbackCallback.listen(options).pipe(Effect.provide(SecureRandom.layerWebCrypto));

const portOf = ({ redirectUri }: LoopbackCallback.Listener): number => Number(new URL(redirectUri).port);

/** The callback's address with `fields`, in which a name may come twice. */
const at = (listener: LoopbackCallback.Listener, fields: ReadonlyArray<readonly [string, string]>): string =>
	`${listener.redirectUri}?${new URLSearchParams(fields.map(([name, value]) => [name, value]))}`;

const good = (listener: LoopbackCallback.Listener, code = "the-code"): string =>
	at(listener, [
		["code", code],
		["state", listener.state],
	]);

/** What `code` answers, in the clear. */
const received = (listener: LoopbackCallback.Listener): Effect.Effect<string, LoopbackCallback.CallbackError> =>
	Effect.map(listener.code, Redacted.value);

/** A right callback after everything a test did still settles `code` with its own value. */
const assertStillOpen = (listener: LoopbackCallback.Listener) =>
	Effect.gen(function* () {
		assert.strictEqual((yield* ask(good(listener, "the-real-code"))).status, 200);
		assert.strictEqual(yield* received(listener), "the-real-code");
	});

describe("the address", () => {
	it.live("is a free port on 127.0.0.1 and /callback by default, with a state of its own", () =>
		Effect.gen(function* () {
			const [first, second] = [yield* listen(), yield* listen({ port: 0 })];
			for (const { redirectUri, state } of [first, second]) {
				assert.match(redirectUri, /^http:\/\/127\.0\.0\.1:[1-9]\d*\/callback$/);
				assert.match(state, /^[\w-]{43}$/);
			}
			assert.notStrictEqual(portOf(first), portOf(second));
			assert.notStrictEqual(first.state, second.state);
		}),
	);

	it.live("has the port and path that were asked for", () =>
		Effect.gen(function* () {
			const free = portOf(yield* Effect.scoped(listen()));
			const listener = yield* listen({ port: free, path: "/oauth/done" });
			assert.strictEqual(listener.redirectUri, `http://127.0.0.1:${free}/oauth/done`);
			assert.strictEqual((yield* ask(`http://127.0.0.1:${free}/callback`)).status, 404);
			yield* assertStillOpen(listener);
		}),
	);

	it.live("with a path that no redirect could come back to is a defect", () =>
		Effect.gen(function* () {
			for (const path of ["callback", "", "/a?b=c", "/a#b", "/a b", "/a/../b"]) {
				const exit = yield* Effect.exit(Effect.scoped(listen({ path })));
				assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause), path);
			}
		}),
	);

	it.live("with a port that is none is a defect", () =>
		Effect.gen(function* () {
			for (const port of [-1, 65_536, 1.5, Number.NaN]) {
				const exit = yield* Effect.exit(Effect.scoped(listen({ port })));
				assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause), String(port));
			}
		}),
	);

	it.live("on a port another program has is port_taken", () =>
		Effect.gen(function* () {
			const port = portOf(yield* listen());
			const error = yield* Effect.flip(listen({ port }));
			assert.instanceOf(error, LoopbackCallback.CallbackError);
			assert.strictEqual(error.reason, "port_taken");
			assert.include(error.message, String(port));
		}),
	);

	const outside = Object.values(networkInterfaces())
		.flatMap((addresses) => addresses ?? [])
		.find(({ family, internal }) => family === "IPv4" && !internal)?.address;

	it.live.skipIf(outside === undefined)("is not reached through the machine's other addresses", () =>
		Effect.gen(function* () {
			const listener = yield* listen();
			const url = good(listener).replace("127.0.0.1", String(outside));
			assert.isTrue(Exit.isFailure(yield* Effect.exit(ask(url))));
			yield* assertStillOpen(listener);
		}),
	);
});

describe("a callback with the right state", () => {
	it.live("settles code, the same each time it is awaited", () =>
		Effect.gen(function* () {
			const listener = yield* listen();
			const waiting = yield* Effect.forkChild(received(listener), { startImmediately: true });
			const { status, headers, body } = yield* ask(good(listener), { headers: { connection: "keep-alive" } });
			assert.strictEqual(status, 200);
			assert.include(body, "<!doctype html>");
			assert.strictEqual(headers["content-type"], "text/html; charset=utf-8");
			assert.strictEqual(headers["referrer-policy"], "no-referrer");
			assert.strictEqual(headers["cache-control"], "no-store");
			assert.strictEqual(headers["x-content-type-options"], "nosniff");
			assert.strictEqual(headers.connection, "close");
			assert.include(String(headers["content-security-policy"]), "default-src 'none'");
			assert.strictEqual(yield* Fiber.join(waiting), "the-code");
			assert.strictEqual(yield* received(listener), "the-code");
		}),
	);

	it.live("does not change what an earlier one settled", () =>
		Effect.gen(function* () {
			const listener = yield* listen();
			yield* ask(good(listener, "first"));
			yield* ask(good(listener, "second"));
			yield* ask(
				at(listener, [
					["error", "access_denied"],
					["state", listener.state],
				]),
			);
			assert.strictEqual(yield* received(listener), "first");
		}),
	);

	it.live("with no usable code and no error is answered 400 and settles nothing", () =>
		Effect.gen(function* () {
			const listener = yield* listen();
			for (const codes of [[], [""], ["a", "b"], ["a", "a"], ["a", ""]]) {
				const url = at(listener, [...codes.map((code) => ["code", code] as const), ["state", listener.state]]);
				assert.strictEqual((yield* ask(url)).status, 400, JSON.stringify(codes));
			}
			yield* assertStillOpen(listener);
		}),
	);

	it.live("and an error fails refused with the issuer's code, whatever comes with it", () =>
		Effect.gen(function* () {
			for (const extra of [[], [["code", "the-code"]]] as ReadonlyArray<ReadonlyArray<readonly [string, string]>>) {
				const listener = yield* listen();
				const { body } = yield* ask(at(listener, [["error", "access_denied"], ["state", listener.state], ...extra]));
				const error = yield* Effect.flip(listener.code);
				assert.strictEqual(error.reason, "refused");
				assert.strictEqual(error.code, "access_denied");
				assert.isFalse(Object.hasOwn(error, "error"));
				// The page does not say that it worked, and a code that comes later does not make it so.
				const after = yield* ask(good(listener));
				assert.strictEqual(after.body, body);
				assert.strictEqual((yield* Effect.flip(listener.code)).reason, "refused");
				const signedIn = yield* listen();
				assert.notStrictEqual((yield* ask(good(signedIn))).body, body);
			}
		}),
	);

	it.live("and an error that is no error code keeps none of its text", () =>
		Effect.gen(function* () {
			for (const errors of [["MARKER"], ["marker 1"], ["marker\n"], [""], ["m".repeat(65)], ["marker", "marker"]]) {
				const listener = yield* listen();
				yield* ask(at(listener, [...errors.map((error) => ["error", error] as const), ["state", listener.state]]));
				const error = yield* Effect.flip(listener.code);
				assert.strictEqual(error.reason, "refused");
				assert.isFalse("code" in error, JSON.stringify(errors));
				assert.notMatch(everyText(error).replaceAll(import.meta.filename, ""), /marker|m{65}/i);
			}
		}),
	);
});

describe("the issuer in a callback", () => {
	const ISSUER = "https://issuer.example.com";
	const OTHER = "https://other.example.com";
	type Fields = ReadonlyArray<readonly [string, string]>;
	const CODE: Fields = [["code", "the-code"]];
	const ERROR: Fields = [["error", "access_denied"]];
	const mismatches: ReadonlyArray<readonly [what: string, iss: ReadonlyArray<string>, required: boolean]> = [
		["is another one", [OTHER], false],
		["is another one, where it is required", [OTHER], true],
		["has a slash more", [`${ISSUER}/`], false],
		["differs in case", ["https://ISSUER.example.com"], false],
		["is empty", [""], false],
		["is there twice", [ISSUER, ISSUER], false],
		["is there twice, the right one first", [ISSUER, OTHER], true],
		["is missing where it is required", [], true],
	];
	for (const [kind, fields] of [
		["code", CODE],
		["error", ERROR],
		["neither code nor error", []],
	] as const) {
		for (const [what, iss, issuerRequired] of mismatches) {
			it.live(`with ${kind} ends the wait as issuer_mismatch when it ${what}`, () =>
				Effect.gen(function* () {
					const listener = yield* listen({ issuer: { issuer: ISSUER, issuerRequired }, page: "<p>welcome</p>" });
					const named = iss.map((value) => ["iss", value] as const);
					const { status, body } = yield* ask(at(listener, [...fields, ["state", listener.state], ...named]));
					assert.strictEqual(status, 200);
					assert.include(body, "Sign-in not completed");
					const error = yield* Effect.flip(listener.code);
					assert.deepStrictEqual(Object.keys(error).includes("code"), false);
					assert.strictEqual(error.reason, "issuer_mismatch");
					const says = ["names no issuer", "a slash at its end counts", "names an issuer more than once"][iss.length];
					assert.include(error.message, says ?? "");
					for (const text of ["example.com", "the-code", "access_denied", listener.state]) {
						assert.notInclude(everyText(error), text);
					}
					// Settled: the right one that follows changes nothing.
					yield* ask(at(listener, [...CODE, ["state", listener.state], ["iss", ISSUER]]));
					assert.strictEqual((yield* Effect.flip(listener.code)).reason, "issuer_mismatch");
				}),
			);
		}
	}

	for (const [what, options, iss] of [
		["the right one", { issuer: { issuer: ISSUER, issuerRequired: false } }, [ISSUER]],
		["the right one, where it is required", { issuer: { issuer: ISSUER, issuerRequired: true } }, [ISSUER]],
		["none, where it is not required", { issuer: { issuer: ISSUER, issuerRequired: false } }, []],
		["any, where none is expected", {}, [OTHER, OTHER]],
	] as const) {
		it.live(`is good with ${what}`, () =>
			Effect.gen(function* () {
				const named = iss.map((value) => ["iss", value] as const);
				const listener = yield* listen(options);
				yield* ask(at(listener, [...CODE, ["state", listener.state], ...named]));
				assert.strictEqual(yield* received(listener), "the-code");
				const refused = yield* listen(options);
				yield* ask(at(refused, [...ERROR, ["state", refused.state], ...named]));
				const error = yield* Effect.flip(refused.code);
				assert.deepStrictEqual([error.reason, error.code], ["refused", "access_denied"]);
			}),
		);
	}

	it("is given as the pair of both fields, and as nothing less", () => {
		const pair: OAuthClient.CallbackIssuer = { issuer: ISSUER, issuerRequired: true };
		const found = Option.some(pair);
		// None of these effects is run: `listen` is asked for its parameter's type alone.
		listen({ issuer: pair });
		// @ts-expect-error that it is required says nothing without the issuer.
		listen({ issuerRequired: true });
		// @ts-expect-error a text does not say whether a callback must name it.
		listen({ issuer: ISSUER });
		// @ts-expect-error the answer of `callbackIssuer` is an `Option` of the pair, and no options.
		listen(found);
		// @ts-expect-error spread alone it is none either.
		listen({ ...found });
		// @ts-expect-error nor beside another option, where what else a spread brings goes unseen but for `_tag`.
		listen({ ...OAuthClient.callbackIssuer({ authorizeUrl: () => "" }), timeout: "1 minute" });
		// @ts-expect-error the same through a variable, and after the other option.
		listen({ timeout: "1 minute", ...found });
		// What stays good: no option at all, options from elsewhere, and the pair beside them.
		const options: LoopbackCallback.Options = { timeout: "1 minute" };
		listen({});
		listen(options);
		listen({ ...options, issuer: pair });
	});

	it.live("is not checked where an untyped call spreads the Option of an unmarked client, which leaves no trace", () =>
		Effect.gen(function* () {
			const client = yield* OAuthClient.make(clientOptions).pipe(Effect.provide(fakeFetch(never).layer));
			const { authorizeUrl } = client;
			const foreign = (listener: LoopbackCallback.Listener) =>
				ask(at(listener, [...CODE, ["state", listener.state], ["iss", OTHER]]));
			const mistaken = yield* listen({
				...OAuthClient.callbackIssuer({ authorizeUrl }),
				timeout: "1 minute",
			} as never);
			yield* foreign(mistaken);
			assert.strictEqual(yield* received(mistaken), "the-code");

			// The control: the pair of the client itself, passed as it should be.
			const issuer = Option.getOrThrow(OAuthClient.callbackIssuer(client));
			const listener = yield* listen({ issuer, timeout: "1 minute" });
			yield* foreign(listener);
			assert.strictEqual((yield* Effect.flip(listener.code)).reason, "issuer_mismatch");
		}),
	);

	const PAIR: OAuthClient.CallbackIssuer = { issuer: ISSUER, issuerRequired: true };
	const noPair = "issuer is not the pair of a string issuer and a boolean issuerRequired";
	const nothing = "issuer is there and holds nothing: leave the key out";
	const option = "the options are an Option, or one was spread into them";
	const flag = "issuerRequired is no option of its own: it belongs inside the pair";
	for (const [what, options, says] of [
		["an Option of the pair, spread", { ...Option.some(PAIR), timeout: "1 minute" }, option],
		["an Option of the pair in place of the options", Option.some(PAIR), option],
		["an Option of nothing in place of the options", Option.none(), option],
		["issuerRequired alone", { issuerRequired: true }, flag],
		["a text, with issuerRequired beside it", { issuer: ISSUER, issuerRequired: true }, flag],
		["the pair, with issuerRequired beside it", { issuer: PAIR, issuerRequired: false }, flag],
		["a text", { issuer: ISSUER }, noPair],
		["an Option of the pair", { issuer: Option.some(PAIR) }, noPair],
		["an Option of nothing", { issuer: Option.none() }, noPair],
		["a pair without issuerRequired", { issuer: { issuer: ISSUER } }, noPair],
		["a pair whose issuer is no text", { issuer: { issuer: undefined, issuerRequired: true } }, noPair],
		["undefined, as Option.getOrUndefined answers", { issuer: undefined }, nothing],
		["null", { issuer: null }, nothing],
		["undefined, inherited by the options", Object.create({ issuer: undefined }), nothing],
		["a text, inherited by the options", Object.create({ issuer: ISSUER }), noPair],
	] as const) {
		it.live(`is a defect as ${what}`, () =>
			Effect.gen(function* () {
				const exit = yield* Effect.exit(listen(options as never));
				if (!Exit.isFailure(exit)) return assert.fail("it listened");
				assert.isFalse(Exit.hasFails(exit));
				const text = String(Cause.squash(exit.cause));
				assert.include(text, `LoopbackCallback.listen: ${says}`);
				assert.include(text, "Option.getOrThrow(OAuthClient.callbackIssuer(client))");
				assert.notInclude(text, "example.com");
			}),
		);
	}

	it.live("is checked where the options inherit it", () =>
		Effect.gen(function* () {
			const listener = yield* listen(Object.create({ issuer: PAIR }));
			yield* ask(at(listener, [...CODE, ["state", listener.state]]));
			assert.strictEqual((yield* Effect.flip(listener.code)).reason, "issuer_mismatch");
		}),
	);

	it.live("does not make a wrong state count, right or not", () =>
		Effect.gen(function* () {
			const listener = yield* listen({ issuer: { issuer: ISSUER, issuerRequired: true } });
			for (const iss of [ISSUER, OTHER]) {
				const url = at(listener, [...CODE, ["state", "another-state"], ["iss", iss]]);
				assert.strictEqual((yield* ask(url)).status, 400);
			}
			yield* ask(
				at(listener, [
					["code", "the-real-code"],
					["state", listener.state],
					["iss", ISSUER],
				]),
			);
			assert.strictEqual(yield* received(listener), "the-real-code");
		}),
	);
});

describe("any other request", () => {
	it.live("with a wrong, missing or repeated state is answered 400 and settles nothing", () =>
		Effect.gen(function* () {
			const listener = yield* listen();
			const { state } = listener;
			const swapped = `${state.startsWith("A") ? "B" : "A"}${state.slice(1)}`;
			for (const states of [[], [""], [swapped], [state.slice(0, -1)], [`${state}A`], [state, state], [state, "x"]]) {
				for (const answer of [
					["code", "stolen"],
					["error", "access_denied"],
				] as const) {
					const url = at(listener, [answer, ...states.map((value) => ["state", value] as const)]);
					assert.strictEqual((yield* ask(url)).status, 400, JSON.stringify(states));
				}
			}
			yield* assertStillOpen(listener);
		}),
	);

	it.live("with another method is answered 405, and on another path 404", () =>
		Effect.gen(function* () {
			const listener = yield* listen();
			for (const method of ["POST", "PUT", "HEAD", "OPTIONS"]) {
				const { status, headers } = yield* ask(good(listener, "stolen"), { method });
				assert.strictEqual(status, 405, method);
				assert.strictEqual(headers.allow, "GET");
			}
			const { search, origin } = new URL(good(listener, "stolen"));
			for (const path of ["/", "/callback/", "/callbacks", "/CALLBACK", "//callback", "/favicon.ico"]) {
				assert.strictEqual((yield* ask(`${origin}${path}${search}`)).status, 404, path);
			}
			assert.strictEqual((yield* ask(`${origin}/${search}`, { method: "POST" })).status, 404);
			yield* assertStillOpen(listener);
		}),
	);

	it.live("gets a page that holds nothing of it", () =>
		Effect.gen(function* () {
			const listener = yield* listen();
			const { origin } = new URL(listener.redirectUri);
			const marked = [
				["error_description", "MARKER"],
				["MARKER", "MARKER"],
			] as const;
			const { state } = listener;
			for (const [status, url, method] of [
				[404, `${origin}/MARKER?MARKER`, "GET"],
				[405, at(listener, [["state", state], ...marked]), "POST"],
				[400, at(listener, [["state", "MARKER"], ...marked]), "GET"],
				[400, at(listener, [["state", state], ...marked]), "GET"],
				[200, at(listener, [["state", state], ["code", "MARKER"], ...marked]), "GET"],
				[200, at(listener, [["state", state], ["error", "MARKER"], ...marked]), "GET"],
			] as const) {
				const answer = yield* ask(url, { method, headers: { "x-marker": "MARKER", referer: "http://MARKER/" } });
				assert.strictEqual(answer.status, status);
				const text = JSON.stringify(answer);
				assert.notInclude(text.toLowerCase(), "marker");
				assert.notInclude(text, state);
				assert.strictEqual(answer.headers["cache-control"], "no-store");
				assert.strictEqual(answer.headers["referrer-policy"], "no-referrer");
			}
		}),
	);
});

describe("the caller's page", () => {
	const page = "<!doctype html><title>Done</title><p>Signed in to <b>Example</b> &amp; ready.</p>";

	it.live("is sent as given, and only for a code", () =>
		Effect.gen(function* () {
			const listener = yield* listen({ page });
			assert.notInclude((yield* ask(listener.redirectUri)).body, "Example");
			const { body, headers } = yield* ask(good(listener));
			assert.strictEqual(body, page);
			assert.include(String(headers["content-security-policy"]), "default-src 'none'");
			const refused = yield* listen({ page });
			const { body: other } = yield* ask(
				at(refused, [
					["error", "access_denied"],
					["state", refused.state],
				]),
			);
			assert.notInclude(other, "Example");
		}),
	);
});

describe("the time limit", () => {
	it.effect("is 5 minutes from listen, whenever code is awaited", () =>
		Effect.gen(function* () {
			const listener = yield* listen();
			yield* TestClock.adjust("299 seconds");
			const waiting = yield* Effect.forkChild(Effect.flip(listener.code), { startImmediately: true });
			assert.isUndefined(waiting.pollUnsafe());
			yield* TestClock.adjust("1 second");
			assert.strictEqual((yield* Fiber.join(waiting)).reason, "timeout");
			assert.strictEqual((yield* Effect.flip(listener.code)).reason, "timeout");
		}),
	);

	it.effect("is the one asked for, and a callback after it changes nothing and is not told that it worked", () =>
		Effect.gen(function* () {
			const inTime = yield* listen({ timeout: "10 seconds" });
			const { body } = yield* ask(good(inTime));
			const late = yield* listen({ timeout: "10 seconds" });
			yield* TestClock.adjust("10 seconds");
			assert.notStrictEqual((yield* ask(good(late))).body, body);
			assert.strictEqual((yield* Effect.flip(late.code)).reason, "timeout");
			assert.strictEqual(yield* received(inTime), "the-code");
		}),
	);
});

describe("closing the scope", () => {
	it.live("frees the port while clients hold connections open", () =>
		Effect.gen(function* () {
			const scope = yield* Scopes.make();
			const listener = yield* listen().pipe(Scopes.provide(scope));
			const port = portOf(listener);
			const held = [
				yield* hold(port),
				yield* hold(port, "GET /callback?state="),
				yield* hold(port, "POST /callback HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\nhalf"),
				yield* hold(port, "GET /other HTTP/1.1\r\nHost: x\r\nConnection: keep-alive\r\n\r\n"),
			];
			for (const { socket } of held) socket.resume();
			// A whole round trip after them, so the server has all four.
			yield* ask(listener.redirectUri);
			yield* Scopes.close(scope, Exit.void);
			yield* listen({ port });
			for (const { closed, socket } of held) {
				yield* closed;
				socket.destroy();
			}
		}),
	);

	/** A page far longer than the sockets between two programs hold, asked for by a client that does not read yet. */
	const unread = Effect.gen(function* () {
		const page = "x".repeat(32 * 1024 * 1024);
		const scope = yield* Scopes.make();
		const listener = yield* listen({ page }).pipe(Scopes.provide(scope));
		const { pathname, search } = new URL(good(listener));
		const client = yield* hold(portOf(listener), `GET ${pathname}${search} HTTP/1.1\r\nHost: x\r\n\r\n`);
		assert.strictEqual(yield* received(listener), "the-code");
		// Its first bytes are here, so the server has written the page and only the reading is behind.
		yield* Effect.promise(() => once(client.socket, "readable"));
		const half = yield* hold(portOf(listener), "GET /callback?state=");
		half.socket.resume();
		// A whole round trip after it, so the server has that connection too.
		yield* ask(listener.redirectUri);
		const closing = yield* Effect.forkChild(Scopes.close(scope, Exit.void), { startImmediately: true });
		return { client, closing, half, page, port: portOf(listener) };
	});

	it.live("lets the page of the callback that settled code arrive whole", () =>
		Effect.gen(function* () {
			const { client, closing, page } = yield* unread.pipe(Effect.provideService(LastPageMillis, 600_000));
			let length = 0;
			let head = "";
			client.socket.on("data", (chunk: Buffer) => {
				if (length === 0) head = chunk.toString("latin1").split("\r\n\r\n")[0] ?? "";
				length += chunk.length;
			});
			client.socket.resume();
			yield* client.closed;
			yield* Fiber.join(closing);
			client.socket.destroy();
			assert.strictEqual(length - head.length - 4, page.length);
		}),
	);

	it.live("waits for that page alone: the port is free and the other connections are gone", () =>
		Effect.gen(function* () {
			const { client, closing, half, port } = yield* unread.pipe(Effect.provideService(LastPageMillis, 600_000));
			const next = yield* listen({ port });
			yield* half.closed;
			// A round trip, in which a close that waited for the half request too would have ended.
			yield* ask(next.redirectUri);
			assert.isUndefined(closing.pollUnsafe());
			client.socket.destroy();
			yield* Fiber.join(closing);
		}),
	);

	it.live("gives up a client that never reads the page", () =>
		Effect.gen(function* () {
			const { client, closing } = yield* unread;
			yield* Fiber.join(closing);
			client.socket.destroy();
		}),
	);

	it.live("ends the wait for a code that never came", () =>
		Effect.gen(function* () {
			const scope = yield* Scopes.make();
			const listener = yield* listen().pipe(Scopes.provide(scope));
			const waiting = yield* Effect.forkChild(Effect.exit(listener.code), { startImmediately: true });
			yield* Scopes.close(scope, Exit.void);
			const exit = yield* Fiber.join(waiting);
			assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause));
		}),
	);
});

describe("spans", () => {
	it.live("hold no state, no code and no text of a request", () =>
		Effect.gen(function* () {
			const states: Array<string> = [];
			const { spans } = yield* recordSpans(
				Effect.gen(function* () {
					for (const answer of [
						["code", "MARKER"],
						["error", "MARKER"],
					] as const) {
						const listener = yield* listen();
						states.push(listener.state);
						yield* ask(at(listener, [answer, ["state", listener.state]]));
						yield* Effect.exit(listener.code);
					}
				}).pipe(Effect.scoped),
			).pipe(Effect.tap(({ exit }) => exit));
			assert.deepStrictEqual(
				spans.map(({ name }) => name),
				[
					"effected.oauth.LoopbackCallback.listen",
					"effected.oauth.LoopbackCallback.code",
					"effected.oauth.LoopbackCallback.listen",
					"effected.oauth.LoopbackCallback.code",
				],
			);
			for (const span of spans) {
				assert.strictEqual(span.status._tag, "Ended");
				for (const text of ["MARKER", ...states]) assert.notInclude(spanText(span), text);
			}
		}),
	);
});
