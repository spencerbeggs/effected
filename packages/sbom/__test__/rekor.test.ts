// The Rekor client against an in-memory `HttpClient`. `Buffer` is the
// independent oracle for every re-encoding in the mapping.

import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import type { HttpClientRequest } from "effect/http";
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";
import { TestClock } from "effect/testing";
import type { DsseEnvelope } from "../src/internal/dsse.js";
import { createEntry } from "../src/internal/rekor.js";
import response from "./fixtures/rekor/entry.json" with { type: "json" };

const [UUID, ENTRY] = Object.entries(response)[0] as [string, (typeof response)[keyof typeof response]];

const PEM = "-----BEGIN CERTIFICATE-----\nAAECAw==\n-----END CERTIFICATE-----\n";

const PAYLOAD = '{"private":"statement"}';

const ENVELOPE: DsseEnvelope = {
	payload: new TextEncoder().encode(PAYLOAD),
	payloadType: "application/vnd.in-toto+json",
	signature: Uint8Array.of(48, 3, 2, 1, 1),
};

const base64 = (text: string, from: BufferEncoding = "utf8"): string => Buffer.from(text, from).toString("base64");

/** The fixture's entry as a bundle carries it, in the order the library writes it. */
const MAPPED = {
	logIndex: "700000000",
	logId: { keyId: base64(ENTRY.logID, "hex") },
	kindVersion: { kind: "dsse", version: "0.0.1" },
	integratedTime: "1763058895",
	inclusionPromise: { signedEntryTimestamp: ENTRY.verification.signedEntryTimestamp },
	inclusionProof: {
		logIndex: "578095738",
		rootHash: base64(ENTRY.verification.inclusionProof.rootHash, "hex"),
		treeSize: "4225160524",
		hashes: ENTRY.verification.inclusionProof.hashes.map((hash) => base64(hash, "hex")),
		checkpoint: { envelope: ENTRY.verification.inclusionProof.checkpoint },
	},
	canonicalizedBody: ENTRY.body,
};

/** One scripted answer: a status with a JSON or text body, or a connection that fails. */
type Answer =
	{ readonly status: number; readonly body?: unknown; readonly headers?: Record<string, string> } | "unreachable";

interface Sent {
	readonly request: HttpClientRequest.HttpClientRequest;
	readonly url: string;
	readonly redirect: string | undefined;
}

/** A client that records every request and answers from `answers`, repeating the last. */
const scripted = (...answers: ReadonlyArray<Answer>) => {
	const sent: Array<Sent> = [];
	const client = HttpClient.make((request, url, _signal, fiber) =>
		Effect.suspend(() => {
			const init = fiber.context.mapUnsafe.get(FetchHttpClient.RequestInit.key) as RequestInit | undefined;
			sent.push({ request, url: url.toString(), redirect: init?.redirect });
			const answer = answers[Math.min(sent.length, answers.length) - 1];
			if (answer === undefined || answer === "unreachable") {
				const reason = new HttpClientError.TransportError({ request, description: "unreachable" });
				return Effect.fail(new HttpClientError.HttpClientError({ reason }));
			}
			const body = typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body ?? {});
			const answerInit = {
				status: answer.status,
				...(answer.headers === undefined ? {} : { headers: answer.headers }),
			};
			return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body, answerInit)));
		}),
	);
	return { sent, client, layer: Layer.succeed(HttpClient.HttpClient, client) };
};

const created = { status: 201, body: response };

const conflict = { status: 409, headers: { location: `/api/v1/log/entries/${UUID}` } };

const call = (envelope: DsseEnvelope = ENVELOPE) =>
	createEntry({ baseUrl: "https://rekor.test", envelope, certificatePem: PEM });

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

const assertNoPayload = (error: unknown): void => {
	assert.notInclude(rendered(error), PAYLOAD);
	assert.notInclude(rendered(error), base64(PAYLOAD));
};

/** Runs `effect` past every retry delay, then gives its failure. */
const failureAfterRetries = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const fiber = yield* Effect.forkChild(Effect.flip(effect));
		yield* TestClock.adjust("1 minute");
		return yield* Fiber.join(fiber);
	});

/** The fixture's response with its one entry changed. */
const answered = (change: (entry: Record<string, unknown>) => void) => {
	const entry: Record<string, unknown> = structuredClone(ENTRY);
	change(entry);
	return { status: 201, body: { [UUID]: entry } };
};

