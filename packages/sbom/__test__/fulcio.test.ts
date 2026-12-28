// The Fulcio client against an in-memory `HttpClient`. `node:crypto` is the
// independent oracle for the proof of possession.

import { verify } from "node:crypto";
import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { MetricSnapshot } from "@effected/testing";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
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

/** A key whose signature is immediate, so a test that drives the clock does no real async work. */
const stubKey: EphemeralKey = {
	publicKeyPem: "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n",
	publicKeyDer: Uint8Array.from({ length: 91 }, (_, index) => index),
	sign: () => Effect.succeed(Uint8Array.of(1, 2, 3)),
};

/** A stand-in certificate of `length` bytes that holds `key`, last, as a certificate for it would. */
const certificateFor = (key: EphemeralKey, length = 100): Uint8Array => {
	const der = new Uint8Array(length).fill(0x30);
	der.set(key.publicKeyDer, length - key.publicKeyDer.length);
	return der;
};

const LEAF = certificateFor(stubKey);

const pem = (der: Uint8Array): string =>
	`-----BEGIN CERTIFICATE-----\n${(Base64.encode(der).match(/.{1,64}/g) ?? []).join("\n")}\n-----END CERTIFICATE-----\n`;

/** What `requestCertificate` answers for `chain`: the first certificate's text as it was sent, and its DER. */
const ISSUED = { pem: pem(LEAF), der: LEAF };

const chain = { chain: { certificates: [pem(LEAF), pem(Uint8Array.of(9, 9, 9))] } };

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

