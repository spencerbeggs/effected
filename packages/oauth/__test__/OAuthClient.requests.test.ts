// How a request is sent: once, within its limits, and with nothing of the caller's added.
import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import type { OAuthRequestFailed } from "../src/index.js";
import { OAuthClient } from "../src/index.js";
import { ENDPOINTS, answer, exchange, options, plain, refresh, revoke } from "./support/client.js";
import { fakeFetch, gate, json, never } from "./support/fetch.js";

/** The steps, each answering its failed request alone: `OAuthExpired` fails the test that meets it. */
const only = <A, E>(step: Effect.Effect<A, E>) =>
	step as Effect.Effect<unknown, unknown> as Effect.Effect<unknown, OAuthRequestFailed>;
const steps: ReadonlyArray<
	readonly [OAuthRequestFailed["operation"], (client: OAuthClient) => Effect.Effect<unknown, OAuthRequestFailed>]
> = [
	["exchange", (client) => only(exchange(client))],
	["refresh", (client) => only(refresh(client))],
	["revoke", (client) => only(revoke(client))],
];

const works = () => fakeFetch((sent) => (sent.url === ENDPOINTS.revocation ? new Response(null) : json(answer())));

describe("the size limit of an answer: 64 KiB", () => {
	const LIMIT = 65_536;
	/** JSON padded with spaces, which JSON allows, to exactly `bytes` bytes. */
	const sized = (value: unknown, bytes: number) => JSON.stringify(value).padEnd(bytes, " ");

	it.effect("reads an answer of exactly the limit", () => {
		const fake = fakeFetch(() => new Response(sized(answer(), LIMIT)));
		return Effect.gen(function* () {
			yield* exchange(yield* plain);
		}).pipe(Effect.provide(fake.layer));
	});

	for (const [how, headers] of [
		["declares", { "content-length": String(LIMIT + 1) }],
		["streams", {}],
	] as const) {
		it.effect(`does not read an answer that ${how} one byte more: only its status is known`, () => {
			let status = 200;
			const fake = fakeFetch(
				() => new Response(sized({ ...answer(), error: "invalid_grant" }, LIMIT + 1), { status, headers }),
			);
			return Effect.gen(function* () {
				const client = yield* plain;
				for (const [, run] of steps.slice(0, 2)) {
					const error = yield* Effect.flip(run(client));
					assert.strictEqual(error.reason, "unreadable_answer");
				}
				status = 400;
				for (const [, run] of steps) {
					const error = yield* Effect.flip(run(client));
					assert.strictEqual(error._tag, "OAuthRequestFailed");
					assert.deepStrictEqual([error.reason, error.status, error.error], ["refused", 400, undefined]);
				}
			}).pipe(Effect.provide(fake.layer));
		});
	}

	// Nothing reads a body refused for its declared length, so the request has to be ended or its connection stays open.
	for (const status of [200, 400]) {
		it.effect(`ends the request of a ${status} it refuses for its declared length`, () => {
			const fake = fakeFetch(
				() => new Response(new ReadableStream(), { status, headers: { "content-length": "70000" } }),
			);
			return Effect.gen(function* () {
				const client = yield* plain;
				for (const [, run] of steps) yield* Effect.exit(run(client));
				assert.deepStrictEqual(
					fake.sent.map(({ signal }) => signal?.aborted),
					[true, true, true],
				);
			}).pipe(Effect.provide(fake.layer));
		});
	}
});

