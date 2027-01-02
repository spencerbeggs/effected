import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Context, Deferred, Duration, Effect, Exit, Fiber, Layer, Option, Redacted } from "effect";
import { HttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import * as OAuthClient from "../src/OAuthClient.js";
import type * as OAuthMetadata from "../src/OAuthMetadata.js";
import * as TokenSet from "../src/TokenSet.js";
import {
	CLIENT_ID,
	ENDPOINTS,
	REDIRECT_URI,
	RESOURCE,
	answer,
	exchange,
	exchangeOptions,
	held,
	options,
	plain,
	refresh,
	revoke,
} from "./support/client.js";
import { fakeFetch, gate, json, never } from "./support/fetch.js";

/** What a failed request says, its message aside. */
const facts = ({ operation, reason, status, code }: OAuthClient.OAuthRequestFailedError) => ({
	operation,
	reason,
	...(status === undefined ? {} : { status }),
	...(code === undefined ? {} : { code }),
});

describe("OAuthClient.make", () => {
	const make = (over: Partial<Parameters<typeof OAuthClient.make>[0]>) =>
		OAuthClient.make({ ...options, ...over } as typeof options).pipe(Effect.provide(fakeFetch(never).layer));

	const refused: ReadonlyArray<readonly [string, Parameters<typeof make>[0]]> = [
		["an http issuer", { issuer: "http://issuer.example.com" }],
		["an issuer that is no URL", { issuer: "issuer" }],
		["an http authorization endpoint", { endpoints: { ...ENDPOINTS, authorization: "http://issuer.example.com/a" } }],
		["an http token endpoint", { endpoints: { ...ENDPOINTS, token: "http://issuer.example.com/t" } }],
		["an http revocation endpoint", { endpoints: { ...ENDPOINTS, revocation: "http://issuer.example.com/r" } }],
		[
			"an http endpoint of an https issuer, both on this machine",
			{ issuer: "https://127.0.0.1:8443", endpoints: { ...ENDPOINTS, token: "http://127.0.0.1:8080/t" } },
		],
		["a loopback endpoint of an https issuer", { endpoints: { ...ENDPOINTS, token: "http://127.0.0.1:8080/t" } }],
		[
			"an http endpoint elsewhere of a loopback issuer",
			{ issuer: "http://127.0.0.1:8080", endpoints: { ...ENDPOINTS, token: "http://issuer.example.com/t" } },
		],
		["a host that only starts like loopback", { issuer: "http://127.0.0.1.example.com" }],
		["an endpoint that is no URL", { endpoints: { ...ENDPOINTS, token: "/oauth/token" } }],
	];
	for (const [what, over] of refused) {
		it.effect(`refuses ${what}`, () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(make(over));
				assert.strictEqual(error._tag, "OAuthMetadataError");
				assert.strictEqual(error.reason, "insecure");
			}),
		);
	}

	it("says in its type that given endpoints can only be insecure", () => {
		const { endpoints, ...without } = options;
		const given = OAuthClient.make({ ...without, endpoints });
		const read = OAuthClient.make(without);
		const validated = OAuthClient.make({ ...options, validate: () => Effect.fail("wrong account" as const) });
		assertSame<Effect.Error<typeof given>["reason"], "insecure">();
		assertSame<Effect.Success<typeof given>, OAuthClient.OAuthClient>();
		assertSame<Effect.Error<typeof read>, OAuthMetadata.OAuthMetadataError>();
		assertSame<Effect.Error<typeof validated>["reason"], "insecure">();
		assertSame<Effect.Success<typeof validated>, OAuthClient.OAuthClient<"wrong account">>();
	});

	for (const host of ["127.0.0.1:8080", "localhost:8080", "[::1]:8080"]) {
		it.effect(`accepts plain http on ${host}`, () =>
			make({
				issuer: `http://${host}`,
				endpoints: { authorization: `http://${host}/authorize`, token: `http://${host}/token` },
			}),
		);
	}

	it.effect("keeps no user name, password or query of the issuer in its error", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				make({ issuer: "http://user:secret-client@issuer.example.com/a?key=secret-client" }),
			);
			assert.strictEqual(error.issuer, "http://issuer.example.com/a");
			assert.notInclude(JSON.stringify(error), "secret-client");
		}),
	);
});