/** Fulcio's answer with `der` as the leaf certificate. */
const issuing = (der: Uint8Array) => ({
	status: 200,
	body: { signedCertificateEmbeddedSct: { chain: { certificates: [pem(der)] } } },
});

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
			const key = yield* generateEphemeralKey;
			const leaf = certificateFor(key);
			const http = scripted(issuing(leaf));

			const certificate = yield* call(key).pipe(Effect.provide(http.layer));

			assert.deepStrictEqual(certificate, { pem: pem(leaf), der: leaf });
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

	it.effect("accepts either form of the certificate, with the other absent or null", () =>
		Effect.gen(function* () {
			for (const body of [
				{ signedCertificateDetachedSct: chain },
				{ signedCertificateEmbeddedSct: null, signedCertificateDetachedSct: chain },
				{ signedCertificateEmbeddedSct: chain, signedCertificateDetachedSct: null },
			]) {
				const http = scripted({ status: 201, body });
				assert.deepStrictEqual(yield* call(stubKey).pipe(Effect.provide(http.layer)), ISSUED);
			}
		}),
	);

	it.effect("gives the certificate's text exactly as Fulcio sent it", () =>
		Effect.gen(function* () {
			// No trailing newline and one long line: not what a PEM encoder would write back.
			const sentPem = `-----BEGIN CERTIFICATE-----\n${Base64.encode(LEAF)}\n-----END CERTIFICATE-----`;
			const http = scripted({
				status: 200,
				body: { signedCertificateEmbeddedSct: { chain: { certificates: [sentPem] } } },
			});
			const certificate = yield* call(stubKey).pipe(Effect.provide(http.layer));
			assert.deepStrictEqual(certificate, { pem: sentPem, der: LEAF });
		}),
	);

	it.effect("refuses a certificate that is not for the key that was sent", () =>
		Effect.gen(function* () {
			const refusal = (der: Uint8Array) =>
				Effect.flip(call(stubKey)).pipe(
					Effect.provide(scripted(issuing(der)).layer),
					Effect.map((error) => (error.cause as Error).message),
				);
			const oneByteOff = certificateFor(stubKey);
			oneByteOff.fill(0xff, 99);
			for (const der of [
				certificateFor(yield* generateEphemeralKey),
				oneByteOff,
				LEAF.subarray(0, 99),
				Uint8Array.of(0x30),
			]) {
				assert.strictEqual(yield* refusal(der), "Fulcio's certificate is not for the key that was sent");
			}

			// The key is held to the leaf: a later certificate of the chain that has it does not count.
			const certificates = [pem(certificateFor(yield* generateEphemeralKey)), pem(LEAF)];
			const http = scripted({ status: 200, body: { signedCertificateEmbeddedSct: { chain: { certificates } } } });
			const error = yield* Effect.flip(call(stubKey)).pipe(Effect.provide(http.layer));
			assert.strictEqual((error.cause as Error).message, "Fulcio's certificate is not for the key that was sent");
		}),
	);

	it.effect("refuses a certificate larger than 16 KiB, and takes one of exactly that", () =>
		Effect.gen(function* () {
			const limit = 16 * 1024;
			const largest = certificateFor(stubKey, limit);
			const taken = yield* call(stubKey).pipe(Effect.provide(scripted(issuing(largest)).layer));
			assert.strictEqual(taken.der.length, limit);

			const http = scripted(issuing(certificateFor(stubKey, limit + 1)));
			const error = yield* Effect.flip(call(stubKey)).pipe(Effect.provide(http.layer));
			assert.strictEqual((error.cause as Error).message, "Fulcio's certificate is larger than 16 KiB");
			assert.strictEqual(http.sent.length, 1);
		}),
	);

	it.effect("says what Fulcio said when it refuses, on one line and cut short", () =>
		Effect.gen(function* () {
			const refusal = (body: unknown) =>
				Effect.flip(call(stubKey)).pipe(
					Effect.provide(scripted({ status: 400, body }).layer),
					Effect.map((error) => (error.cause as Error).message),
				);
			assert.strictEqual(
				yield* refusal({
					code: 3,
					message: "There was an error\r\n::error::processing\u001b[31m the token",
					details: [],
				}),
				"Fulcio answered with status 400 (code 3: There was an error ::error::processing [31m the token)",
			);
			assert.strictEqual(yield* refusal({ code: 3 }), "Fulcio answered with status 400 (code 3)");
			assert.strictEqual(yield* refusal({ message: "no" }), "Fulcio answered with status 400 (no)");
			assert.strictEqual(
				yield* refusal({ message: "x".repeat(10_000) }),
				`Fulcio answered with status 400 (${"x".repeat(500)})`,
			);
			// A body that is not the error shape, or is over the cap, leaves the status.
			for (const body of ["<html>", { code: "3" }, { message: "x".repeat(2 * 1024 * 1024) }]) {
				assert.strictEqual(yield* refusal(body), "Fulcio answered with status 400");
			}
		}),
	);

	it.effect("reports the status alone when the refusal repeats the token or a segment of it", () =>
		Effect.gen(function* () {
			const [header, payload, signature] = TOKEN.split(".");
			const echoes = [TOKEN, header, payload, signature, `${payload?.slice(0, 20)}\n${payload?.slice(20)}`];
			for (const echo of echoes) {
				const http = scripted({ status: 400, body: { code: 3, message: `could not parse "${echo}"` } });
				const layers = [http.client, HttpClient.filterStatusOk(http.client)];
				for (const client of layers) {
					const error = yield* Effect.flip(call(stubKey)).pipe(Effect.provideService(HttpClient.HttpClient, client));
					assert.strictEqual((error.cause as Error).message, "Fulcio answered with status 400");
				}
			}
		}),
	);

	it.effect("reports the status alone when the refusal repeats the token or a segment of it in base64", () =>
		Effect.gen(function* () {
			for (const secret of [TOKEN, ...TOKEN.split(".")]) {
				// What stands around the secret shifts it within the encoding's groups of three bytes.
				for (const text of [secret, `x${secret}y`, `{"token":"${secret}"}`, `??>${secret}>>?`]) {
					const padded = Buffer.from(text).toString("base64");
					const url = Buffer.from(text).toString("base64url");
					for (const echo of [padded, padded.replace(/=+$/, ""), url, `${url.slice(0, 9)}\n${url.slice(9)}`]) {
						const http = scripted({ status: 400, body: { code: 3, message: `could not parse ${echo}` } });
						const error = yield* Effect.flip(call(stubKey)).pipe(Effect.provide(http.layer));
						assert.strictEqual((error.cause as Error).message, "Fulcio answered with status 400", echo);
					}
				}
			}
			// Control: other base64 is no reason to withhold a message.
			const other = Buffer.from("some other text, as long as a segment").toString("base64");
			const http = scripted({ status: 400, body: { message: other } });
			const error = yield* Effect.flip(call(stubKey)).pipe(Effect.provide(http.layer));
			assert.strictEqual((error.cause as Error).message, `Fulcio answered with status 400 (${other})`);
		}),
	);

	it.effect("reports the status alone when the refusal repeats the token or a segment of it in hex", () =>
		Effect.gen(function* () {
			for (const secret of [TOKEN, ...TOKEN.split(".")]) {
				const hex = Buffer.from(`"${secret}"`).toString("hex");
				for (const echo of [hex, hex.toUpperCase(), `${hex.slice(0, 9)}\n${hex.slice(9)}`]) {
					const http = scripted({ status: 400, body: { code: 3, message: `could not parse ${echo}` } });
					const error = yield* Effect.flip(call(stubKey)).pipe(Effect.provide(http.layer));
					assert.strictEqual((error.cause as Error).message, "Fulcio answered with status 400", echo);
				}
			}
			// Control: other hex is no reason to withhold a message.
			const other = Buffer.from("some other text, as long as a segment").toString("hex");
			const http = scripted({ status: 400, body: { message: other } });
			const error = yield* Effect.flip(call(stubKey)).pipe(Effect.provide(http.layer));
			assert.strictEqual((error.cause as Error).message, `Fulcio answered with status 400 (${other})`);
		}),
	);

	it.effect("keeps a refusal's message when a segment of the token is empty", () =>
		Effect.gen(function* () {
			const unsigned = `${TOKEN.split(".").slice(0, 2).join(".")}.`;
			const refusal = (message: string) =>
				Effect.flip(call(stubKey, unsigned)).pipe(
					Effect.provide(scripted({ status: 400, body: { message } }).layer),
					Effect.map((error) => (error.cause as Error).message),
				);
			assert.strictEqual(yield* refusal("no signature"), "Fulcio answered with status 400 (no signature)");
			assert.strictEqual(yield* refusal(`rejected ${unsigned}`), "Fulcio answered with status 400");
		}),
	);

	it.effect("reports the status of a refusal whose body never ends, and retries a 5xx", () =>
		Effect.gen(function* () {
			for (const [status, requests] of [
				[503, 3],
				[403, 1],
			] as const) {
				let sent = 0;
				const client = HttpClient.make((request) =>
					Effect.sync(() => {
						sent++;
						return HttpClientResponse.fromWeb(request, new Response(new ReadableStream(), { status }));
					}),
				);
				const error = yield* failureAfterRetries(
					call(stubKey).pipe(Effect.provideService(HttpClient.HttpClient, client)),
				);
				assert.strictEqual((error.cause as Error).message, `Fulcio answered with status ${status}`);
				assert.strictEqual(sent, requests);
			}
		}),
	);

	it.effect("replaces a defect of the transport, which may hold the request", () =>
		Effect.gen(function* () {
			for (const client of [
				HttpClient.make((request) => Effect.die(request)),
				HttpClient.make((request) => {
					throw Object.assign(new Error(sentBody(request)), { request });
				}),
			]) {
				const exit = yield* Effect.exit(call(stubKey)).pipe(Effect.provideService(HttpClient.HttpClient, client));
				assert.isTrue(Exit.isFailure(exit));
				if (!Exit.isFailure(exit)) return;
				assert.include(Cause.pretty(exit.cause), "The HTTP client died during a request to Fulcio");
				assert.notInclude(rendered(exit.cause), TOKEN);
			}
		}),
	);

	it.effect("retries a 408 and a 429", () =>
		Effect.gen(function* () {
			for (const status of [408, 429]) {
				const http = scripted({ status }, { status }, ok);
				for (const client of [http.client, HttpClient.filterStatusOk(http.client)]) {
					http.sent.length = 0;
					const fiber = yield* Effect.forkChild(
						call(stubKey).pipe(Effect.provideService(HttpClient.HttpClient, client)),
					);
					yield* TestClock.adjust("1 minute");
					assert.deepStrictEqual(yield* Fiber.join(fiber), ISSUED);
					assert.strictEqual(http.sent.length, 3, `${status}`);
				}
			}
		}),
	);

	it.effect("fails any other 4xx without retrying it", () =>
		Effect.gen(function* () {
			for (const status of [400, 401, 403, 404, 422]) {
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

			assert.deepStrictEqual(yield* Fiber.join(fiber), ISSUED);
			assert.deepStrictEqual<unknown>(yield* MetricSnapshot.series("effected.sbom.http.retries"), [
				{ attributes: { unit: "{retry}", "http.request.method": "POST" }, state: { count: 2, incremental: true } },
			]);
		}).pipe(MetricSnapshot.isolated),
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
