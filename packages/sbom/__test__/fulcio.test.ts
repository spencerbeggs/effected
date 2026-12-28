// The Fulcio client against an in-memory `HttpClient`. `node:crypto` is the
// independent oracle for the proof of possession.

import { verify } from "node:crypto";
import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Fiber from "effect/Fiber";
import type { HttpClientRequest } from "effect/http";
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import { TestClock } from "effect/testing";
import type { EphemeralKey } from "../src/internal/ecdsa.js";
import { generateEphemeralKey } from "../src/internal/ecdsa.js";
import { requestCertificate, tokenSubject } from "../src/internal/fulcio.js";

const jwt = (claims: unknown): string =>
	[Base64Url.encode('{"alg":"RS256"}'), Base64Url.encode(JSON.stringify(claims)), "c2lnbmF0dXJl"].join(".");

const TOKEN = jwt({ sub: "repo:effected-dev/effected:ref:refs/heads/main" });

const LEAF = Uint8Array.from({ length: 100 }, (_, index) => index);

const pem = (der: Uint8Array): string =>
	`-----BEGIN CERTIFICATE-----\n${(Base64.encode(der).match(/.{1,64}/g) ?? []).join("\n")}\n-----END CERTIFICATE-----\n`;

const chain = { chain: { certificates: [pem(LEAF), pem(Uint8Array.of(9, 9, 9))] } };

/** A key whose signature is immediate, so a test that drives the clock does no real async work. */
const stubKey: EphemeralKey = {
	publicKeyPem: "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n",
	sign: () => Effect.succeed(Uint8Array.of(1, 2, 3)),
};

/** One scripted answer: a status with a JSON or text body, or a connection that fails. */
type Answer = { readonly status: number; readonly body?: unknown } | "unreachable";

interface Sent {
	readonly request: HttpClientRequest.HttpClientRequest;
	readonly redirect: string | undefined;
}

/** A client that records every request and answers from `answers`, repeating the last. */
const scripted = (...answers: ReadonlyArray<Answer>) => {
	const sent: Array<Sent> = [];
	const client = HttpClient.make((request, _url, _signal, fiber) =>
		Effect.suspend(() => {
			const init = fiber.context.mapUnsafe.get(FetchHttpClient.RequestInit.key) as RequestInit | undefined;
			sent.push({ request, redirect: init?.redirect });
			const answer = answers[Math.min(sent.length, answers.length) - 1];
			if (answer === undefined || answer === "unreachable") {
				const reason = new HttpClientError.TransportError({ request, description: "unreachable" });
				return Effect.fail(new HttpClientError.HttpClientError({ reason }));
			}
			const body = typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body ?? {});
			return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body, { status: answer.status })));
		}),
	);
	return { sent, client, layer: Layer.succeed(HttpClient.HttpClient, client) };
};

const ok = { status: 200, body: { signedCertificateEmbeddedSct: chain } };

const call = (key: EphemeralKey, token: string = TOKEN) =>
	requestCertificate({ baseUrl: "https://fulcio.test", token: Redacted.make(token), key });

const sentBody = (request: HttpClientRequest.HttpClientRequest): string => {
	assert.strictEqual(request.body._tag, "Uint8Array");
	return request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
};

/** Every string a value holds at any depth, with bytes read as text: a request body is bytes. */
const held = (value: unknown, seen: Set<unknown> = new Set()): Array<string> => {
	if (typeof value === "string") return [value];
	if (value instanceof Uint8Array) return [new TextDecoder().decode(value)];
	if (typeof value !== "object" || value === null || seen.has(value)) return [];
	seen.add(value);
	return Reflect.ownKeys(value).flatMap((key) => held(Reflect.get(value, key), seen));
};

/** Everything a failure holds or shows when it is printed or inspected. */
const rendered = (error: unknown): string => [String(error), inspect(error, { depth: 20 }), ...held(error)].join("\n");

/** Runs `effect` past every retry delay, then gives its failure. */
const failureAfterRetries = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const fiber = yield* Effect.forkChild(Effect.flip(effect));
		yield* TestClock.adjust("1 minute");
		return yield* Fiber.join(fiber);
	});