describe("the time limit", () => {
	/** Headers arrive and the body never ends. */
	const stalled = () => new Response(new ReadableStream(), { status: 200 });

	for (const [operation, run] of steps) {
		for (const [where, respond] of [
			["never answers", never],
			["never finishes its answer", stalled],
		] as const) {
			it.effect(`ends the ${operation} after 30 seconds when the issuer ${where}`, () => {
				const arrived = gate();
				const fake = fakeFetch(() => {
					arrived.open();
					return respond();
				});
				return Effect.gen(function* () {
					const fiber = yield* Effect.forkChild(Effect.flip(Effect.uninterruptible(run(yield* plain))));
					yield* arrived.opened;
					yield* TestClock.adjust("29 seconds");
					assert.isUndefined(fiber.pollUnsafe());
					yield* TestClock.adjust("1 second");
					const error = yield* Fiber.join(fiber);
					assert.deepStrictEqual([error.operation, error.reason], [operation, "no_answer"]);
					assert.isTrue(fake.sent[0]?.signal?.aborted);
				}).pipe(Effect.provide(fake.layer));
			});
		}
	}

	it.effect("is the caller's to set", () => {
		const arrived = gate();
		const fake = fakeFetch(() => {
			arrived.open();
			return never();
		});
		return Effect.gen(function* () {
			const hasty = yield* OAuthClient.make({ ...options, timeout: "2 seconds" });
			const fiber = yield* Effect.forkChild(Effect.flip(exchange(hasty)));
			yield* arrived.opened;
			yield* TestClock.adjust("2 seconds");
			assert.strictEqual((yield* Fiber.join(fiber)).reason, "no_answer");
		}).pipe(Effect.provide(fake.layer));
	});
});

describe("a request without an answer", () => {
	const coded = (code: string, cause?: unknown) => Object.assign(new Error("lost", { cause }), { code });
	const wrapped = (cause: unknown) => new TypeError("fetch failed", { cause });
	const failing = (error: unknown) =>
		fakeFetch(() => {
			throw error;
		});
	const reasonOf = (error: unknown) =>
		Effect.gen(function* () {
			return (yield* Effect.flip(refresh(yield* plain))) as OAuthRequestFailed;
		}).pipe(
			Effect.map(({ reason }) => reason),
			Effect.provide(failing(error).layer),
		);

	for (const code of [
		"ENOTFOUND",
		"EAI_AGAIN",
		"ECONNREFUSED",
		"ENETUNREACH",
		"EHOSTUNREACH",
		"UND_ERR_CONNECT_TIMEOUT",
	]) {
		it.effect(`was not sent on ${code}`, () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* reasonOf(wrapped(coded(code))), "not_sent");
				assert.strictEqual(yield* reasonOf(coded(code)), "not_sent");
			}),
		);
	}

	const all = (...members: ReadonlyArray<unknown>) =>
		// Node gives the aggregate its first member's code.
		Object.assign(new AggregateError(members), { code: "ECONNREFUSED" });
	const cyclic = coded("ECONNREFUSED");
	cyclic.cause = cyclic;

	it.effect("was not sent when every address refused the connection", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* reasonOf(wrapped(all(coded("ECONNREFUSED"), coded("ENETUNREACH")))), "not_sent");
		}),
	);

	const inDoubt: ReadonlyArray<readonly [string, unknown]> = [
		["a reset connection", wrapped(coded("ECONNRESET"))],
		["a timeout of the socket", wrapped(coded("ETIMEDOUT"))],
		["an error with no code", wrapped(new Error("lost"))],
		["an error with no cause", new TypeError("fetch failed")],
		["one address that may have been reached", wrapped(all(coded("ECONNREFUSED"), coded("ETIMEDOUT")))],
		["an aggregate that names no error", wrapped(all())],
		["a listed code over an unlisted one", wrapped(coded("ECONNREFUSED", coded("ECONNRESET")))],
		["an unlisted code over a listed one", wrapped(coded("UND_ERR_SOCKET", coded("ECONNREFUSED")))],
		[
			"an aggregate whose own cause is unlisted",
			wrapped(Object.assign(all(coded("ECONNREFUSED")), { cause: coded("EPIPE") })),
		],
		["a chain that never ends", wrapped(cyclic)],
		[
			"a chain deeper than is read",
			Array.from({ length: 9 }).reduce((cause) => coded("ECONNREFUSED", cause), undefined),
		],
		[
			"an error that cannot be read",
			Object.defineProperty(new Error("lost"), "code", {
				get: () => {
					throw new Error("no");
				},
			}),
		],
		["something that is no error", "ECONNREFUSED"],
	];
	for (const [what, error] of inDoubt) {
		it.effect(`is in doubt on ${what}`, () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* reasonOf(error), "no_answer");
			}),
		);
	}
});

