import { assert, describe, it } from "@effect/vitest";
import { Cause, Clock, Effect, Exit, Fiber, Layer, Option, Redacted } from "effect";
import { Digest, SecureRandom, WebCrypto } from "effect/crypto";
import { HttpBody, HttpClient, HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import * as OAuthClient from "../src/OAuthClient.js";
import * as Pkce from "../src/Pkce.js";
import * as TokenSet from "../src/TokenSet.js";
import { TestAuthServer } from "../src/testing.js";
import { CLIENT_ID, REDIRECT_URI, RESOURCE } from "./support/client.js";
import { gate } from "./support/fetch.js";

const Crypto = Layer.merge(Digest.layerWebCrypto, SecureRandom.layerWebCrypto);

/** The real client, its endpoints read from the server's own metadata. */
const clientOf = (server: TestAuthServer.TestAuthServer, clientId: string = CLIENT_ID) =>
	OAuthClient.make({
		issuer: server.issuer,
		clientId,
		scopes: ["read", "offline_access"],
		resource: RESOURCE,
	}).pipe(Effect.provide(server.layer));

/** A person's consent, and what the exchange of its code needs. */
const consent = (server: TestAuthServer.TestAuthServer, client: OAuthClient.OAuthClient) =>
	Effect.gen(function* () {
		const { verifier, challenge } = yield* Pkce.make;
		const { code } = yield* server.authorize(
			client.authorizeUrl({ challenge, state: "the-state", redirectUri: REDIRECT_URI }),
		);
		return { code: Redacted.make(code), verifier, redirectUri: REDIRECT_URI };
	}).pipe(Effect.provide(Crypto));

const signIn = (server: TestAuthServer.TestAuthServer) =>
	Effect.gen(function* () {
		const client = yield* clientOf(server);
		return { client, tokens: yield* client.exchange(yield* consent(server, client)) };
	});

const refreshTokenOf = ({ refreshToken }: TokenSet.TokenSet): string => {
	assert.isDefined(refreshToken);
	return Redacted.value(refreshToken);
};

/** A set that holds `token` as its only refresh token. */
const holding = (token: string) =>
	TokenSet.TokenSet.make({ accessToken: Redacted.make("test-other"), refreshToken: Redacted.make(token) });

const operations = (server: TestAuthServer.TestAuthServer) =>
	Effect.map(server.requests, (requests) => requests.map(({ operation }) => operation));

/** What a failed step says, its message aside. */
const facts = (error: OAuthClient.OAuthExpiredError | OAuthClient.OAuthRequestFailedError) =>
	error._tag === "OAuthExpiredError"
		? "expired"
		: [error.reason, error.status, error.code].filter((fact) => fact !== undefined).join(" ");

const failureOf = <A, R>(
	step: Effect.Effect<A, OAuthClient.OAuthExpiredError | OAuthClient.OAuthRequestFailedError, R>,
) => Effect.map(Effect.flip(step), facts);

const ENDPOINT = { token: "https://issuer.example.com/oauth/token", revoke: "https://issuer.example.com/oauth/revoke" };

/** What the server answers to a request the real client would not send. */
const answerTo = (server: TestAuthServer.TestAuthServer, request: HttpClientRequest.HttpClientRequest) =>
	HttpClient.execute(request).pipe(
		Effect.flatMap((response) => Effect.all([Effect.succeed(response.status), response.json])),
		Effect.provide(server.layer),
	);

const refreshForm = (token: string) => ({ client_id: CLIENT_ID, grant_type: "refresh_token", refresh_token: token });

const FORM = "application/x-www-form-urlencoded";

/** Waits until `count` requests have arrived. */
const arrived = (server: TestAuthServer.TestAuthServer, count: number): Effect.Effect<void> =>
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
			readonly recorded: TestAuthServer.TestAuthRequest;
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
					assert.strictEqual(error._tag, "OAuthRequestFailedError");
					assert.strictEqual(facts(error as OAuthClient.OAuthRequestFailedError), "refused 400 invalid_request");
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
				const granted: Array<string> = [];
				const server = TestAuthServer.make({
					grace: "30 seconds",
					accessToken: ({ operation }) => `test-${granted.push(operation)}`,
				});
				const { client, tokens } = yield* signIn(server);
				yield* TestClock.adjust("1 hour");
				const lost = yield* client.refresh({ tokens });
				yield* TestClock.adjust(29_999);
				const resent = yield* client.refresh({ tokens });
				assert.notStrictEqual(refreshTokenOf(resent), refreshTokenOf(lost));
				assert.deepStrictEqual(granted, ["exchange", "refresh", "refresh"]);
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

		for (const grace of [undefined, "30 seconds"] as const) {
			it.effect(`with a token used before ends the sign-in on a clock set back (grace: ${grace})`, () =>
				Effect.gen(function* () {
					const server = TestAuthServer.make(grace === undefined ? {} : { grace });
					const { client, tokens } = yield* signIn(server);
					yield* TestClock.setTime(3_600_000);
					yield* client.refresh({ tokens });
					yield* TestClock.setTime(3_599_999);
					assert.strictEqual(yield* failureOf(client.refresh({ tokens })), "expired");
					assert.isTrue(yield* server.signInEnded);
				}),
			);
		}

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
				yield* client.revoke({ tokens: TokenSet.TokenSet.make({ accessToken: tokens.accessToken }) });
				yield* client.refresh({ tokens });
			}),
		);
	});

	describe("next", () => {
		const cases: ReadonlyArray<{
			readonly behaviour: TestAuthServer.TestAuthBehaviour;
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

	describe("with an issuer of the test's own", () => {
		for (const [issuer, metadata] of [
			["https://login.example.com", "https://login.example.com/.well-known/oauth-authorization-server"],
			["https://login.example.com/a/", "https://login.example.com/.well-known/oauth-authorization-server/a"],
			["http://127.0.0.1:8080/a", "http://127.0.0.1:8080/.well-known/oauth-authorization-server/a"],
		] as const) {
			it.effect(`${issuer}: publishes its metadata there, and answers at the addresses in it`, () =>
				Effect.gen(function* () {
					const server = TestAuthServer.make({ issuer });
					assert.strictEqual(server.issuer, issuer);
					const [status, document] = yield* answerTo(server, HttpClientRequest.get(metadata));
					assert.strictEqual(status, 200);
					assert.propertyVal(document as object, "issuer", issuer);
					const { client, tokens } = yield* signIn(server);
					const next = yield* client.refresh({ tokens });
					yield* client.revoke({ tokens: next });
					assert.strictEqual(yield* failureOf(client.refresh({ tokens: next })), "expired");
					assert.deepStrictEqual(yield* operations(server), ["exchange", "refresh", "revoke", "refresh"]);
				}),
			);
		}

		for (const issuer of ["", "login.example.com", "http://login.example.com", "ftp://127.0.0.1"]) {
			it(`${JSON.stringify(issuer)} is a defect, as it is for the client`, () => {
				assert.throws(() => TestAuthServer.make({ issuer }), /^TestAuthServer\.make: `issuer` /u);
			});
		}
	});

	describe("with endpoints of the test's own", () => {
		const OWN = {
			authorization: "https://login.example.net/v2/authorize",
			token: "https://api.example.net/v2/token",
			revocation: "https://api.example.net/v2/revoke",
		};

		it.effect("serves a client that has them, whose validate reads a claim of the access token", () =>
			Effect.gen(function* () {
				/** Unsigned, and shaped as a JWT. */
				const jwt = (claims: object) =>
					["{}", JSON.stringify(claims), ""].map((part) => Buffer.from(part).toString("base64url")).join(".");
				const claimsOf = ({ accessToken }: TokenSet.TokenSet) =>
					JSON.parse(Buffer.from(Redacted.value(accessToken).split(".")[1] ?? "", "base64url").toString());
				const grants: Array<TestAuthServer.TestAuthGrant> = [];
				const server = TestAuthServer.make({
					issuer: "https://login.example.net",
					endpoints: OWN,
					expiresIn: 60,
					accessToken: (grant) => {
						grants.push(grant);
						return jwt({ aud: grant.resource, exp: grant.issuedAt / 1000 + grant.expiresIn });
					},
				});
				const looked: Array<unknown> = [];
				const client = yield* OAuthClient.make({
					issuer: server.issuer,
					clientId: CLIENT_ID,
					scopes: ["read"],
					resource: RESOURCE,
					endpoints: OWN,
					validate: (tokens) => {
						const claims = claimsOf(tokens);
						looked.push(claims);
						return claims.aud === RESOURCE ? Effect.void : Effect.fail("wrong audience" as const);
					},
				}).pipe(Effect.provide(server.layer));
				yield* TestClock.adjust("10 seconds");
				const tokens = yield* client.exchange(yield* consent(server, client as OAuthClient.OAuthClient));
				yield* TestClock.adjust("1 minute");
				const next = yield* client.refresh({ tokens });
				yield* client.revoke({ tokens: next });
				assert.deepStrictEqual(looked, [
					{ aud: RESOURCE, exp: 70 },
					{ aud: RESOURCE, exp: 130 },
				]);
				const same = { clientId: CLIENT_ID, scope: "read", resource: RESOURCE, expiresIn: 60 };
				assert.deepStrictEqual<unknown>(grants, [
					{ operation: "exchange", ...same, issuedAt: 10_000, count: 1 },
					{ operation: "refresh", ...same, issuedAt: 70_000, count: 2 },
				]);
				assert.deepStrictEqual(yield* operations(server), ["exchange", "refresh", "revoke"]);
				const error = yield* Effect.flip(client.refresh({ tokens: next }));
				assert.strictEqual(typeof error === "string" ? error : error._tag, "OAuthExpiredError");
			}),
		);

		it.effect("names the same ones in the metadata, and answers at no other", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make({ endpoints: OWN });
				const { client, tokens } = yield* signIn(server);
				yield* client.revoke({ tokens });
				assert.deepStrictEqual(yield* operations(server), ["exchange", "revoke"]);
				const old = HttpClientRequest.post(ENDPOINT.token).pipe(HttpClientRequest.bodyUrlParams(refreshForm("x")));
				const { status } = yield* HttpClient.execute(old).pipe(Effect.provide(server.layer));
				assert.strictEqual(status, 404);
				assert.lengthOf(yield* server.requests, 2);
			}),
		);

		it.effect("has no revocation endpoint where they name none, and nor has its metadata", () =>
			Effect.gen(function* () {
				const { authorization, token } = OWN;
				const server = TestAuthServer.make({ endpoints: { authorization, token } });
				const { client, tokens } = yield* signIn(server);
				assert.strictEqual(yield* failureOf(client.revoke({ tokens })), "not_sent");
				const gone = HttpClientRequest.post(ENDPOINT.revoke).pipe(HttpClientRequest.bodyUrlParams({ token: "x" }));
				const { status } = yield* HttpClient.execute(gone).pipe(Effect.provide(server.layer));
				assert.strictEqual(status, 404);
				assert.deepStrictEqual(yield* operations(server), ["exchange"]);
			}),
		);

		it.effect("one address may be for the browser and for the tokens, and may have a query", () =>
			Effect.gen(function* () {
				const address = "https://login.example.net/oauth?tenant=a%20b";
				const server = TestAuthServer.make({ endpoints: { authorization: address, token: address } });
				const { client, tokens } = yield* signIn(server);
				yield* client.refresh({ tokens });
				assert.deepStrictEqual(yield* operations(server), ["exchange", "refresh"]);
				// The query is part of the address, and another one is not it.
				const other = HttpClientRequest.post("https://login.example.net/oauth?tenant=other").pipe(
					HttpClientRequest.bodyUrlParams(refreshForm("test-refresh-token-2")),
				);
				assert.deepStrictEqual(yield* answerTo(server, other), [400, { error: "invalid_request" }]);
			}),
		);

		for (const [what, over, option] of [
			["a token address that is not https", { token: "http://api.example.net/token" }, "endpoints.token"],
			["one on this machine for an issuer elsewhere", { token: "http://127.0.0.1/token" }, "endpoints.token"],
			["an authorization address that is none", { authorization: "/authorize" }, "endpoints.authorization"],
			["a revocation address that is not https", { revocation: "ftp://a.example" }, "endpoints.revocation"],
			["one address for tokens and revocation", { revocation: OWN.token }, "endpoints.revocation"],
			["two that only a query tells apart", { revocation: `${OWN.token}?revoke` }, "endpoints.revocation"],
		] as const) {
			it(`${what} is a defect that names ${option}`, () => {
				assert.throws(
					() => TestAuthServer.make({ endpoints: { ...OWN, ...over } }),
					new RegExp(`^TestAuthServer\\.make: \`${option.replace(".", "\\.")}\` `, "u"),
				);
			});
		}
	});

	it.effect("may give every grant the same access token: each sign-in is known by its refresh token", () =>
		Effect.gen(function* () {
			const server = TestAuthServer.make({ accessToken: () => "always-the-same" });
			const one = yield* signIn(server);
			const other = yield* signIn(server);
			for (const { tokens } of [one, other]) assert.strictEqual(Redacted.value(tokens.accessToken), "always-the-same");
			// By the text that both have: it is no refresh token, so it ends neither.
			yield* one.client.revoke({ tokens: TokenSet.TokenSet.make({ accessToken: Redacted.make("always-the-same") }) });
			const next = yield* one.client.refresh({ tokens: one.tokens });
			yield* one.client.revoke({ tokens: next });
			assert.strictEqual(yield* failureOf(one.client.refresh({ tokens: next })), "expired");
			yield* other.client.refresh({ tokens: other.tokens });
			assert.isFalse(yield* server.signInEnded);
		}),
	);

	it.effect("counts the grants for accessToken over every sign-in, and counts none that was not made", () =>
		Effect.gen(function* () {
			const counts: Array<number> = [];
			const server = TestAuthServer.make({
				accessToken: ({ count }) => {
					counts.push(count);
					if (counts.length === 2) throw new Error("the test's own error");
					return `test-${count}`;
				},
			});
			const one = yield* signIn(server);
			yield* Effect.exit(one.client.refresh({ tokens: one.tokens }));
			const next = yield* one.client.refresh({ tokens: one.tokens });
			const other = yield* signIn(server);
			assert.deepStrictEqual(counts, [1, 2, 2, 3]);
			assert.deepStrictEqual(
				[one.tokens, next, other.tokens].map((tokens) => Redacted.value(tokens.accessToken)),
				["test-1", "test-2", "test-3"],
			);
		}),
	);

	for (const [what, bad, says] of [
		["throws", () => assert.fail("the test's own error"), "the test's own error"],
		["answers an empty text", () => "", "TestAuthServer: `accessToken`"],
		["answers no text", () => undefined as unknown as string, "TestAuthServer: `accessToken`"],
	] as const) {
		it.effect(`an accessToken that ${what} is a defect, and leaves the code or refresh token unused`, () =>
			Effect.gen(function* () {
				let broken = true;
				const server = TestAuthServer.make({ grace: "1 minute", accessToken: () => (broken ? bad() : "good") });
				const client = yield* clientOf(server);
				const dies = <A, E>(step: Effect.Effect<A, E>) =>
					Effect.gen(function* () {
						broken = true;
						const exit = yield* Effect.exit(step);
						broken = false;
						assert.isTrue(Exit.hasDies(exit));
						assert.include(Exit.isFailure(exit) ? String(Cause.squash(exit.cause)) : "", says);
					});
				const code = yield* consent(server, client);
				yield* dies(client.exchange(code));
				const tokens = yield* client.exchange(code);
				// No number was used up either.
				assert.strictEqual(refreshTokenOf(tokens), "test-refresh-token-1");
				yield* dies(client.refresh({ tokens }));
				yield* client.refresh({ tokens });
				// The second use, which grace allows once.
				yield* dies(client.refresh({ tokens }));
				yield* client.refresh({ tokens });
				assert.isFalse(yield* server.signInEnded);
			}),
		);
	}

	it.effect("names its issuer in the callback and says so in its metadata only when asked to", () =>
		Effect.gen(function* () {
			const { authorization, token } = {
				authorization: "https://issuer.example.com/a",
				token: "https://issuer.example.com/t",
			};
			for (const [options, names] of [
				[{}, false],
				[{ issuerInCallback: true }, true],
				[{ endpoints: { authorization, token, issuerInCallback: true } }, true],
				[{ endpoints: { authorization, token } }, false],
				[{ endpoints: { authorization, token, issuerInCallback: true }, issuerInCallback: false }, false],
			] as const) {
				const server = TestAuthServer.make(options);
				const client = yield* clientOf(server);
				assert.strictEqual(Option.getOrThrow(OAuthClient.callbackIssuer(client)).issuerRequired, names);
				const answered = yield* server.authorize(
					client.authorizeUrl({ challenge: "the-challenge", state: "the-state", redirectUri: REDIRECT_URI }),
				);
				assert.deepStrictEqual(answered, {
					code: "test-code-1",
					state: "the-state",
					...(names ? { iss: server.issuer } : {}),
				});
			}
		}),
	);

	it.effect("tells accessToken of no scope and no resource where none was asked for", () =>
		Effect.gen(function* () {
			const grants: Array<TestAuthServer.TestAuthGrant> = [];
			const server = TestAuthServer.make({
				accessToken: (grant) => {
					grants.push(grant);
					return "a";
				},
			});
			const client = yield* OAuthClient.make({ issuer: server.issuer, clientId: CLIENT_ID, scopes: [] }).pipe(
				Effect.provide(server.layer),
			);
			yield* client.exchange(yield* consent(server, client));
			assert.deepStrictEqual(grants, [
				{ operation: "exchange", clientId: CLIENT_ID, expiresIn: 3_600, issuedAt: 0, count: 1 },
			]);
		}),
	);

	describe("authorize", () => {
		const wrong: ReadonlyArray<readonly [what: string, change: (url: URL) => void, says: string]> = [
			["another address", (url) => (url.pathname = "/elsewhere"), "address"],
			["the right path on another host", (url) => (url.host = "elsewhere.example.com"), "address"],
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
