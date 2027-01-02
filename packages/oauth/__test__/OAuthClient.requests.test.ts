// How a request is sent: once, within its limits, and with nothing of the caller's added.
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import * as OAuthClient from "../src/OAuthClient.js";
import { ENDPOINTS, answer, exchange, options, plain, refresh, revoke } from "./support/client.js";
import { fakeFetch, gate, json, never } from "./support/fetch.js";

/** The steps, each answering its failed request alone: `OAuthExpiredError` fails the test that meets it. */
const only = <A, E>(step: Effect.Effect<A, E>) =>
	step as Effect.Effect<unknown, unknown> as Effect.Effect<unknown, OAuthClient.OAuthRequestFailedError>;
const steps: ReadonlyArray<
	readonly [
		OAuthClient.OAuthRequestFailedError["operation"],
		(client: OAuthClient.OAuthClient) => Effect.Effect<unknown, OAuthClient.OAuthRequestFailedError>,
	]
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
					assert.strictEqual(error._tag, "OAuthRequestFailedError");
					assert.deepStrictEqual([error.reason, error.status, error.code], ["refused", 400, undefined]);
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
	/** An error as Node gives it: its code, and the call that failed where there was one. */
	const coded = (code: string, syscall?: string, cause?: unknown) =>
		Object.assign(new Error("lost", cause === undefined ? {} : { cause }), {
			code,
			...(syscall === undefined ? {} : { syscall }),
		});
	const wrapped = (cause: unknown) => new TypeError("fetch failed", { cause });
	const failing = (error: unknown) =>
		fakeFetch(() => {
			throw error;
		});
	const reasonOf = (error: unknown) =>
		Effect.gen(function* () {
			return (yield* Effect.flip(refresh(yield* plain))) as OAuthClient.OAuthRequestFailedError;
		}).pipe(
			Effect.map(({ reason }) => reason),
			Effect.provide(failing(error).layer),
		);

	/** Node gives an aggregate its first member's code, and no syscall. */
	const all = (...members: ReadonlyArray<{ readonly code: string }>) =>
		Object.assign(new AggregateError(members), { code: members[0]?.code ?? "ECONNREFUSED" });

	const unopened: ReadonlyArray<readonly [string, string | undefined]> = [
		["ENOTFOUND", "getaddrinfo"],
		["EAI_AGAIN", "getaddrinfo"],
		// `dns.resolve4` and `dns.resolve6`, which a client's own lookup may use. The refusal is the name server's.
		["ENOTFOUND", "queryA"],
		["ECONNREFUSED", "queryAaaa"],
		["ECONNREFUSED", "connect"],
		["ENETUNREACH", "connect"],
		["EHOSTUNREACH", "connect"],
		["ETIMEDOUT", "connect"],
		// The codes that a connection already open never gives need no syscall.
		["UND_ERR_CONNECT_TIMEOUT", undefined],
		["ENOTFOUND", undefined],
		["EAI_AGAIN", undefined],
		["ECONNREFUSED", undefined],
	];
	for (const [code, syscall] of unopened) {
		it.effect(`was not sent on ${code} from ${syscall ?? "no call it names"}`, () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* reasonOf(wrapped(coded(code, syscall))), "not_sent");
				assert.strictEqual(yield* reasonOf(coded(code, syscall)), "not_sent");
			}),
		);
	}

	it.effect("was not sent when every address failed to connect, whichever is first", () =>
		Effect.gen(function* () {
			const refused = coded("ECONNREFUSED", "connect");
			const unreachable = coded("ENETUNREACH", "connect");
			assert.strictEqual(yield* reasonOf(wrapped(all(refused, unreachable))), "not_sent");
			assert.strictEqual(yield* reasonOf(wrapped(all(unreachable, refused))), "not_sent");
			// What Node gives for a slow IPv4 address on a machine with no IPv6 route.
			const slow = coded("ETIMEDOUT", "connect");
			assert.strictEqual(yield* reasonOf(wrapped(all(slow, unreachable))), "not_sent");
			assert.strictEqual(yield* reasonOf(wrapped(all(unreachable, slow))), "not_sent");
		}),
	);

	// An open socket gives these too, once the form may have left on it.
	for (const code of ["EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT", "ECONNREFUSED"]) {
		for (const syscall of ["read", "write", ...(code === "ECONNREFUSED" ? [] : [undefined])]) {
			it.effect(`is in doubt on ${code} from ${syscall ?? "no call it names"}, alone or as one address of two`, () =>
				Effect.gen(function* () {
					const error = coded(code, syscall);
					const refused = coded("ECONNREFUSED", "connect");
					assert.strictEqual(yield* reasonOf(error), "no_answer");
					assert.strictEqual(yield* reasonOf(wrapped(error)), "no_answer");
					assert.strictEqual(yield* reasonOf(wrapped(all(refused, error))), "no_answer");
					assert.strictEqual(yield* reasonOf(wrapped(all(error, refused))), "no_answer");
				}),
			);
		}
	}

	it.live("is in doubt when a socket the form already left on loses its network", () =>
		Effect.gen(function* () {
			const sockets: Array<Socket> = [];
			const watch = (message: unknown) => void sockets.push((message as { readonly socket: Socket }).socket);
			yield* Effect.acquireRelease(
				Effect.sync(() => subscribe("net.client.socket", watch)),
				() => Effect.sync(() => unsubscribe("net.client.socket", watch)),
			);
			let received = "";
			const server = createServer((request) => {
				request.setEncoding("utf8").on("data", (chunk: string) => {
					received += chunk;
				});
				request.on("end", () => {
					const socket = sockets.find(({ localPort }) => localPort === request.socket.remotePort);
					socket?.destroy(coded("EHOSTUNREACH", "read"));
				});
			});
			yield* Effect.acquireRelease(
				Effect.promise(() => new Promise<void>((done) => server.listen(0, "127.0.0.1", done))),
				() => Effect.promise(() => new Promise<void>((done) => server.close(() => done()))),
			);
			const issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
			const client = yield* OAuthClient.make({
				...options,
				issuer,
				endpoints: { authorization: `${issuer}/authorize`, token: `${issuer}/token` },
			});
			const error = yield* Effect.flip(refresh(client));
			assert.include(received, "refresh_token=secret-old-refresh");
			if (error._tag !== "OAuthRequestFailedError") return assert.fail(error._tag);
			assert.strictEqual(error.reason, "no_answer");
		}).pipe(Effect.provide(FetchHttpClient.layer)),
	);

	const refused = (cause?: unknown) => coded("ECONNREFUSED", "connect", cause);
	const cyclic = refused();
	cyclic.cause = cyclic;
	const inDoubt: ReadonlyArray<readonly [string, unknown]> = [
		["a reset connection", wrapped(coded("ECONNRESET", "read"))],
		["a timeout of the socket", wrapped(coded("ETIMEDOUT", "read"))],
		["an error with no code", wrapped(new Error("lost"))],
		["an error with no cause", new TypeError("fetch failed")],
		["one address that may have been reached", wrapped(all(refused(), coded("ETIMEDOUT", "read")))],
		["an aggregate that names no error", wrapped(all())],
		["a listed code over an unlisted one", wrapped(refused(coded("ECONNRESET", "read")))],
		["an unlisted code over a listed one", wrapped(coded("UND_ERR_SOCKET", undefined, refused()))],
		[
			"a call on an open socket over a listed code",
			wrapped(Object.assign(new Error("lost", { cause: refused() }), { syscall: "write" })),
		],
		[
			"an aggregate whose own cause is unlisted",
			wrapped(Object.assign(all(refused()), { cause: coded("EPIPE", "write") })),
		],
		["a chain that never ends", wrapped(cyclic)],
		["a chain deeper than is read", Array.from({ length: 9 }).reduce((cause) => refused(cause), undefined)],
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

	const ELSEWHERE = "https://elsewhere.example.com/";
	for (const [what, respond] of [
		["tokens", () => json(answer())],
		["an ended sign-in", () => json({ error: "invalid_grant" }, 400)],
	] as const) {
		for (const [name, change] of [
			["followRedirects", HttpClient.followRedirects()],
			[
				"followRedirects below filterStatusOk",
				(shared: HttpClient.HttpClient) => HttpClient.filterStatusOk(HttpClient.followRedirects(shared)),
			],
		] as const) {
			it.effect(`does not believe ${what} from another address, reached by ${name}`, () => {
				const fake = fakeFetch(({ url }) =>
					url === ELSEWHERE ? respond() : new Response(null, { status: 307, headers: { location: ELSEWHERE } }),
				);
				return Effect.gen(function* () {
					const client = yield* through(change);
					for (const [operation, run] of steps) {
						const error = yield* Effect.flip(run(client));
						assert.strictEqual(error._tag, "OAuthRequestFailedError");
						assert.deepStrictEqual(
							[error.operation, error.reason, error.status, error.code],
							[operation, "no_answer", undefined, undefined],
						);
					}
					// What the docs warn of: core has sent the form on by then.
					assert.deepStrictEqual(fake.sent[1]?.form, fake.sent[0]?.form);
				}).pipe(Effect.provide(fake.layer));
			});
		}
	}

	const refusedConnection = (): never => {
		throw new TypeError("fetch failed", {
			cause: Object.assign(new Error("lost"), { code: "ECONNREFUSED", syscall: "connect" }),
		});
	};

	// The issuer has the form by the time it redirects, whatever happens to the request after that.
	for (const [where, target] of [
		["to a host that refuses the connection", (): string => ELSEWHERE],
		["back to the same address, which then refuses the connection", (url: string): string => url],
	] as const) {
		it.effect(`is in doubt when the issuer redirects ${where}`, () => {
			let redirect = true;
			const fake = fakeFetch(({ url }) => {
				if (!redirect) return refusedConnection();
				redirect = false;
				return new Response(null, { status: 307, headers: { location: target(url) } });
			});
			return Effect.gen(function* () {
				const client = yield* through(HttpClient.followRedirects());
				for (const [operation, run] of steps) {
					redirect = true;
					const error = yield* Effect.flip(run(client));
					assert.deepStrictEqual([error.operation, error.reason], [operation, "no_answer"]);
				}
				// Two each: the one the issuer got, and the one that was refused.
				assert.deepStrictEqual(
					fake.sent.map(({ url }) => url),
					[ENDPOINTS.token, ENDPOINTS.token, ENDPOINTS.revocation].flatMap((url) => [url, target(url)]),
				);
			}).pipe(Effect.provide(fake.layer));
		});
	}

	for (const [name, change] of [
		["a plain client", (shared: HttpClient.HttpClient) => shared],
		["followRedirects", HttpClient.followRedirects()],
	] as const) {
		it.effect(`was not sent on a refused connection over ${name}`, () => {
			const fake = fakeFetch(refusedConnection);
			return Effect.gen(function* () {
				const client = yield* through(change);
				for (const [, run] of steps) assert.strictEqual((yield* Effect.flip(run(client))).reason, "not_sent");
				assert.lengthOf(fake.sent, 3);
			}).pipe(Effect.provide(fake.layer));
		});
	}

	// The documented limit: such a retry sends our own request again, and nothing tells its attempts apart.
	it.effect("with a retry below `transform` may say `not_sent` of a form whose first attempt arrived", () => {
		let attempts = 0;
		const fake = fakeFetch(() => {
			attempts++;
			if (attempts === 1) throw new TypeError("network lost");
			return refusedConnection();
		});
		return Effect.gen(function* () {
			const client = yield* through((shared) =>
				HttpClient.transform(HttpClient.retry(shared, { times: 1 }), (response) => response),
			);
			const error = yield* Effect.flip(refresh(client));
			if (error._tag !== "OAuthRequestFailedError") return assert.fail(error._tag);
			assert.strictEqual(error.reason, "not_sent");
			assert.lengthOf(fake.sent, 2);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("may follow redirects where there are none, at an endpoint with a query too", () => {
		const token = `${ENDPOINTS.token}?tenant=one&b=%20`;
		const fake = fakeFetch(() => json(answer()));
		return Effect.gen(function* () {
			const following = HttpClient.followRedirects(yield* HttpClient.HttpClient);
			const client = yield* OAuthClient.make({ ...options, endpoints: { ...ENDPOINTS, token } }).pipe(
				Effect.provideService(HttpClient.HttpClient, following),
			);
			yield* exchange(client);
			yield* refresh(client);
			assert.deepStrictEqual(
				fake.sent.map(({ url }) => url),
				[token, token],
			);
		}).pipe(Effect.provide(fake.layer));
	});

	describe("with filterStatusOk", () => {
		const answering = (status: number, body: unknown) => fakeFetch(() => json(body, status));

		it.effect("still says that a sign-in has ended", () =>
			Effect.gen(function* () {
				const error: { readonly _tag: string } = yield* Effect.flip(refresh(yield* through(HttpClient.filterStatusOk)));
				assert.strictEqual(error._tag, "OAuthExpiredError");
			}).pipe(Effect.provide(answering(400, { error: "invalid_grant" }).layer)),
		);

		it.effect("still counts a token already gone as revoked", () =>
			Effect.gen(function* () {
				yield* revoke(yield* through(HttpClient.filterStatusOk));
			}).pipe(Effect.provide(answering(400, { error: "invalid_token" }).layer)),
		);

		it.effect("still says the status and the code of a refusal", () => {
			const fake = answering(503, { error: "temporarily_unavailable" });
			return Effect.gen(function* () {
				const client = yield* through(HttpClient.filterStatusOk);
				for (const [operation, run] of steps) {
					const error = yield* Effect.flip(run(client));
					assert.deepStrictEqual(
						[error.operation, error.reason, error.status, error.code],
						[operation, "refused", 503, "temporarily_unavailable"],
					);
				}
				assert.lengthOf(fake.sent, 3);
			}).pipe(Effect.provide(fake.layer));
		});

		it.effect("reads the body within the size limit, and ends the request", () => {
			const fake = fakeFetch(
				() => new Response(new ReadableStream(), { status: 400, headers: { "content-length": "70000" } }),
			);
			return Effect.gen(function* () {
				const client = yield* through(HttpClient.filterStatusOk);
				for (const [, run] of steps) assert.strictEqual((yield* Effect.flip(run(client))).status, 400);
				assert.deepStrictEqual(
					fake.sent.map(({ signal }) => signal?.aborted),
					[true, true, true],
				);
			}).pipe(Effect.provide(fake.layer));
		});

		it.effect("reads the body within the time limit", () => {
			const arrived = gate();
			const fake = fakeFetch(() => {
				arrived.open();
				return new Response(new ReadableStream(), { status: 400 });
			});
			return Effect.gen(function* () {
				const client = yield* through(HttpClient.filterStatusOk);
				const fiber = yield* Effect.forkChild(Effect.flip(refresh(client)));
				yield* arrived.opened;
				yield* TestClock.adjust("30 seconds");
				const error = yield* Fiber.join(fiber);
				if (error._tag !== "OAuthRequestFailedError") return assert.fail(error._tag);
				assert.strictEqual(error.reason, "no_answer");
				assert.isTrue(fake.sent[0]?.signal?.aborted);
			}).pipe(Effect.provide(fake.layer));
		});

		// The documented limit: what is on top of the filter sees a failure and hides it.
		it.effect("below a retry or a step that replaces the error, a refusal is still hidden", () => {
			const fake = answering(400, { error: "invalid_grant" });
			return Effect.gen(function* () {
				const replaced = HttpClient.transformResponse(
					Effect.mapError(
						(error: HttpClientError.HttpClientError) =>
							new HttpClientError.HttpClientError({
								reason: new HttpClientError.TransportError({ request: error.request }),
							}),
					),
				);
				for (const change of [retry, replaced]) {
					const client = yield* through((shared) => change(HttpClient.filterStatusOk(shared)));
					const error = yield* Effect.flip(refresh(client));
					if (error._tag !== "OAuthRequestFailedError") return assert.fail(error._tag);
					assert.strictEqual(error.reason, "no_answer");
				}
				// The other way round the filter comes last, and the status is read.
				const client = yield* through((shared) => HttpClient.filterStatusOk(retry(shared)));
				assert.strictEqual((yield* Effect.flip(refresh(client)))._tag, "OAuthExpiredError");
				assert.lengthOf(fake.sent, 3);
			}).pipe(Effect.provide(fake.layer));
		});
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
	/** What is `not_sent` where nothing retries: the refused repeat hides it. */
	const offline = () => {
		throw new TypeError("fetch failed", {
			cause: Object.assign(new Error("offline"), { code: "ENOTFOUND", syscall: "getaddrinfo" }),
		});
	};
	const busy = () => json({}, 503);
	const retry = (client: HttpClient.HttpClient) => HttpClient.retry(client, { times: 2 });
	const retryTransient = (client: HttpClient.HttpClient) => HttpClient.retryTransient(client, { times: 2 });
	const repeats = [
		["retry, on a network error", retry, lost, "no_answer"],
		["retryTransient, on a network error", retryTransient, lost, "no_answer"],
		["retry, offline", retry, offline, "no_answer"],
		["retryTransient, offline", retryTransient, offline, "no_answer"],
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