describe("tokenSubject", () => {
	it("prefers a verified email over sub", () => {
		const token = jwt({ sub: "1234", email: "dev@example.com", email_verified: true });
		assert.deepStrictEqual(tokenSubject(token), Result.succeed("dev@example.com"));
	});

	it("refuses an email the issuer did not verify", () => {
		assert.isTrue(Result.isFailure(tokenSubject(jwt({ sub: "1234", email: "dev@example.com" }))));
		const unverified = jwt({ sub: "1234", email: "dev@example.com", email_verified: false });
		assert.isTrue(Result.isFailure(tokenSubject(unverified)));
	});

	it("falls back to sub when email is absent, null or empty", () => {
		for (const email of [undefined, null, ""]) {
			assert.deepStrictEqual(tokenSubject(jwt({ sub: "1234", email })), Result.succeed("1234"));
		}
	});

	it("reads a payload that is not ASCII", () => {
		assert.deepStrictEqual(tokenSubject(jwt({ sub: "zoë?>~" })), Result.succeed("zoë?>~"));
	});

	it("fails without the token in the failure text", () => {
		const malformed = [
			"only.two",
			`${TOKEN}.extra`,
			"a.!!!.c",
			`a.${Base64Url.encode("secret not json")}.c`,
			jwt({ email_verified: true }),
			jwt({ sub: 42 }),
			jwt(null),
		];
		for (const token of malformed) {
			const result = tokenSubject(token);
			assert.isTrue(Result.isFailure(result), token);
			if (Result.isFailure(result)) {
				assert.notInclude(result.failure, token);
				assert.notInclude(result.failure, "secret");
			}
		}
	});
});