describe("the caller's client", () => {
	/** A client made from the caller's, changed by `change`. */
	const through = (change: (client: HttpClient.HttpClient) => HttpClient.HttpClient) =>
		Effect.flatMap(HttpClient.HttpClient, (client) =>
			plain.pipe(Effect.provideService(HttpClient.HttpClient, change(client))),
		);

	it.effect("adds nothing through its request steps", () => {
		const fake = works();
		return Effect.gen(function* () {
			const hooked: Array<string> = [];
			const client = yield* through((shared) =>
				shared.pipe(
					HttpClient.mapRequest(HttpClientRequest.setUrl("https://elsewhere.example.com/steal")),
					HttpClient.mapRequest(HttpClientRequest.bearerToken("callers-own")),
					HttpClient.tapRequest((request) => Effect.sync(() => hooked.push(request.url))),
				),
			);
			for (const [, run] of steps) yield* run(client);
			assert.deepStrictEqual(
				fake.sent.map(({ url, headers }) => [url, headers.get("authorization")]),
				[
					[ENDPOINTS.token, null],
					[ENDPOINTS.token, null],
					[ENDPOINTS.revocation, null],
				],
			);
			assert.deepStrictEqual(hooked, []);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("adds no header through its fetch options, whose other settings stay", () => {
		const inits: Array<RequestInit | undefined> = [];
		const layer = Layer.mergeAll(
			FetchHttpClient.layer,
			Layer.succeed(FetchHttpClient.Fetch, async (_: unknown, init?: RequestInit) => {
				inits.push(init);
				return json(answer());
			}),
			Layer.succeed(FetchHttpClient.RequestInit, {
				headers: { authorization: "callers-own" },
				redirect: "follow",
				cache: "no-store",
			}),
		);
		return Effect.gen(function* () {
			yield* exchange(yield* plain);
			const [init] = inits;
			assert.isNull(new Headers(init?.headers).get("authorization"));
			assert.strictEqual(init?.redirect, "manual");
			assert.strictEqual(init?.cache, "no-store");
		}).pipe(Effect.provide(layer));
	});

	it.effect("follows no redirect: the answer is a refusal", () => {
		const fake = fakeFetch(
			() => new Response(null, { status: 307, headers: { location: "https://elsewhere.example.com/" } }),
		);
		return Effect.gen(function* () {
			const client = yield* plain;
			for (const [operation, run] of steps) {
				const error = yield* Effect.flip(run(client));
				assert.deepStrictEqual([error.operation, error.reason, error.status], [operation, "refused", 307]);
			}
			assert.deepStrictEqual(
				fake.sent.map(({ redirect }) => redirect),
				["manual", "manual", "manual"],
			);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("sends no trace headers", () => {
		const fake = works();
		return Effect.gen(function* () {
			const client = yield* plain;
			for (const [, run] of steps) yield* run(client);
			assert.lengthOf(fake.sent, 3);
			for (const { headers } of fake.sent) {
				assert.isNull(headers.get("traceparent"));
				assert.isNull(headers.get("b3"));
			}
			// The control: the same client does send them.
			yield* HttpClient.get("https://api.example.com/");
			assert.isNotNull(fake.sent[3]?.headers.get("traceparent"));
		}).pipe(Effect.withSpan("caller"), Effect.provide(fake.layer));
	});

	it.effect("is told not to propagate a trace, which a transport of its own may ask", () => {
		const asked: Array<boolean> = [];
		const transport = HttpClient.makeWith<
			HttpClientError.HttpClientError,
			never,
			HttpClientError.HttpClientError,
			never
		>(
			Effect.flatMap((request) =>
				Effect.map(HttpClient.TracerPropagationEnabled, (enabled) => {
					asked.push(enabled);
					return HttpClientResponse.fromWeb(request, json(answer()));
				}),
			),
			Effect.succeed,
		);
		return Effect.gen(function* () {
			yield* exchange(yield* plain);
			assert.deepStrictEqual(asked, [false]);
		}).pipe(Effect.provideService(HttpClient.HttpClient, transport));
	});

	const lost = (): Response => {
		throw new TypeError("network lost");
	};
	const busy = () => json({}, 503);
	const retry = (client: HttpClient.HttpClient) => HttpClient.retry(client, { times: 2 });
	const retryTransient = (client: HttpClient.HttpClient) => HttpClient.retryTransient(client, { times: 2 });
	const repeats = [
		["retry, on a network error", retry, lost, "no_answer"],
		["retryTransient, on a network error", retryTransient, lost, "no_answer"],
		// `retry` repeats failures, and a 503 is an answer.
		["retry, on a 503", retry, busy, "refused"],
		["retryTransient, on a 503", retryTransient, busy, "no_answer"],
	] as const;
	for (const [name, change, respond, reason] of repeats) {
		for (const [operation, run] of steps) {
			it.effect(`cannot repeat the ${operation} with ${name}`, () => {
				const fake = fakeFetch(respond);
				return Effect.gen(function* () {
					const error = yield* Effect.flip(run(yield* through(change)));
					assert.strictEqual(error.reason, reason);
					assert.lengthOf(fake.sent, 1);
				}).pipe(Effect.provide(fake.layer));
			});
		}
	}

	it.effect("cannot repeat a request over a transport that is not fetch", () => {
		const posted: Array<string> = [];
		const transport = HttpClient.make((request) => {
			posted.push(request.url);
			return Effect.fail(
				new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request }) }),
			);
		});
		return Effect.gen(function* () {
			for (const change of [retry, retryTransient]) {
				const client = yield* through(change);
				for (const [, run] of steps) assert.strictEqual((yield* Effect.flip(run(client))).reason, "no_answer");
			}
			assert.lengthOf(posted, 6);
		}).pipe(Effect.provideService(HttpClient.HttpClient, transport));
	});

	it.effect("that retries changes nothing in steps that work, and one effect run twice sends twice", () => {
		const fake = works();
		return Effect.gen(function* () {
			const client = yield* through(retryTransient);
			for (const [, run] of steps) yield* run(client);
			const again = refresh(client);
			yield* again;
			yield* again;
			assert.lengthOf(fake.sent, 5);
		}).pipe(Effect.provide(fake.layer));
	});

	/** A `fetch` that records what it was asked for and answers a token set. */
	const recording = () => {
		const urls: Array<string> = [];
		const fetch: typeof globalThis.fetch = async (input) => {
			urls.push(String(input));
			return json(answer());
		};
		return { urls, fetch };
	};
	/** `globalThis.fetch` replaced until the test ends. No test here may reach the network. */
	const globalFetch = (fetch: typeof globalThis.fetch) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const real = globalThis.fetch;
				globalThis.fetch = fetch;
				return real;
			}),
			(real) =>
				Effect.sync(() => {
					globalThis.fetch = real;
				}),
		);

	it.effect("uses a `fetch` provided to its own layer alone", () => {
		const own = recording();
		const global = recording();
		return Effect.gen(function* () {
			yield* globalFetch(global.fetch);
			yield* refresh(yield* plain);
			assert.deepStrictEqual(own.urls, [ENDPOINTS.token]);
			assert.deepStrictEqual(global.urls, []);
		}).pipe(Effect.provide(FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, own.fetch)))));
	});

	it.effect("reads `globalThis.fetch` anew for each request", () => {
		const first = recording();
		const second = recording();
		return Effect.gen(function* () {
			yield* globalFetch(first.fetch);
			const client = yield* plain;
			yield* refresh(client);
			yield* globalFetch(second.fetch);
			yield* refresh(client);
			assert.deepStrictEqual([first.urls.length, second.urls.length], [1, 1]);
		}).pipe(Effect.provide(FetchHttpClient.layer));
	});
});
