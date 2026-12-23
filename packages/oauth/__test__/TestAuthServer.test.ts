import { assert, describe, it } from "@effect/vitest";
import { Clock, Effect, Exit, Fiber, Layer, Redacted } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import type { OAuthExpired, OAuthRequestFailed } from "../src/index.js";
import { OAuthClient, OAuthMetadata, Pkce, TokenSet } from "../src/index.js";
import type { TestAuthBehaviour } from "../src/testing.js";
import { TestAuthServer } from "../src/testing.js";
import { CLIENT_ID, REDIRECT_URI, RESOURCE } from "./support/client.js";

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
			for (const path of ["/", "/.well-known/jwks.json", new URL(JSON.parse(text).token_endpoint).pathname]) {
				assert.strictEqual((yield* get(path))[0], 404, path);
			}
		}),
	);

	it.effect("answers a grant it does not know as unsupported, and does not record it", () =>
		Effect.gen(function* () {
			const server = TestAuthServer.make();
			const { token } = yield* OAuthMetadata.discover(server.issuer).pipe(Effect.provide(server.layer));
			const post = (form: Record<string, string>) =>
				HttpClient.execute(HttpClientRequest.bodyUrlParams(HttpClientRequest.post(token), form)).pipe(
					Effect.flatMap((response) => Effect.all([Effect.succeed(response.status), response.json])),
					Effect.provide(server.layer),
				);
			assert.deepStrictEqual(yield* post({ grant_type: "password" }), [400, { error: "unsupported_grant_type" }]);
			assert.deepStrictEqual(yield* post({}), [400, { error: "unsupported_grant_type" }]);
			assert.deepStrictEqual(yield* server.requests, []);
		}),
	);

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
			"another verifier": { verifier: Redacted.make("another-verifier") },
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

		it.effect("with a token used before works once more within graceMs", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make({ graceMs: 30_000 });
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

		it.effect("with a token used before ends the sign-in once graceMs has passed", () =>
			Effect.gen(function* () {
				const server = TestAuthServer.make({ graceMs: 30_000 });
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

			it.effect(`${name}: one revocation ends as a ${acted ? "done" : "failed"} one without an answer`, () =>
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