describe("requestCertificate", () => {
	it.effect("posts the token, the public key and a proof of possession", () =>
		Effect.gen(function* () {
			const http = scripted(ok);
			const key = yield* generateEphemeralKey;

			const certificate = yield* call(key).pipe(Effect.provide(http.layer));

			assert.deepStrictEqual(certificate, LEAF);
			assert.strictEqual(http.sent.length, 1);
			const request = http.sent[0]?.request;
			assert.isDefined(request);
			if (request === undefined) return;
			assert.strictEqual(request.method, "POST");
			assert.strictEqual(request.url, "https://fulcio.test/api/v2/signingCert");
			assert.strictEqual(request.headers["content-type"], "application/json");

			const text = sentBody(request);
			const proof: string = JSON.parse(text).publicKeyRequest.proofOfPossession;
			// The exact text: member names, order and nothing else.
			assert.strictEqual(
				text,
				JSON.stringify({
					credentials: { oidcIdentityToken: TOKEN },
					publicKeyRequest: {
						publicKey: { algorithm: "ECDSA", content: key.publicKeyPem },
						proofOfPossession: proof,
					},
				}),
			);
			const signature = Result.getOrThrow(Base64.decode(proof));
			const subject = new TextEncoder().encode("repo:effected-dev/effected:ref:refs/heads/main");
			assert.isTrue(verify("sha256", subject, key.publicKeyPem, signature));
		}),
	);

	it.effect("asks the transport not to follow redirects, and sends no trace context", () =>
		Effect.gen(function* () {
			const http = scripted({ status: 307 });

			const error = yield* Effect.flip(call(stubKey)).pipe(Effect.provide(http.layer), Effect.withSpan("caller"));

			assert.strictEqual(http.sent.length, 1);
			assert.strictEqual(http.sent[0]?.redirect, "manual");
			assert.isUndefined(http.sent[0]?.request.headers.traceparent);
			assert.isUndefined(http.sent[0]?.request.headers.b3);
			assert.include(rendered(error), "307");
		}),
	);

	it.effect("accepts the detached form when the embedded form is absent", () =>
		Effect.gen(function* () {
			const http = scripted({ status: 201, body: { signedCertificateDetachedSct: chain } });
			assert.deepStrictEqual(yield* call(stubKey).pipe(Effect.provide(http.layer)), LEAF);
		}),
	);

	it.effect("fails a 4xx without retrying it", () =>
		Effect.gen(function* () {
			for (const status of [400, 401, 429]) {
				const http = scripted({ status, body: { message: `rejected ${TOKEN}` } });
				const error = yield* failureAfterRetries(call(stubKey).pipe(Effect.provide(http.layer)));
				assert.strictEqual(error._tag, "FulcioFailure");
				assert.include(rendered(error), String(status));
				assert.notInclude(rendered(error), TOKEN);
				assert.strictEqual(http.sent.length, 1, `${status}`);
			}
		}),
	);

	it.effect("reads a status a filtering client turned into an error as that status", () =>
		Effect.gen(function* () {
			const http = scripted({ status: 400 });
			const error = yield* failureAfterRetries(
				call(stubKey).pipe(Effect.provideService(HttpClient.HttpClient, HttpClient.filterStatusOk(http.client))),
			);
			assert.include(rendered(error), "400");
			assert.notInclude(rendered(error), TOKEN);
			assert.strictEqual(http.sent.length, 1);
		}),
	);

	it.effect("retries a 5xx and a lost connection with a growing delay", () =>
		Effect.gen(function* () {
			const http = scripted({ status: 503 }, "unreachable", ok);
			const fiber = yield* Effect.forkChild(call(stubKey).pipe(Effect.provide(http.layer)));

			yield* TestClock.adjust("499 millis");
			assert.strictEqual(http.sent.length, 1);
			yield* TestClock.adjust("1 millis");
			assert.strictEqual(http.sent.length, 2);
			yield* TestClock.adjust("999 millis");
			assert.strictEqual(http.sent.length, 2);
			yield* TestClock.adjust("1 millis");
			assert.strictEqual(http.sent.length, 3);

			assert.deepStrictEqual(yield* Fiber.join(fiber), LEAF);
		}),
	);

	it.effect("gives up after two retries, keeping the token out of the failure", () =>
		Effect.gen(function* () {
			for (const answer of [{ status: 500 }, "unreachable"] as const) {
				const http = scripted(answer);
				const error = yield* failureAfterRetries(call(stubKey).pipe(Effect.provide(http.layer)));
				assert.strictEqual(error._tag, "FulcioFailure");
				assert.notInclude(rendered(error), TOKEN);
				assert.strictEqual(http.sent.length, 3);
			}
		}),
	);

	it.effect("fails on an empty chain, a missing certificate or an undecodable body", () =>
		Effect.gen(function* () {
			const bodies: ReadonlyArray<unknown> = [
				{ signedCertificateEmbeddedSct: { chain: { certificates: [] } } },
				{},
				{ signedCertificateEmbeddedSct: { chain: { certificates: ["not a certificate"] } } },
				{
					signedCertificateEmbeddedSct: {
						chain: { certificates: ["-----BEGIN CERTIFICATE-----\n!!!!\n-----END CERTIFICATE-----\n"] },
					},
				},
				{ signedCertificateEmbeddedSct: { chain: { certificates: TOKEN } } },
				`not json ${TOKEN}`,
				"x".repeat(2 * 1024 * 1024),
			];
			for (const body of bodies) {
				const http = scripted({ status: 200, body });
				const error = yield* failureAfterRetries(call(stubKey).pipe(Effect.provide(http.layer)));
				assert.strictEqual(error._tag, "FulcioFailure");
				assert.notInclude(rendered(error), TOKEN);
				assert.strictEqual(http.sent.length, 1);
			}
		}),
	);

	it.effect("sends nothing for a token it cannot read", () =>
		Effect.gen(function* () {
			const http = scripted(ok);
			const error = yield* Effect.flip(call(stubKey, "only.two")).pipe(Effect.provide(http.layer));
			assert.strictEqual(error._tag, "FulcioFailure");
			assert.notInclude(rendered(error), "only.two");
			assert.strictEqual(http.sent.length, 0);
		}),
	);
});
