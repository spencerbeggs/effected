import { assert, describe, it } from "@effect/vitest";
import { Clock, Effect, Exit, Fiber, Layer, Redacted } from "effect";
import { Digest, SecureRandom, WebCrypto } from "effect/crypto";
import { HttpBody, HttpClient, HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import type { OAuthExpired, OAuthRequestFailed } from "../src/index.js";
import { OAuthClient, Pkce, TokenSet } from "../src/index.js";
import type { TestAuthBehaviour, TestAuthRequest } from "../src/testing.js";
import { TestAuthServer } from "../src/testing.js";
import { CLIENT_ID, REDIRECT_URI, RESOURCE } from "./support/client.js";
import { gate } from "./support/fetch.js";

const Crypto = Layer.merge(Digest.layerWebCrypto, SecureRandom.layerWebCrypto);

/** The real client, its endpoints read from the server's own metadata. */
const clientOf = (server: TestAuthServer, clientId: string = CLIENT_ID) =>
	OAuthClient.make({
		issuer: server.issuer,
		clientId,
		scopes: ["read", "offline_access"],
		resource: RESOURCE,
	}).pipe(Effect.provide(server.layer));

/** A person's consent, and what the exchange of its code needs. */
const consent = (server: TestAuthServer, client: OAuthClient) =>
	Effect.gen(function* () {
		const { verifier, challenge } = yield* Pkce.make;
		const { code } = yield* server.authorize(
			client.authorizeUrl({ challenge, state: "the-state", redirectUri: REDIRECT_URI }),
		);
		return { code: Redacted.make(code), verifier, redirectUri: REDIRECT_URI };
	}).pipe(Effect.provide(Crypto));

const signIn = (server: TestAuthServer) =>
	Effect.gen(function* () {
		const client = yield* clientOf(server);
		return { client, tokens: yield* client.exchange(yield* consent(server, client)) };
	});

const refreshTokenOf = ({ refreshToken }: TokenSet): string => {
	assert.isDefined(refreshToken);
	return Redacted.value(refreshToken);
};

/** A set that holds `token` as its only refresh token. */
const holding = (token: string) =>
	TokenSet.make({ accessToken: Redacted.make("test-other"), refreshToken: Redacted.make(token) });

const operations = (server: TestAuthServer) =>
	Effect.map(server.requests, (requests) => requests.map(({ operation }) => operation));

/** What a failed step says, its message aside. */
const facts = (error: OAuthExpired | OAuthRequestFailed) =>
	error._tag === "OAuthExpired"
		? "expired"
		: [error.reason, error.status, error.error].filter((fact) => fact !== undefined).join(" ");

const failureOf = <A, R>(step: Effect.Effect<A, OAuthExpired | OAuthRequestFailed, R>) =>
	Effect.map(Effect.flip(step), facts);

const ENDPOINT = { token: "https://issuer.example.com/oauth/token", revoke: "https://issuer.example.com/oauth/revoke" };

/** What the server answers to a request the real client would not send. */
const answerTo = (server: TestAuthServer, request: HttpClientRequest.HttpClientRequest) =>
	HttpClient.execute(request).pipe(
		Effect.flatMap((response) => Effect.all([Effect.succeed(response.status), response.json])),
		Effect.provide(server.layer),
	);

const refreshForm = (token: string) => ({ client_id: CLIENT_ID, grant_type: "refresh_token", refresh_token: token });

const FORM = "application/x-www-form-urlencoded";

/** Waits until `count` requests have arrived. */
const arrived = (server: TestAuthServer, count: number): Effect.Effect<void> =>
	Effect.flatMap(server.requests, (requests) =>
		requests.length >= count ? Effect.void : Effect.andThen(Effect.yieldNow, arrived(server, count)),
	);

/** Runs a step to its end, past the client's time limit where it waits that long. */
const pastLimit = <A, E, R>(step: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const fiber = yield* Effect.forkChild(step);
		yield* TestClock.adjust("30 seconds");
		return yield* Fiber.join(fiber);
	});