const verification = (entry: Record<string, unknown>) => entry.verification as Record<string, unknown>;

describe("createEntry", () => {
	it.effect("posts the envelope and the certificate as a dsse entry", () =>
		Effect.gen(function* () {
			const http = scripted(created);

			yield* call().pipe(Effect.provide(http.layer));

			assert.strictEqual(http.sent.length, 1);
			const request = http.sent[0]?.request;
			assert.isDefined(request);
			if (request === undefined) return;
			assert.strictEqual(request.method, "POST");
			assert.strictEqual(request.url, "https://rekor.test/api/v1/log/entries");
			assert.strictEqual(request.headers["content-type"], "application/json");
			assert.strictEqual(request.headers.accept, "application/json");
			// The exact text: member names, order and no empty `keyid`.
			const envelope = `{"payload":"${base64(PAYLOAD)}","payloadType":"application/vnd.in-toto+json","signatures":[{"sig":"MAMCAQE="}]}`;
			assert.strictEqual(
				sentBody(request),
				JSON.stringify({
					apiVersion: "0.0.1",
					kind: "dsse",
					spec: { proposedContent: { envelope, verifiers: [base64(PEM)] } },
				}),
			);
		}),
	);

	it.effect("leaves an empty payload and payload type out of the envelope", () =>
		Effect.gen(function* () {
			const http = scripted(created);

			yield* call({ ...ENVELOPE, payload: new Uint8Array(), payloadType: "" }).pipe(Effect.provide(http.layer));

			const request = http.sent[0]?.request;
			assert.isDefined(request);
			if (request === undefined) return;
			const envelope: string = JSON.parse(sentBody(request)).spec.proposedContent.envelope;
			assert.strictEqual(envelope, '{"signatures":[{"sig":"MAMCAQE="}]}');
		}),
	);

	it.effect("sends a payload that is not ASCII, nor even text, byte for byte", () =>
		Effect.gen(function* () {
			const payload = Uint8Array.of(...new TextEncoder().encode("zoë 署名 🔏"), 0x00, 0xff, 0xc3, 0x0a);
			const http = scripted(created);

			yield* call({ ...ENVELOPE, payload }).pipe(Effect.provide(http.layer));

			const request = http.sent[0]?.request;
			assert.isDefined(request);
			if (request === undefined) return;
			const envelope = JSON.parse(JSON.parse(sentBody(request)).spec.proposedContent.envelope);
			assert.deepStrictEqual([...Buffer.from(envelope.payload, "base64")], [...payload]);
		}),
	);

	it.effect("maps the entry into the form a bundle carries", () =>
		Effect.gen(function* () {
			const http = scripted(created);
			const entry = yield* call().pipe(Effect.provide(http.layer));
			assert.deepStrictEqual(entry, MAPPED);
			assert.strictEqual(JSON.stringify(entry), JSON.stringify(MAPPED));
		}),
	);

	it.effect("leaves zero counts and an empty hash list out, as the bundle's protobuf JSON does", () =>
		Effect.gen(function* () {
			const http = scripted(
				answered((entry) => {
					entry.logIndex = 0;
					entry.integratedTime = 0;
					const proof = verification(entry).inclusionProof as Record<string, unknown>;
					proof.logIndex = 0;
					proof.treeSize = 0;
					proof.hashes = [];
				}),
			);

			const entry = yield* call().pipe(Effect.provide(http.layer));

			const { logIndex: _a, integratedTime: _b, inclusionProof, ...rest } = MAPPED;
			const { logIndex: _c, treeSize: _d, hashes: _e, ...proof } = inclusionProof;
			assert.deepStrictEqual(entry, { ...rest, inclusionProof: proof });
		}),
	);

	it.effect("has no inclusion proof when Rekor sent none", () =>
		Effect.gen(function* () {
			const http = scripted(
				answered((entry) => {
					delete verification(entry).inclusionProof;
				}),
			);

			const entry = yield* call().pipe(Effect.provide(http.layer));

			const { inclusionProof: _, ...rest } = MAPPED;
			assert.deepStrictEqual(entry, rest);
			assert.notProperty(entry, "inclusionProof");
		}),
	);

	it.effect("reads the existing entry a 409 names", () =>
		Effect.gen(function* () {
			const http = scripted(conflict, { status: 200, body: response });

			const entry = yield* call().pipe(Effect.provide(http.layer));

			assert.deepStrictEqual(entry, MAPPED);
			assert.strictEqual(http.sent.length, 2);
			assert.strictEqual(http.sent[1]?.request.method, "GET");
			assert.strictEqual(http.sent[1]?.url, `https://rekor.test/api/v1/log/entries/${UUID}`);
			assert.strictEqual(http.sent[1]?.request.headers.accept, "application/json");
		}),
	);

	it.effect("reads the existing entry when a filtering client turned the 409 into an error", () =>
		Effect.gen(function* () {
			const http = scripted(conflict, { status: 200, body: response });
			const entry = yield* call().pipe(
				Effect.provideService(HttpClient.HttpClient, HttpClient.filterStatusOk(http.client)),
			);
			assert.deepStrictEqual(entry, MAPPED);
			assert.strictEqual(http.sent.length, 2);
		}),
	);

	it.effect("fails a 409 that names no entry, and asks for nothing else", () =>
		Effect.gen(function* () {
			const unusable = "Rekor answered with status 409 and a Location that names no entry";
			const cases = [
				[undefined, "Rekor answered with status 409"],
				["", unusable],
				["/api/v1/log/entries/", unusable],
				["/api/v1/log/entries/..", unusable],
				["/x/abc?a=1", unusable],
			] as const;
			for (const [location, sentence] of cases) {
				const http = scripted({ status: 409, ...(location === undefined ? {} : { headers: { location } }) }, created);
				const error = yield* failureAfterRetries(call().pipe(Effect.provide(http.layer)));
				assert.strictEqual(error._tag, "RekorFailure");
				assert.strictEqual((error.cause as Error).message, sentence, `${location}`);
				assert.strictEqual(http.sent.length, 1, `${location}`);
			}
		}),
	);

	it.effect("asks its own Rekor for an entry whose Location is on another origin", () =>
		Effect.gen(function* () {
			const elsewhere = { status: 409, headers: { location: `https://elsewhere.test/api/v1/log/entries/${UUID}` } };
			const http = scripted(elsewhere, { status: 200, body: response });

			const entry = yield* call().pipe(Effect.provide(http.layer));

			assert.deepStrictEqual(entry, MAPPED);
			assert.deepStrictEqual(
				http.sent.map(({ url }) => url),
				["https://rekor.test/api/v1/log/entries", `https://rekor.test/api/v1/log/entries/${UUID}`],
			);
		}),
	);

	it.effect("fails when the existing entry cannot be read", () =>
		Effect.gen(function* () {
			const http = scripted(conflict, { status: 404 });
			const error = yield* failureAfterRetries(call().pipe(Effect.provide(http.layer)));
			assert.include(rendered(error), "404");
			assert.strictEqual(http.sent.length, 2);
		}),
	);

	it.effect("fails an answer that lacks what a bundle needs, never giving a partial entry", () =>
		Effect.gen(function* () {
			const answers: ReadonlyArray<Answer> = [
				answered((entry) => {
					delete verification(entry).signedEntryTimestamp;
				}),
				answered((entry) => {
					verification(entry).signedEntryTimestamp = "";
				}),
				answered((entry) => {
					delete entry.verification;
				}),
				answered((entry) => {
					delete entry.logID;
				}),
				answered((entry) => {
					entry.logID = "";
				}),
				answered((entry) => {
					entry.logID = "not hex";
				}),
				answered((entry) => {
					entry.body = Buffer.from("not json").toString("base64");
				}),
				...['{"kind":"dsse"}', '{"kind":"","apiVersion":"0.0.1"}', '{"kind":"dsse","apiVersion":""}'].map((body) =>
					answered((entry) => {
						entry.body = base64(body);
					}),
				),
				...[
					{ rootHash: "not hex" },
					{ rootHash: "abc" },
					{ hashes: ["not hex"] },
					{ hashes: ["abc"] },
					{ checkpoint: undefined },
				].map((change) =>
					answered((entry) => {
						Object.assign(verification(entry).inclusionProof as Record<string, unknown>, change);
					}),
				),
				answered((entry) => {
					entry.logIndex = 1.5;
				}),
				answered((entry) => {
					entry.integratedTime = 2 ** 60;
				}),
				{ status: 201, body: {} },
				{ status: 201, body: { [UUID]: ENTRY, other: ENTRY } },
				{ status: 201, body: `not json ${base64(PAYLOAD)}` },
				{ status: 201, body: "x".repeat(2 * 1024 * 1024) },
			];
			for (const [index, answer] of answers.entries()) {
				const http = scripted(answer);
				const error = yield* failureAfterRetries(call().pipe(Effect.provide(http.layer)));
				assert.strictEqual(error._tag, "RekorFailure", `${index}`);
				assertNoPayload(error);
				assert.strictEqual(http.sent.length, 1, `${index}`);
			}
		}),
	);

	it.effect("asks the transport not to follow redirects, and sends no trace context", () =>
		Effect.gen(function* () {
			const http = scripted({ status: 307 });

			const error = yield* Effect.flip(call()).pipe(Effect.provide(http.layer), Effect.withSpan("caller"));

			assert.strictEqual(http.sent.length, 1);
			assert.strictEqual(http.sent[0]?.redirect, "manual");
			assert.isUndefined(http.sent[0]?.request.headers.traceparent);
			assert.isUndefined(http.sent[0]?.request.headers.b3);
			assert.include(rendered(error), "307");
		}),
	);

	it.effect("fails a 4xx that is no 408 or 429 without retrying it", () =>
		Effect.gen(function* () {
			for (const status of [400, 401, 403, 404, 422]) {
				const http = scripted({ status, body: { message: `rejected ${base64(PAYLOAD)}` } });
				const error = yield* failureAfterRetries(call().pipe(Effect.provide(http.layer)));
				assert.strictEqual(error._tag, "RekorFailure");
				assert.include(rendered(error), String(status));
				assertNoPayload(error);
				assert.strictEqual(http.sent.length, 1, `${status}`);
			}
		}),
	);

	it.effect("says what Rekor said when it refuses, unless that repeats the payload", () =>
		Effect.gen(function* () {
			const refusal = (message: string) =>
				Effect.flip(call()).pipe(
					Effect.provide(scripted({ status: 400, body: { code: 400, message } }).layer),
					Effect.map((error) => (error.cause as Error).message),
				);
			assert.strictEqual(
				yield* refusal("verifying signature"),
				"Rekor answered with status 400 (code 400: verifying signature)",
			);
			const hex = Buffer.from(PAYLOAD).toString("hex");
			for (const echo of [PAYLOAD, base64(PAYLOAD), hex, hex.toUpperCase()]) {
				assert.strictEqual(yield* refusal(`rejected ${echo}`), "Rekor answered with status 400");
			}
			// A payload whose base64 has the characters that base64url writes differently.
			const payload = '{"a":"??>>~~ÿÿ"}';
			const url = Buffer.from(payload).toString("base64url");
			assert.match(url, /[-_]/);
			const http = scripted({ status: 400, body: { code: 400, message: `rejected ${url}` } });
			const error = yield* Effect.flip(call({ ...ENVELOPE, payload: new TextEncoder().encode(payload) })).pipe(
				Effect.provide(http.layer),
			);
			assert.strictEqual((error.cause as Error).message, "Rekor answered with status 400");
		}),
	);

	it.effect("retries a 5xx and a lost connection with a growing delay", () =>
		Effect.gen(function* () {
			const http = scripted({ status: 503 }, "unreachable", created);
			const fiber = yield* Effect.forkChild(call().pipe(Effect.provide(http.layer)));

			yield* TestClock.adjust("499 millis");
			assert.strictEqual(http.sent.length, 1);
			yield* TestClock.adjust("1 millis");
			assert.strictEqual(http.sent.length, 2);
			yield* TestClock.adjust("999 millis");
			assert.strictEqual(http.sent.length, 2);
			yield* TestClock.adjust("1 millis");
			assert.strictEqual(http.sent.length, 3);

			assert.deepStrictEqual(yield* Fiber.join(fiber), MAPPED);
		}),
	);

	it.effect("gives up after two retries, keeping the payload out of the failure", () =>
		Effect.gen(function* () {
			for (const answer of [{ status: 500 }, "unreachable"] as const) {
				const http = scripted(answer);
				const error = yield* failureAfterRetries(call().pipe(Effect.provide(http.layer)));
				assert.strictEqual(error._tag, "RekorFailure");
				assertNoPayload(error);
				assert.strictEqual(http.sent.length, 3);
			}
		}),
	);
});