describe("OAuthClient.authorizeUrl", () => {
	const url = (over: object = {}) =>
		OAuthClient.make({ ...options, ...over }).pipe(
			Effect.map((client) =>
				client.authorizeUrl({ challenge: "the-challenge", state: "the-state", redirectUri: REDIRECT_URI }),
			),
			Effect.map((text) => new URL(text)),
			Effect.provide(fakeFetch(never).layer),
		);

	it.effect("asks for a code with an S256 challenge, for one resource", () =>
		Effect.gen(function* () {
			const { origin, pathname, searchParams } = yield* url();
			assert.strictEqual(`${origin}${pathname}`, ENDPOINTS.authorization);
			assert.deepStrictEqual(Object.fromEntries(searchParams), {
				client_id: CLIENT_ID,
				response_type: "code",
				redirect_uri: REDIRECT_URI,
				scope: "read offline_access",
				state: "the-state",
				resource: RESOURCE,
				code_challenge: "the-challenge",
				code_challenge_method: "S256",
			});
		}),
	);

	it.effect("leaves out a resource and scopes that were not asked for, and never holds the client secret", () =>
		Effect.gen(function* () {
			const { searchParams, href } = yield* url({
				resource: undefined,
				scopes: [],
				clientSecret: Redacted.make("secret-client"),
			});
			assert.isFalse(searchParams.has("resource"));
			assert.isFalse(searchParams.has("scope"));
			assert.notInclude(href, "secret-client");
		}),
	);

	it.effect("keeps the query the issuer's endpoint already has", () =>
		Effect.gen(function* () {
			const { searchParams } = yield* url({
				endpoints: { ...ENDPOINTS, authorization: `${ENDPOINTS.authorization}?tenant=one` },
			});
			assert.strictEqual(searchParams.get("tenant"), "one");
			assert.strictEqual(searchParams.get("state"), "the-state");
		}),
	);
});