describe("TestAuthServer", () => {
	it.effect("signs a person in through the metadata, the browser's address and the code", () =>
		Effect.gen(function* () {
			const server = TestAuthServer.make();
			const client = yield* clientOf(server);
			const { verifier, challenge } = yield* Pkce.make;
			const url = client.authorizeUrl({ challenge, state: "the-state", redirectUri: REDIRECT_URI });
			const { code, state } = yield* server.authorize(url);
			assert.strictEqual(state, "the-state");
			assert.match(code, /^test-code-/);

			const tokens = yield* client.exchange({ code: Redacted.make(code), verifier, redirectUri: REDIRECT_URI });
			assert.match(Redacted.value(tokens.accessToken), /^test-access-token-/);
			assert.match(refreshTokenOf(tokens), /^test-refresh-token-/);
			assert.strictEqual(tokens.scope, "read offline_access");
			assert.strictEqual(tokens.expiresAt, 3_600_000);
			assert.deepStrictEqual(yield* server.requests, [
				{
					operation: "exchange",
					form: {
						client_id: CLIENT_ID,
						grant_type: "authorization_code",
						code,
						redirect_uri: REDIRECT_URI,
						code_verifier: Redacted.value(verifier),
						resource: RESOURCE,
					},
				},
			]);
			assert.isFalse(yield* server.signInEnded);
		}).pipe(Effect.provide(Crypto)),
	);

	it.effect("answers both metadata addresses, and nothing else but its endpoints", () =>
		Effect.gen(function* () {
			const server = TestAuthServer.make();
			const get = (path: string) =>
				HttpClient.get(`${server.issuer}${path}`).pipe(
					Effect.flatMap((response) => Effect.all([Effect.succeed(response.status), response.text])),
					Effect.provide(server.layer),
				);
			const [status, text] = yield* get("/.well-known/oauth-authorization-server");
			assert.strictEqual(status, 200);
			assert.strictEqual(JSON.parse(text).issuer, server.issuer);
			assert.deepStrictEqual(yield* get("/.well-known/openid-configuration"), [status, text]);
			for (const path of ["/", "/.well-known/jwks.json", "/oauth/token/"]) {
				assert.strictEqual((yield* get(path))[0], 404, path);
			}
		}),
	);

	describe("a request that is no proper grant", () => {
		const secret = "test-refresh-token-1";
		const post = HttpClientRequest.post(ENDPOINT.token);
		const form = refreshForm(secret);
		const json = JSON.stringify(form);
		const stream = new ReadableStream<Uint8Array>();
		const codeless = {
			client_id: CLIENT_ID,
			grant_type: "authorization_code",
			redirect_uri: REDIRECT_URI,
			code_verifier: "a".repeat(43),
		};
		const cases: ReadonlyArray<{
			readonly what: string;
			readonly request: HttpClientRequest.HttpClientRequest;
			readonly error?: string;
			readonly recorded: TestAuthRequest;
		}> = [
			{
				what: "another grant type",
				request: HttpClientRequest.bodyUrlParams(post, { ...form, grant_type: "password" }),
				error: "unsupported_grant_type",
				recorded: { operation: "unknown", form: { ...form, grant_type: "password" } },
			},
			{
				what: "no grant type",
				request: HttpClientRequest.bodyUrlParams(post, { refresh_token: secret }),
				recorded: { operation: "unknown", form: { refresh_token: secret } },
			},
			{ what: "no body", request: post, recorded: { operation: "unknown", form: {} } },
			{
				what: "a JSON body",
				request: HttpClientRequest.bodyJsonUnsafe(post, form),
				recorded: { operation: "unknown", form: {}, unreadable: json },
			},
			{
				what: "a form sent as text/plain",
				request: HttpClientRequest.bodyText(post, "grant_type=refresh_token", "text/plain"),
				recorded: { operation: "unknown", form: {}, unreadable: "grant_type=refresh_token" },
			},
			{
				what: "a body that is not text",
				request: HttpClientRequest.setBody(post, HttpBody.raw(stream, { contentType: FORM })),
				recorded: { operation: "unknown", form: {}, unreadable: "<Raw>" },
			},
			{
				what: "the token in the query",
				request: HttpClientRequest.bodyUrlParams(HttpClientRequest.post(`${ENDPOINT.token}?refresh_token=${secret}`), {
					client_id: CLIENT_ID,
					grant_type: "refresh_token",
				}),
				recorded: { operation: "refresh", form },
			},
			{
				what: "a query beside a whole form",
				request: HttpClientRequest.bodyUrlParams(HttpClientRequest.post(`${ENDPOINT.token}?trace=1`), form),
				recorded: { operation: "refresh", form: { trace: "1", ...form } },
			},
			{
				what: "a field sent twice",
				request: HttpClientRequest.bodyUrlParams(post, [...Object.entries(form), ["refresh_token", secret]]),
				recorded: { operation: "refresh", form: { ...form, refresh_token: [secret, secret] } },
			},
			{
				what: "GET",
				request: HttpClientRequest.get(ENDPOINT.token, { urlParams: form }),
				recorded: { operation: "refresh", form },
			},
			{
				what: "PUT of a whole form",
				request: HttpClientRequest.bodyUrlParams(HttpClientRequest.put(ENDPOINT.token), form),
				recorded: { operation: "refresh", form },
			},
			{
				what: "a refresh with no refresh_token",
				request: HttpClientRequest.bodyUrlParams(post, { client_id: CLIENT_ID, grant_type: "refresh_token" }),
				recorded: { operation: "refresh", form: { client_id: CLIENT_ID, grant_type: "refresh_token" } },
			},
			{
				what: "a refresh with an empty refresh_token",
				request: HttpClientRequest.bodyUrlParams(post, { ...form, refresh_token: "" }),
				recorded: { operation: "refresh", form: { ...form, refresh_token: "" } },
			},
			{
				what: "an exchange with no code",
				request: HttpClientRequest.bodyUrlParams(post, codeless),
				recorded: { operation: "exchange", form: codeless },
			},
			{
				what: "a revocation with no token",
				request: HttpClientRequest.bodyUrlParams(HttpClientRequest.post(ENDPOINT.revoke), { client_id: CLIENT_ID }),
				recorded: { operation: "revoke", form: { client_id: CLIENT_ID } },
			},
			{
				what: "a revocation in JSON",
				request: HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(ENDPOINT.revoke), { token: secret }),
				recorded: { operation: "revoke", form: {}, unreadable: JSON.stringify({ token: secret }) },
			},
		];
		for (const { what, request, error = "invalid_request", recorded } of cases) {
			it.effect(`${what}: is refused, recorded and answered as next says, and spends nothing`, () =>
				Effect.gen(function* () {
					const server = TestAuthServer.make();
					const { client, tokens } = yield* signIn(server);
					assert.strictEqual(refreshTokenOf(tokens), secret);
					assert.deepStrictEqual(yield* answerTo(server, request), [400, { error }]);
					assert.deepStrictEqual((yield* server.requests).slice(1), [recorded]);
					yield* server.next("refuse");
					assert.deepStrictEqual(yield* answerTo(server, request), [401, { error: "invalid_client" }]);
					assert.lengthOf(yield* server.requests, 3);
					yield* client.refresh({ tokens });
				}),
			);
		}

		it.effect("a content type with a charset, in any case, is still a form", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				yield* signIn(server);
				const body = new URLSearchParams(form).toString();
				const request = HttpClientRequest.bodyText(post, body, "Application/X-WWW-Form-Urlencoded; charset=utf-8");
				assert.strictEqual((yield* answerTo(server, request))[0], 200);
			}),
		);
	});

	it.effect("gives each code and token once, to every sign-in", () =>
		Effect.gen(function* () {
			const server = TestAuthServer.make();
			const first = yield* signIn(server);
			const second = yield* signIn(server);
			const next = yield* second.client.refresh({ tokens: second.tokens });
			const values = [first.tokens, second.tokens, next].flatMap((tokens) => [
				Redacted.value(tokens.accessToken),
				refreshTokenOf(tokens),
			]);
			assert.lengthOf(new Set(values), 6);
			const codes = (yield* server.requests).flatMap(({ form }) => form.code ?? []);
			assert.lengthOf(new Set(codes), 2);
		}),
	);

	describe("a code", () => {
		const wrong = {
			"another verifier": { verifier: Redacted.make("another-verifier".padEnd(43, "-")) },
			"another redirect_uri": { redirectUri: "http://127.0.0.1:50999/callback" },
			"a code nobody was given": { code: Redacted.make("test-code-nobody") },
		};
		for (const [what, over] of Object.entries(wrong)) {
			it.effect(`is refused with ${what}, and still good after`, () =>
				Effect.gen(function* () {
					const server = TestAuthServer.make();
					const client = yield* clientOf(server);
					const request = yield* consent(server, client);
					assert.strictEqual(yield* failureOf(client.exchange({ ...request, ...over })), "refused 400 invalid_grant");
					yield* client.exchange(request);
				}),
			);
		}

		it.effect("is refused to another client, and still good after", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const client = yield* clientOf(server);
				const other = yield* clientOf(server, "another-client");
				const request = yield* consent(server, client);
				assert.strictEqual(yield* failureOf(other.exchange(request)), "refused 400 invalid_grant");
				yield* client.exchange(request);
			}),
		);

		it.effect("is good once, and a second use ends the sign-in it began", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const client = yield* clientOf(server);
				const request = yield* consent(server, client);
				const tokens = yield* client.exchange(request);
				assert.strictEqual(yield* failureOf(client.exchange(request)), "refused 400 invalid_grant");
				assert.isTrue(yield* server.signInEnded);
				assert.strictEqual(yield* failureOf(client.refresh({ tokens })), "expired");
			}),
		);
	});

	it.effect("exchanges one code for one of two fibers, and the other is a second use", () =>
		Effect.gen(function* () {
			const server = TestAuthServer.make();
			const client = yield* clientOf(server);
			const exchange = Effect.exit(client.exchange(yield* consent(server, client)));
			const exits = yield* Effect.all([exchange, exchange], { concurrency: "unbounded" });
			assert.lengthOf(exits.filter(Exit.isSuccess), 1);
			assert.deepStrictEqual(yield* operations(server), ["exchange", "exchange"]);
			assert.isTrue(yield* server.signInEnded);
		}),
	);

	describe("a verifier", () => {
		/** Exchanges a code whose challenge does belong to `verifier`. */
		const exchangeWith = (verifier: string, challenge?: string) =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const client = yield* clientOf(server);
				const secret = Redacted.make(verifier);
				const { code } = yield* server.authorize(
					client.authorizeUrl({
						challenge: challenge ?? (yield* Pkce.challengeOf(secret)),
						state: "the-state",
						redirectUri: REDIRECT_URI,
					}),
				);
				return yield* client.exchange({ code: Redacted.make(code), verifier: secret, redirectUri: REDIRECT_URI });
			}).pipe(Effect.provide(Crypto));

		it.effect("is checked as RFC 7636 appendix B does", () =>
			exchangeWith("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"),
		);

		for (const good of ["a".repeat(43), "a".repeat(128), "-._~".padEnd(43, "A0")]) {
			it.effect(`of ${good.length} characters from ${good.slice(0, 4)} is accepted`, () => exchangeWith(good));
		}

		const bad = {
			"42 characters": "a".repeat(42),
			"129 characters": "a".repeat(129),
			"a forbidden character": "+".padEnd(43, "a"),
			"a line end after it": `${"a".repeat(43)}\n`,
		};
		for (const [what, verifier] of Object.entries(bad)) {
			it.effect(`of ${what} is refused though the challenge is its own`, () =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(exchangeWith(verifier));
					assert.strictEqual(error._tag, "OAuthRequestFailed");
					assert.strictEqual(facts(error as OAuthRequestFailed), "refused 400 invalid_request");
				}),
			);
		}
	});

	describe("a caller that is interrupted after its request arrived", () => {
		for (const behaviour of [undefined, "drop_answer"] as const) {
			it.effect(`has its code spent (${behaviour ?? "a normal answer"})`, () =>
				Effect.gen(function* () {
					const server = TestAuthServer.make();
					const client = yield* clientOf(server);
					const request = yield* consent(server, client);
					if (behaviour !== undefined) yield* server.next(behaviour);
					// Holds the server at its digest, with the request arrived and its code not yet marked.
					const digest = gate();
					const subtle: Pick<typeof globalThis.crypto.subtle, "digest"> = {
						digest: (algorithm, data) => digest.promise.then(() => globalThis.crypto.subtle.digest(algorithm, data)),
					};
					const held = { subtle } as typeof globalThis.crypto;
					const caller = yield* client
						.exchange(request)
						.pipe(Effect.provideService(WebCrypto.WebCrypto, held), Effect.forkChild);
					yield* arrived(server, 1);
					const interrupt = yield* Effect.forkChild(Fiber.interrupt(caller), { startImmediately: true });
					digest.open();
					yield* Fiber.join(interrupt);
					assert.isTrue(Exit.hasInterrupts(yield* Fiber.await(caller)));

					assert.strictEqual(yield* failureOf(client.exchange(request)), "refused 400 invalid_grant");
					assert.isTrue(yield* server.signInEnded);
				}),
			);

			it.effect(`has its refresh token spent (${behaviour ?? "a normal answer"})`, () =>
				Effect.gen(function* () {
					const server = TestAuthServer.make();
					const { client, tokens } = yield* signIn(server);
					if (behaviour !== undefined) yield* server.next(behaviour);
					// The raw layer, since the client's own refresh cannot be interrupted.
					const caller = yield* answerTo(
						server,
						HttpClientRequest.bodyUrlParams(
							HttpClientRequest.post(ENDPOINT.token),
							refreshForm(refreshTokenOf(tokens)),
						),
					).pipe(Effect.andThen(Effect.never), Effect.forkChild);
					yield* arrived(server, 2);
					yield* Fiber.interrupt(caller);
					assert.strictEqual(yield* failureOf(client.refresh({ tokens })), "expired");
					assert.isTrue(yield* server.signInEnded);
				}),
			);
		}

		it.effect("can be interrupted while the server hangs, with nothing spent", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const client = yield* clientOf(server);
				const request = yield* consent(server, client);
				yield* server.next("hang");
				const caller = yield* Effect.forkChild(client.exchange(request));
				yield* arrived(server, 1);
				yield* Fiber.interrupt(caller);
				yield* client.exchange(request);
			}),
		);
	});

	describe("a refresh", () => {
		it.effect("answers new tokens, whose refresh token is good in its turn", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const { client, tokens } = yield* signIn(server);
				const second = yield* client.refresh({ tokens });
				const third = yield* client.refresh({ tokens: second });
				assert.notStrictEqual(refreshTokenOf(second), refreshTokenOf(tokens));
				assert.strictEqual(second.scope, "read offline_access");
				assert.isFalse(yield* server.signInEnded);
				const sent = (yield* server.requests).flatMap(({ form }) => form.refresh_token ?? []);
				assert.deepStrictEqual(sent, [refreshTokenOf(tokens), refreshTokenOf(second)]);
				assert.notInclude(sent, refreshTokenOf(third));
			}),
		);

		it.effect("with a token used before ends the whole sign-in, and no other", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const other = yield* signIn(server);
				const { client, tokens } = yield* signIn(server);
				const next = yield* client.refresh({ tokens });
				assert.isFalse(yield* server.signInEnded);
				assert.strictEqual(yield* failureOf(client.refresh({ tokens })), "expired");
				assert.isTrue(yield* server.signInEnded);
				// The token that was never used is gone with it.
				assert.strictEqual(yield* failureOf(client.refresh({ tokens: next })), "expired");
				yield* other.client.refresh({ tokens: other.tokens });
			}),
		);

		it.effect("with a token used before works once more within grace", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make({ grace: "30 seconds" });
				const { client, tokens } = yield* signIn(server);
				yield* TestClock.adjust("1 hour");
				const lost = yield* client.refresh({ tokens });
				yield* TestClock.adjust(29_999);
				const resent = yield* client.refresh({ tokens });
				assert.notStrictEqual(refreshTokenOf(resent), refreshTokenOf(lost));
				assert.isFalse(yield* server.signInEnded);
				const next = yield* client.refresh({ tokens: resent });
				// The third use, still within the time.
				assert.strictEqual(yield* failureOf(client.refresh({ tokens })), "expired");
				assert.isTrue(yield* server.signInEnded);
				assert.strictEqual(yield* failureOf(client.refresh({ tokens: next })), "expired");
			}),
		);

		it.effect("with a token used before ends the sign-in once grace has passed", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make({ grace: "30 seconds" });
				const { client, tokens } = yield* signIn(server);
				yield* TestClock.adjust("1 hour");
				yield* client.refresh({ tokens });
				yield* TestClock.adjust(30_000);
				assert.strictEqual(yield* failureOf(client.refresh({ tokens })), "expired");
				assert.isTrue(yield* server.signInEnded);
			}),
		);

		it.effect("with another client's token is refused and changes nothing", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const { client, tokens } = yield* signIn(server);
				const other = yield* clientOf(server, "another-client");
				assert.strictEqual(yield* failureOf(other.refresh({ tokens })), "expired");
				const next = yield* client.refresh({ tokens });
				// Nor does another client's use of a spent token end the sign-in.
				assert.strictEqual(yield* failureOf(other.refresh({ tokens })), "expired");
				yield* client.refresh({ tokens: next });
				assert.isFalse(yield* server.signInEnded);
			}),
		);

		it.effect("with a token nobody was given is refused and ends nothing", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const { client } = yield* signIn(server);
				assert.strictEqual(yield* failureOf(client.refresh({ tokens: holding("test-nobody") })), "expired");
				assert.isFalse(yield* server.signInEnded);
			}),
		);

		it.effect("from two fibers at once is a first use and a second one", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const { client, tokens } = yield* signIn(server);
				const refresh = Effect.exit(client.refresh({ tokens }));
				const exits = yield* Effect.all([refresh, refresh], { concurrency: "unbounded" });
				assert.lengthOf(exits.filter(Exit.isSuccess), 1);
				assert.deepStrictEqual(yield* operations(server), ["exchange", "refresh", "refresh"]);
				assert.isTrue(yield* server.signInEnded);
			}),
		);
	});

	it.effect("says how long an access token lasts, by the clock", () =>
		Effect.gen(function* () {
			const server = TestAuthServer.make({ expiresIn: 120 });
			yield* TestClock.adjust("1 hour");
			const { tokens } = yield* signIn(server);
			assert.isFalse(TokenSet.isExpired(tokens, yield* Clock.currentTimeMillis));
			yield* TestClock.adjust("1 minute");
			assert.isTrue(TokenSet.isExpired(tokens, yield* Clock.currentTimeMillis));
		}),
	);

	describe("a revocation", () => {
		it.effect("ends the sign-in, which is not the server ending it", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const { client, tokens } = yield* signIn(server);
				const next = yield* client.refresh({ tokens });
				yield* client.revoke({ tokens: next });
				assert.strictEqual(yield* failureOf(client.refresh({ tokens: next })), "expired");
				// A token spent before the sign-in was over is no theft after it.
				assert.strictEqual(yield* failureOf(client.refresh({ tokens })), "expired");
				assert.isFalse(yield* server.signInEnded);
				assert.deepStrictEqual((yield* server.requests)[2], {
					operation: "revoke",
					form: { client_id: CLIENT_ID, token: refreshTokenOf(next), token_type_hint: "refresh_token" },
				});
			}),
		);

		it.effect("of another client's token is refused and changes nothing", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const { client, tokens } = yield* signIn(server);
				const other = yield* clientOf(server, "another-client");
				assert.strictEqual(yield* failureOf(other.revoke({ tokens })), "refused 400 unauthorized_client");
				yield* client.refresh({ tokens });
			}),
		);

		it.effect("of an unknown token or an access token succeeds and changes nothing", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const { client, tokens } = yield* signIn(server);
				yield* client.revoke({ tokens: holding("test-nobody") });
				yield* client.revoke({ tokens: TokenSet.make({ accessToken: tokens.accessToken }) });
				yield* client.refresh({ tokens });
			}),
		);
	});

	describe("next", () => {
		const cases: ReadonlyArray<{
			readonly behaviour: TestAuthBehaviour;
			readonly says: string;
			readonly counted: boolean;
			readonly acted: boolean;
		}> = [
			{ behaviour: "hang", says: "no_answer", counted: true, acted: false },
			{ behaviour: "html", says: "unreadable_answer 200", counted: true, acted: false },
			{ behaviour: "refuse", says: "refused 401 invalid_client", counted: true, acted: false },
			{ behaviour: "drop_answer", says: "no_answer", counted: true, acted: true },
			{ behaviour: "offline", says: "not_sent", counted: false, acted: false },
			{ behaviour: { status: 502, body: "<h1>Bad gateway</h1>" }, says: "refused 502", counted: true, acted: false },
			{
				behaviour: { status: 400, body: '{"error":"invalid_request"}' },
				says: "refused 400 invalid_request",
				counted: true,
				acted: false,
			},
		];
		for (const { behaviour, says, counted, acted } of cases) {
			const name = typeof behaviour === "string" ? behaviour : `status ${behaviour.status}`;

			it.effect(`${name}: one refresh ends as ${says}, and the next is answered normally`, () =>
				Effect.gen(function* () {
					const server = TestAuthServer.make();
					const { client, tokens } = yield* signIn(server);
					yield* server.next(behaviour);
					// The metadata is read again here, and is not what the behaviour is for.
					yield* clientOf(server);
					assert.strictEqual(yield* pastLimit(failureOf(client.refresh({ tokens }))), says);
					assert.deepStrictEqual(yield* operations(server), counted ? ["exchange", "refresh"] : ["exchange"]);
					assert.isFalse(yield* server.signInEnded);

					const again = client.refresh({ tokens });
					if (acted) assert.strictEqual(yield* failureOf(again), "expired");
					else yield* again;
					assert.strictEqual(yield* server.signInEnded, acted);
				}),
			);

			it.effect(
				`${name}: one revocation ${behaviour === "html" ? "succeeds" : "fails"} for the client and ${acted ? "ends" : "leaves"} the sign-in`,
				() =>
					Effect.gen(function* () {
						const server = TestAuthServer.make();
						const { client, tokens } = yield* signIn(server);
						yield* server.next(behaviour);
						const exit = yield* pastLimit(Effect.exit(client.revoke({ tokens })));
						// A revocation needs no body, so 200 with a page is a success to the client.
						assert.strictEqual(Exit.isSuccess(exit), behaviour === "html");
						const refreshed = yield* Effect.exit(client.refresh({ tokens }));
						assert.strictEqual(Exit.isSuccess(refreshed), !acted);
					}),
			);
		}

		it.effect("drop_answer spends the code of an exchange", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const client = yield* clientOf(server);
				const request = yield* consent(server, client);
				yield* server.next("drop_answer");
				assert.strictEqual(yield* failureOf(client.exchange(request)), "no_answer");
				assert.strictEqual(yield* failureOf(client.exchange(request)), "refused 400 invalid_grant");
			}),
		);

		it.effect("queues what it is given, for one request each", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				const { client, tokens } = yield* signIn(server);
				yield* server.next("offline");
				yield* server.next("refuse");
				const refresh = client.refresh({ tokens });
				assert.strictEqual(yield* failureOf(refresh), "not_sent");
				assert.strictEqual(yield* failureOf(refresh), "refused 401 invalid_client");
				yield* refresh;
			}),
		);

		it.effect("dies at once of an answer that cannot be made", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make();
				for (const behaviour of [
					{ status: 99, body: "" },
					{ status: 204, body: "text" },
				]) {
					assert.isTrue(Exit.hasDies(yield* Effect.exit(server.next(behaviour))));
				}
				yield* server.next({ status: 204, body: "" });
			}),
		);
	});

	describe("authorize", () => {
		const wrong: ReadonlyArray<readonly [what: string, change: (url: URL) => void, says: string]> = [
			["another address", (url) => (url.pathname = "/elsewhere"), "address"],
			["no client_id", (url) => url.searchParams.delete("client_id"), "client_id"],
			["no redirect_uri", (url) => url.searchParams.delete("redirect_uri"), "redirect_uri"],
			["no state", (url) => url.searchParams.delete("state"), "state"],
			["no challenge", (url) => url.searchParams.delete("code_challenge"), "code_challenge"],
			["the plain method", (url) => url.searchParams.set("code_challenge_method", "plain"), "code_challenge_method"],
			["another response type", (url) => url.searchParams.set("response_type", "token"), "response_type"],
		];
		for (const [what, change, says] of wrong) {
			it.effect(`dies of a request with ${what}`, () =>
				Effect.gen(function* () {
					const server = TestAuthServer.make();
					const client = yield* clientOf(server);
					const url = new URL(
						client.authorizeUrl({ challenge: "the-challenge", state: "the-state", redirectUri: REDIRECT_URI }),
					);
					yield* server.authorize(url.href);
					change(url);
					const defect = yield* server.authorize(url.href).pipe(
						Effect.as(undefined),
						Effect.catchDefect((cause) => Effect.succeed(cause)),
					);
					assert.instanceOf(defect, Error);
					assert.match(defect.message, new RegExp(`${says}\\b`));
				}),
			);
		}
	});
});