describe("OAuthClient.exchange", () => {
	it.effect("trades a code for tokens, with the verifier and no secret", () => {
		const fake = fakeFetch(() => json(answer({ scope: "read" })));
		return Effect.gen(function* () {
			yield* TestClock.setTime(1_000_000);
			const tokens = yield* exchange(yield* plain);
			assert.deepStrictEqual(
				tokens,
				TokenSet.TokenSet.make({
					accessToken: Redacted.make("secret-new-access"),
					refreshToken: Redacted.make("secret-new-refresh"),
					expiresAt: 4_600_000,
					scope: "read",
				}),
			);
			const [sent] = fake.sent;
			assert.strictEqual(sent?.url, ENDPOINTS.token);
			assert.strictEqual(sent?.method, "POST");
			assert.strictEqual(sent?.headers.get("content-type"), "application/x-www-form-urlencoded");
			assert.isNull(sent?.headers.get("authorization"));
			assert.deepStrictEqual(sent?.form, {
				client_id: CLIENT_ID,
				grant_type: "authorization_code",
				code: "secret-code",
				redirect_uri: REDIRECT_URI,
				code_verifier: "secret-verifier",
				resource: RESOURCE,
			});
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("sends the client secret in the form of every request where there is one", () => {
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const client = yield* OAuthClient.make({ ...options, clientSecret: Redacted.make("secret-client") });
			yield* exchange(client);
			yield* refresh(client);
			yield* revoke(client);
			assert.deepStrictEqual(
				fake.sent.map(({ form }) => form.client_secret),
				["secret-client", "secret-client", "secret-client"],
			);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("answers a set of an access token alone when the issuer sends no more", () => {
		const fake = fakeFetch(() => json({ access_token: "secret-new-access", token_type: "Bearer" }));
		return Effect.gen(function* () {
			const tokens = yield* exchange(yield* plain);
			assert.deepStrictEqual(Object.keys(tokens), ["accessToken"]);
			assert.isFalse(TokenSet.isExpired(tokens, Number.MAX_SAFE_INTEGER));
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("can be interrupted, which ends its request", () => {
		const arrived = gate();
		const fake = fakeFetch(() => {
			arrived.open();
			return never();
		});
		return Effect.gen(function* () {
			const fiber = yield* Effect.forkChild(exchange(yield* plain));
			yield* arrived.opened;
			yield* Fiber.interrupt(fiber);
			assert.isTrue(fake.sent[0]?.signal?.aborted);
		}).pipe(Effect.provide(fake.layer));
	});
});

describe("a client", () => {
	const fake = fakeFetch(() => json(answer()));
	it.effect("is a plain object, so that a copy with a step of its own is a client too", () =>
		Effect.gen(function* () {
			const client = yield* plain;
			assert.strictEqual(Object.getPrototypeOf(client), Object.prototype);
			assert.deepStrictEqual(Object.keys(client), ["authorizeUrl", "exchange", "refresh", "revoke"]);
			const copy: OAuthClient.OAuthClient = { ...client, refresh: client.refresh };
			assert.deepStrictEqual(Object.keys(copy), Object.keys(client));
			const issuer = OAuthClient.callbackIssuer(copy);
			assert.isTrue(Option.isSome(issuer));
			assert.deepStrictEqual(issuer, OAuthClient.callbackIssuer(client));
		}).pipe(Effect.provide(fake.layer)),
	);
});

describe("OAuthClient.callbackIssuer", () => {
	const fake = fakeFetch(() => json(answer()));
	it.effect("answers the client's issuer, and whether given endpoints say that a callback names it", () =>
		Effect.gen(function* () {
			for (const [issuerInCallback, issuerRequired] of [
				[undefined, false],
				[false, false],
				[true, true],
			] as const) {
				const endpoints = { ...ENDPOINTS, ...(issuerInCallback === undefined ? {} : { issuerInCallback }) };
				const client = yield* OAuthClient.make({ ...options, endpoints });
				const expected = Option.some({ issuer: options.issuer, issuerRequired });
				assert.deepStrictEqual(OAuthClient.callbackIssuer(client), expected);
				assert.deepStrictEqual(OAuthClient.callbackIssuer({ ...client }), expected);
			}
		}).pipe(Effect.provide(fake.layer)),
	);

	it.effect("answers nothing for a client built member by member, or one that another version marked", () =>
		Effect.gen(function* () {
			const { authorizeUrl } = yield* plain;
			assert.deepStrictEqual(OAuthClient.callbackIssuer({ authorizeUrl }), Option.none());
			const key = Symbol.for("@effected/oauth/callback-issuer/1");
			const marked = (value: unknown) => OAuthClient.callbackIssuer({ authorizeUrl, [key]: value } as never);
			assert.deepStrictEqual(marked(Redacted.make(["a", true])), Option.some({ issuer: "a", issuerRequired: true }));
			for (const value of [
				undefined,
				["a", true],
				Redacted.make(null),
				Redacted.make(["a"]),
				Redacted.make(["a", true, 1]),
				Redacted.make([1, true]),
				Redacted.make(["a", "true"]),
			]) {
				assert.deepStrictEqual(marked(value), Option.none());
			}
		}).pipe(Effect.provide(fake.layer)),
	);
});

describe("OAuthClient.refresh", () => {
	it.effect("answers the refresh token that replaced the one sent", () => {
		const fake = fakeFetch(() => json(answer({ expires_in: 60, scope: "read write" })));
		return Effect.gen(function* () {
			yield* TestClock.setTime(5_000);
			const tokens = yield* refresh(yield* plain);
			assert.strictEqual(tokens.refreshToken && Redacted.value(tokens.refreshToken), "secret-new-refresh");
			assert.strictEqual(tokens.expiresAt, 65_000);
			assert.strictEqual(tokens.scope, "read write");
			assert.strictEqual(fake.sent[0]?.url, ENDPOINTS.token);
			assert.deepStrictEqual(fake.sent[0]?.form, {
				client_id: CLIENT_ID,
				grant_type: "refresh_token",
				refresh_token: "secret-old-refresh",
				resource: RESOURCE,
			});
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("names no resource where none was configured", () => {
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const { resource: _, ...without } = options;
			yield* refresh(yield* OAuthClient.make(without));
			assert.deepStrictEqual(Object.keys(fake.sent[0]?.form ?? {}), ["client_id", "grant_type", "refresh_token"]);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("names the resource in the refresh as in the exchange, and not in the revocation", () => {
		const fake = fakeFetch(({ url }) => (url === ENDPOINTS.revocation ? new Response(null) : json(answer())));
		return Effect.gen(function* () {
			const client = yield* OAuthClient.make({ ...options, resource: RESOURCE });
			yield* exchange(client);
			yield* refresh(client);
			yield* revoke(client);
			assert.deepStrictEqual(
				fake.sent.map(({ form }) => [form.grant_type, form.resource]),
				[
					["authorization_code", RESOURCE],
					["refresh_token", RESOURCE],
					[undefined, undefined],
				],
			);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("keeps the old refresh token and scope, and no old expiry, when the answer names none", () => {
		const fake = fakeFetch(() => json({ access_token: "secret-new-access" }));
		return Effect.gen(function* () {
			const tokens = yield* refresh(yield* plain);
			assert.deepStrictEqual(
				tokens,
				TokenSet.TokenSet.make({
					accessToken: Redacted.make("secret-new-access"),
					refreshToken: Redacted.make("secret-old-refresh"),
					scope: "read",
				}),
			);
			assert.isFalse(TokenSet.isExpired(tokens, Number.MAX_SAFE_INTEGER));
		}).pipe(Effect.provide(fake.layer));
	});

	for (const status of [400, 401, 403, 499]) {
		it.effect(`a ${status} invalid_grant means the person signs in again, and nothing is saved`, () => {
			const fake = fakeFetch(() => json({ error: "invalid_grant" }, status));
			return Effect.gen(function* () {
				let saved = 0;
				const client = yield* plain;
				const error = yield* Effect.flip(client.refresh({ tokens: held, save: () => Effect.sync(() => void saved++) }));
				assert.strictEqual(error._tag, "OAuthExpiredError");
				assert.strictEqual(saved, 0);
			}).pipe(Effect.provide(fake.layer));
		});
	}

	it.effect("a set with no refresh token has ended, and nothing is sent", () => {
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const client = yield* plain;
			const error = yield* Effect.flip(
				client.refresh({ tokens: TokenSet.TokenSet.make({ accessToken: Redacted.make("secret-old-access") }) }),
			);
			assert.strictEqual(error._tag, "OAuthExpiredError");
			assert.lengthOf(fake.sent, 0);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("hands the new tokens to `save`, whose services come from the caller", () => {
		class Store extends Context.Service<Store, { readonly saved: Array<TokenSet.TokenSet> }>()("test/Store") {}
		const fake = fakeFetch(() => json(answer()));
		const saved: Array<TokenSet.TokenSet> = [];
		return Effect.gen(function* () {
			const client = yield* plain;
			const tokens = yield* client
				.refresh({
					tokens: held,
					save: (next) => Effect.map(Store, (store) => void store.saved.push(next)),
				})
				.pipe(Effect.provideService(Store, { saved }));
			assert.deepStrictEqual(saved, [tokens]);
		}).pipe(Effect.provide(fake.layer));
	});

	for (const point of ["the answer", "validate", "save"] as const) {
		it.effect(`an interrupt that arrives during ${point} waits until the tokens are saved`, () => {
			const arrived = gate();
			const release = gate();
			const at = (here: typeof point) =>
				here === point ? Effect.andThen(Effect.sync(arrived.open), release.opened) : Effect.void;
			const fake = fakeFetch(async () => {
				if (point === "the answer") {
					arrived.open();
					await release.promise;
				}
				return json(answer());
			});
			const saved: Array<TokenSet.TokenSet> = [];
			return Effect.gen(function* () {
				const client = yield* OAuthClient.make({ ...options, validate: () => at("validate") });
				const fiber = yield* Effect.forkChild(
					client.refresh({
						tokens: held,
						save: (next) =>
							Effect.andThen(
								at("save"),
								Effect.sync(() => void saved.push(next)),
							),
					}),
				);
				yield* arrived.opened;
				fiber.interruptUnsafe();
				yield* Effect.yieldNow;
				assert.isUndefined(fiber.pollUnsafe());
				if (point === "the answer") assert.isFalse(fake.sent[0]?.signal?.aborted);
				release.open();
				yield* Fiber.await(fiber);
				assert.lengthOf(saved, 1);
				assert.lengthOf(fake.sent, 1);
			}).pipe(Effect.provide(fake.layer));
		});
	}

	it.effect("a save that fails gives the new tokens back, unrevoked, with its own error", () => {
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const client = yield* plain;
			const error = yield* Effect.flip(client.refresh({ tokens: held, save: () => Effect.fail("disk full" as const) }));
			if (error._tag !== "OAuthSaveFailedError") return assert.fail(error._tag);
			const cause: "disk full" = error.cause;
			assert.strictEqual(cause, "disk full");
			assert.strictEqual(Redacted.value(error.tokens.accessToken), "secret-new-access");
			assert.lengthOf(fake.sent, 1);
		}).pipe(Effect.provide(fake.layer));
	});
});

describe("OAuthClient.isRefreshTokenUnspent", () => {
	type Fields = Parameters<typeof OAuthClient.OAuthRequestFailedError.make>[0];
	const failed = (fields: Partial<Fields>) =>
		OAuthClient.OAuthRequestFailedError.make({
			operation: "refresh",
			reason: "refused",
			message: "what happened",
			...fields,
		});
	const message = "what happened";
	const thrower = (): never => {
		throw new Error("it was read");
	};
	/** An object that would be `true`, but for the one field. */
	const unreadable = (field: string) =>
		Object.defineProperty(
			{ _tag: "OAuthRequestFailedError", operation: "refresh", reason: "refused", status: 400, code: "a_code" },
			field,
			{ get: thrower },
		);
	const throwingProxy = new Proxy({}, { get: thrower, has: thrower, getPrototypeOf: thrower });

	const cases: ReadonlyArray<readonly [what: string, error: unknown, unspent: boolean]> = [
		["a refresh that was not sent", failed({ reason: "not_sent" }), true],
		["400 and a code", failed({ status: 400, code: "invalid_client" }), true],
		["499 and a code", failed({ status: 499, code: "slow_down" }), true],
		["400 and invalid_grant", failed({ status: 400, code: "invalid_grant" }), false],
		["400 and no code", failed({ status: 400 }), false],
		["a code and no status", failed({ code: "invalid_client" }), false],
		["500 and a code", failed({ status: 500, code: "server_error" }), false],
		["399 and a code", failed({ status: 399, code: "invalid_client" }), false],
		["no answer", failed({ reason: "no_answer" }), false],
		["an unreadable answer", failed({ reason: "unreadable_answer", status: 200 }), false],
		["tokens that were not validated", failed({ reason: "not_validated", status: 200 }), false],
		["a status and a code with another reason", failed({ reason: "no_answer", status: 400, code: "a_code" }), false],
		["an exchange that was not sent", failed({ operation: "exchange", reason: "not_sent" }), false],
		["a refused exchange", failed({ operation: "exchange", status: 400, code: "invalid_client" }), false],
		["a revocation that was not sent", failed({ operation: "revoke", reason: "not_sent" }), false],
		["an ended sign-in", OAuthClient.OAuthExpiredError.make({ message }), false],
		[
			"new tokens that were not saved",
			OAuthClient.OAuthSaveFailedError.make({ tokens: held, cause: failed({ reason: "not_sent" }), message }),
			false,
		],
		[
			"the error of another copy of the package",
			{ _tag: "OAuthRequestFailedError", operation: "refresh", reason: "not_sent", message },
			true,
		],
		[
			"a refusal from another copy of the package",
			{ _tag: "OAuthRequestFailedError", operation: "refresh", reason: "refused", status: 400, code: "a_code" },
			true,
		],
		["an object with the tag alone", { _tag: "OAuthRequestFailedError" }, false],
		["the fields under another tag", { _tag: "OtherError", operation: "refresh", reason: "not_sent" }, false],
		["a text", "not_sent", false],
		["undefined", undefined, false],
		["null", null, false],
		...(["_tag", "operation", "reason", "status", "code"] as const).map(
			(field) => [`an error whose ${field} throws when it is read`, unreadable(field), false] as const,
		),
		["a proxy that throws at every step", throwingProxy, false],
	];
	for (const [what, error, unspent] of cases) {
		it(`is ${unspent} for ${what}`, () => assert.strictEqual(OAuthClient.isRefreshTokenUnspent(error), unspent));
	}
});

describe("OAuthClient.revoke", () => {
	it.effect("revokes the refresh token", () => {
		const fake = fakeFetch(() => new Response(null, { status: 200 }));
		return Effect.gen(function* () {
			yield* revoke(yield* plain);
			assert.strictEqual(fake.sent[0]?.url, ENDPOINTS.revocation);
			assert.deepStrictEqual(fake.sent[0]?.form, {
				client_id: CLIENT_ID,
				token: "secret-old-refresh",
				token_type_hint: "refresh_token",
			});
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("revokes the access token of a set that has no other", () => {
		const fake = fakeFetch(() => new Response(null, { status: 200 }));
		return Effect.gen(function* () {
			const client = yield* plain;
			yield* client.revoke({ tokens: TokenSet.TokenSet.make({ accessToken: Redacted.make("secret-old-access") }) });
			assert.strictEqual(fake.sent[0]?.form.token, "secret-old-access");
			assert.strictEqual(fake.sent[0]?.form.token_type_hint, "access_token");
		}).pipe(Effect.provide(fake.layer));
	});

	for (const [status, code] of [
		[400, "invalid_grant"],
		[401, "invalid_grant"],
		[403, "invalid_grant"],
		[400, "invalid_token"],
	] as const) {
		it.effect(`counts a token already gone (${status} ${code}) as revoked`, () => {
			const fake = fakeFetch(() => json({ error: code }, status));
			return Effect.gen(function* () {
				yield* revoke(yield* plain);
				assert.lengthOf(fake.sent, 1);
			}).pipe(Effect.provide(fake.layer));
		});
	}

	for (const [status, error] of [
		[401, "invalid_client"],
		[401, "invalid_token"],
		[500, "invalid_grant"],
	] as const) {
		it.effect(`fails when the revocation was not accepted (${status} ${error})`, () => {
			const fake = fakeFetch(() => json({ error }, status));
			return Effect.gen(function* () {
				const failure = yield* Effect.flip(revoke(yield* plain));
				assert.deepStrictEqual(facts(failure), { operation: "revoke", reason: "refused", status, code: error });
			}).pipe(Effect.provide(fake.layer));
		});
	}

	it.effect("fails as not sent where the issuer has no revocation endpoint", () => {
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const { authorization, token } = ENDPOINTS;
			const client = yield* OAuthClient.make({ ...options, endpoints: { authorization, token } });
			const error = yield* Effect.flip(revoke(client));
			assert.deepStrictEqual(facts(error), { operation: "revoke", reason: "not_sent" });
			assert.include(error.message, "no revocation endpoint");
			assert.lengthOf(fake.sent, 0);
		}).pipe(Effect.provide(fake.layer));
	});
});

describe("an answer that is no token set", () => {
	const failures: ReadonlyArray<readonly [string, () => Response, { reason: string; status?: number; code?: string }]> =
		[
			["HTML", () => new Response("<html></html>"), { reason: "unreadable_answer", status: 200 }],
			["no body", () => new Response(null), { reason: "unreadable_answer", status: 200 }],
			[
				"bytes that are not UTF-8",
				() => new Response(new Uint8Array([0x7b, 0xff, 0x7d])),
				{ reason: "unreadable_answer", status: 200 },
			],
			[
				"a body that breaks off",
				() => new Response(new ReadableStream({ start: (body) => body.error(new TypeError("network lost")) })),
				{ reason: "unreadable_answer", status: 200 },
			],
			[
				"no access token",
				() => json(answer({ access_token: undefined })),
				{ reason: "unreadable_answer", status: 200 },
			],
			["an empty access token", () => json(answer({ access_token: "" })), { reason: "unreadable_answer", status: 200 }],
			[
				"an access token that is no text",
				() => json(answer({ access_token: 1 })),
				{ reason: "unreadable_answer", status: 200 },
			],
			["a 500", () => json({ detail: "down" }, 500), { reason: "refused", status: 500 }],
			[
				"an error code",
				() => json({ error: "invalid_client" }, 401),
				{ reason: "refused", status: 401, code: "invalid_client" },
			],
			[
				"an error that is not a code",
				() => json({ error: "secret-old-refresh" }, 400),
				{ reason: "refused", status: 400 },
			],
			[
				"an error code that is too long",
				() => json({ error: "a".repeat(65) }, 400),
				{ reason: "refused", status: 400 },
			],
			[
				"an error code with a line after it",
				() => json({ error: "invalid_client\n" }, 400),
				{ reason: "refused", status: 400 },
			],
			[
				"invalid_grant with a status that is no 4xx",
				() => json({ error: "invalid_grant" }, 500),
				{ reason: "refused", status: 500, code: "invalid_grant" },
			],
		];

	for (const [name, respond, expected] of failures) {
		it.effect(`${name}: a failed request, and not an ended sign-in`, () => {
			const fake = fakeFetch(respond);
			return Effect.gen(function* () {
				const client = yield* plain;
				for (const [operation, run] of [
					["exchange", exchange],
					["refresh", refresh],
				] as const) {
					const error = yield* Effect.flip(run(client));
					if (error._tag !== "OAuthRequestFailedError") return assert.fail(error._tag);
					assert.deepStrictEqual<unknown>(facts(error), { operation, ...expected });
					assert.isFalse(Object.hasOwn(error, "error"));
				}
			}).pipe(Effect.provide(fake.layer));
		});
	}

	it.effect("a 400 invalid_grant to an exchange is a refusal: no sign-in has ended", () => {
		const fake = fakeFetch(() => json({ error: "invalid_grant" }, 400));
		return Effect.gen(function* () {
			const error = yield* Effect.flip(exchange(yield* plain));
			assert.deepStrictEqual(facts(error), {
				operation: "exchange",
				reason: "refused",
				status: 400,
				code: "invalid_grant",
			});
		}).pipe(Effect.provide(fake.layer));
	});
});

// The issuer has spent the old refresh token by the time it answers, so new tokens are never thrown away for a field
// that can be done without.
describe("an answer with an access token and something odd beside it", () => {
	const NOW = 1_000_000;
	/** The set each step answers for `fields`, sent at `NOW`. */
	const answered = (fields: Record<string, unknown>) =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW);
			const client = yield* plain;
			return [yield* exchange(client), yield* refresh(client)] as const;
		}).pipe(Effect.provide(fakeFetch(() => json(answer(fields))).layer));

	const expiries: ReadonlyArray<readonly [unknown, number | undefined]> = [
		[3_600, NOW + 3_600_000],
		["3600", NOW + 3_600_000],
		[59.9, NOW + 59_000],
		["59.9", NOW + 59_000],
		[0, NOW],
		["0", NOW],
		[-1, NOW],
		["-1", NOW],
		[-9e300, NOW],
		[null, undefined],
		["soon", undefined],
		["", undefined],
		[" ", undefined],
		[true, undefined],
		[[3_600], undefined],
		[9e12, undefined],
		["9000000000000", undefined],
	];
	for (const [expiresIn, expected] of expiries) {
		it.effect(
			`expires_in ${JSON.stringify(expiresIn)} ends ${expected === undefined ? "at no known time" : `at ${expected}`}`,
			() =>
				Effect.gen(function* () {
					for (const tokens of yield* answered({ expires_in: expiresIn })) {
						assert.strictEqual(Redacted.value(tokens.accessToken), "secret-new-access");
						assert.strictEqual(tokens.expiresAt, expected);
						assert.strictEqual(Object.hasOwn(tokens, "expiresAt"), expected !== undefined);
						if (expected === NOW) assert.isTrue(TokenSet.isExpired(tokens, NOW, 0));
					}
				}),
		);
	}

	for (const refreshToken of [null, "", 1, { value: "x" }]) {
		it.effect(`refresh_token ${JSON.stringify(refreshToken)} is none: a refresh keeps the old one`, () =>
			Effect.gen(function* () {
				const [exchanged, refreshed] = yield* answered({ refresh_token: refreshToken });
				assert.isFalse(Object.hasOwn(exchanged, "refreshToken"));
				assert.strictEqual(refreshed.refreshToken && Redacted.value(refreshed.refreshToken), "secret-old-refresh");
			}),
		);
	}

	for (const scope of [null, 1, ["read", "write"]]) {
		it.effect(`scope ${JSON.stringify(scope)} is none: a refresh keeps the old one`, () =>
			Effect.gen(function* () {
				const [exchanged, refreshed] = yield* answered({ scope });
				assert.isFalse(Object.hasOwn(exchanged, "scope"));
				assert.strictEqual(refreshed.scope, "read");
			}),
		);
	}
});

describe("validate", () => {
	const steps = [
		["exchange", exchange],
		["refresh", refresh],
	] as const;
	const rejecting = OAuthClient.make({ ...options, validate: () => Effect.fail("wrong account" as const) });

	it.effect("sees the set before it is handed out, with services from where the client was made", () => {
		class Expected extends Context.Service<Expected, string>()("test/Expected") {}
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const seen: Array<TokenSet.TokenSet> = [];
			const client = yield* OAuthClient.make({
				...options,
				validate: (tokens) => Effect.map(Expected, () => void seen.push(tokens)),
			}).pipe(Effect.provideService(Expected, "account"));
			const tokens = yield* client.exchange(exchangeOptions);
			assert.deepStrictEqual(seen, [tokens]);
		}).pipe(Effect.provide(fake.layer));
	});

	const revocations: ReadonlyArray<readonly [string, () => Response | Promise<Response>]> = [
		["succeeds", () => new Response(null)],
		["is refused", () => json({ error: "invalid_client" }, 401)],
		[
			"gets no answer",
			() => {
				throw new TypeError("network lost");
			},
		],
		["hangs", never],
	];
	for (const [outcome, respond] of revocations) {
		for (const [operation, run] of steps) {
			it.effect(`its own error survives a revocation that ${outcome}, after the ${operation}`, () => {
				const revoking = gate();
				const fake = fakeFetch((sent) => {
					if (sent.url !== ENDPOINTS.revocation) return json(answer());
					revoking.open();
					return respond();
				});
				return Effect.gen(function* () {
					const client = yield* rejecting;
					const step: Effect.Effect<TokenSet.TokenSet, unknown> = run(client);
					const fiber = yield* Effect.forkChild(Effect.flip(step));
					yield* revoking.opened;
					// Only a hanging revocation waits for its own limit.
					yield* TestClock.adjust("5 seconds");
					assert.strictEqual(yield* Fiber.join(fiber), "wrong account");
					assert.lengthOf(fake.sent, 2);
					assert.strictEqual(fake.sent[1]?.form.token, "secret-new-refresh");
				}).pipe(Effect.provide(fake.layer));
			});
		}
	}

	for (const [outcome, respond] of [
		["is answered", () => new Response(null)],
		["hangs", never],
	] as const) {
		it.effect(`an exchange interrupted meanwhile revokes its tokens, when the revocation ${outcome}`, () => {
			const validating = gate();
			const revoking = gate();
			const fake = fakeFetch((sent) => {
				if (sent.url !== ENDPOINTS.revocation) return json(answer());
				revoking.open();
				return respond();
			});
			return Effect.gen(function* () {
				const client = yield* OAuthClient.make({
					...options,
					validate: () => Effect.andThen(Effect.sync(validating.open), Effect.never),
				});
				const fiber = yield* Effect.forkChild(exchange(client));
				yield* validating.opened;
				fiber.interruptUnsafe();
				// Without the revocation the test times out here.
				yield* revoking.opened;
				yield* TestClock.adjust("5 seconds");
				assert.isTrue(Exit.hasInterrupts(yield* Fiber.await(fiber)));
				assert.lengthOf(fake.sent, 2);
				assert.strictEqual(fake.sent[1]?.form.token, "secret-new-refresh");
			}).pipe(Effect.provide(fake.layer));
		});
	}

	it.effect("takes a service from the calling step where the step has it too", () => {
		class Account extends Context.Service<Account, string>()("test/Account") {}
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const seen: Array<string> = [];
			const client = yield* OAuthClient.make({
				...options,
				validate: () => Effect.map(Account, (account) => void seen.push(account)),
			}).pipe(Effect.provideService(Account, "where it was made"));
			yield* exchange(client);
			yield* exchange(client).pipe(Effect.provideService(Account, "the step"));
			assert.deepStrictEqual(seen, ["where it was made", "the step"]);
		}).pipe(Effect.provide(fake.layer));
	});

	const limits = [
		["30 seconds by default", {}, 30],
		["the client's own timeout", { timeout: "40 seconds" }, 40],
	] as const;
	for (const [limit, over, seconds] of limits) {
		for (const [outcome, respond] of [
			["is answered", () => new Response(null)],
			["hangs", never],
		] as const) {
			for (const operation of ["exchange", "refresh"] as const) {
				it.effect(`is ended after ${limit}, after the ${operation}, when the revocation ${outcome}`, () => {
					const validating = gate();
					const revoking = gate();
					const fake = fakeFetch((sent) => {
						if (sent.url !== ENDPOINTS.revocation) return json(answer());
						revoking.open();
						return respond();
					});
					return Effect.gen(function* () {
						let saved = 0;
						const client = yield* OAuthClient.make({
							...options,
							...over,
							validate: () => Effect.andThen(Effect.sync(validating.open), Effect.never),
						});
						const step =
							operation === "exchange"
								? exchange(client)
								: client.refresh({ tokens: held, save: () => Effect.sync(() => void saved++) });
						const fiber = yield* Effect.forkChild(Effect.flip(step));
						yield* validating.opened;
						yield* TestClock.adjust(Duration.seconds(seconds - 1));
						assert.isUndefined(fiber.pollUnsafe());
						assert.lengthOf(fake.sent, 1);
						yield* TestClock.adjust("1 second");
						// Without the limit nothing is ever revoked, and the test times out here.
						yield* revoking.opened;
						yield* TestClock.adjust("5 seconds");
						const error = yield* Fiber.join(fiber);
						if (error._tag !== "OAuthRequestFailedError") return assert.fail(error._tag);
						assert.deepStrictEqual(facts(error), { operation, reason: "not_validated", status: 200 });
						assert.include(error.message, "not validated in time");
						assert.lengthOf(fake.sent, 2);
						assert.strictEqual(fake.sent[1]?.url, ENDPOINTS.revocation);
						assert.strictEqual(fake.sent[1]?.form.token, "secret-new-refresh");
						assert.strictEqual(saved, 0);
					}).pipe(Effect.provide(fake.layer));
				});
			}
		}
	}

	it.effect("a refusal keeps `save` from being called", () => {
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			let saved = 0;
			const client = yield* rejecting;
			yield* Effect.flip(client.refresh({ tokens: held, save: () => Effect.sync(() => void saved++) }));
			assert.strictEqual(saved, 0);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("its error survives a client that dies on the revocation, and a defect of its own revokes too", () => {
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const dying = HttpClient.transform(yield* HttpClient.HttpClient, (response, request) =>
				request.url === ENDPOINTS.revocation ? Effect.die("boom") : response,
			);
			const client = yield* rejecting.pipe(Effect.provideService(HttpClient.HttpClient, dying));
			assert.strictEqual(yield* Effect.flip(exchange(client)), "wrong account");

			const broken = yield* OAuthClient.make({ ...options, validate: () => Effect.die("bug") });
			assert.isTrue(Exit.hasDies(yield* Effect.exit(exchange(broken))));
			assert.strictEqual(fake.sent.at(-1)?.url, ENDPOINTS.revocation);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("runs in the caller's context: its clock is the one the step runs on", () => {
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const done = yield* Deferred.make<void>();
			const client = yield* OAuthClient.make({
				...options,
				validate: () => Effect.andThen(Deferred.succeed(done, undefined), Effect.sleep(Duration.seconds(1))),
			});
			const fiber = yield* Effect.forkChild(exchange(client));
			yield* Deferred.await(done);
			yield* TestClock.adjust("1 second");
			yield* Fiber.join(fiber);
		}).pipe(Effect.provide(Layer.fresh(fake.layer)));
	});
});
