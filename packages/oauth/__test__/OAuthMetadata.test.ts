import { assert, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Effect, Fiber, Layer, Option } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import * as OAuthClient from "../src/OAuthClient.js";
import * as OAuthMetadata from "../src/OAuthMetadata.js";
import {
	ENDPOINTS,
	ISSUER,
	answer,
	assertNoSecret,
	everyText,
	exchange,
	holdsSecret,
	options,
	recordSpans,
	revoke,
} from "./support/client.js";
import type { Sent } from "./support/fetch.js";
import { fakeFetch, gate, json, never } from "./support/fetch.js";

const OAUTH = "/.well-known/oauth-authorization-server";
const OPENID = "/.well-known/openid-configuration";

/** The document an issuer publishes about itself. */
const metadata = (over: Record<string, unknown> = {}) => ({
	issuer: ISSUER,
	authorization_endpoint: ENDPOINTS.authorization,
	token_endpoint: ENDPOINTS.token,
	revocation_endpoint: ENDPOINTS.revocation,
	code_challenge_methods_supported: ["plain", "S256"],
	...over,
});

const { endpoints: _, ...withoutEndpoints } = options;

/** The two ways to read an issuer's metadata: alone, and by making a client that is given no endpoints. */
const readers: ReadonlyArray<
	readonly [string, (issuer: string) => Effect.Effect<unknown, OAuthMetadata.OAuthMetadataError, HttpClient.HttpClient>]
> = [
	["discover", (issuer) => OAuthMetadata.discover(issuer)],
	["make", (issuer) => OAuthClient.make({ ...withoutEndpoints, issuer })],
];

/** Reads `issuer`'s metadata from what `respond` answers, and says which addresses were asked. */
const reading = (respond: (sent: Sent) => Response | Promise<Response>, issuer: string = ISSUER) => {
	const fake = fakeFetch(respond);
	return Effect.exit(OAuthMetadata.discover(issuer)).pipe(
		Effect.map((exit) => ({ exit, asked: fake.sent.map(({ url }) => url) })),
		Effect.provide(fake.layer),
	);
};

/** The error both ways end with, which is the same one. */
const failing = (respond: () => Response | Promise<Response>, issuer: string = ISSUER) =>
	Effect.gen(function* () {
		const fake = fakeFetch(respond);
		const errors: Array<OAuthMetadata.OAuthMetadataError> = [];
		for (const [, read] of readers) errors.push(yield* Effect.flip(read(issuer)).pipe(Effect.provide(fake.layer)));
		const [error, second] = errors;
		if (error === undefined) return assert.fail("no reader ran");
		assert.deepStrictEqual(second, error);
		return { error, asked: fake.sent.map(({ url }) => url) };
	});

describe("OAuthMetadata.discover", () => {
	for (const [value, found] of [
		[true, { ...ENDPOINTS, issuerInCallback: true }],
		[false, ENDPOINTS],
		// As some issuers write a field they have nothing to say in.
		[null, ENDPOINTS],
		[undefined, ENDPOINTS],
	] as const) {
		it.effect(`says whether each callback names the issuer: ${value}`, () => {
			const fake = fakeFetch(() => json(metadata({ authorization_response_iss_parameter_supported: value })));
			return Effect.gen(function* () {
				assert.deepStrictEqual<unknown>(yield* OAuthMetadata.discover(ISSUER), found);
				const client = yield* OAuthClient.make(withoutEndpoints);
				assert.deepStrictEqual(
					OAuthClient.callbackIssuer(client),
					Option.some({ issuer: ISSUER, issuerRequired: value === true }),
				);
			}).pipe(Effect.provide(fake.layer));
		});
	}

	it.effect("answers the endpoints in the issuer's document", () => {
		const fake = fakeFetch(() => json(metadata()));
		return Effect.gen(function* () {
			const endpoints: OAuthMetadata.Endpoints = yield* OAuthMetadata.discover(ISSUER);
			assert.deepStrictEqual(endpoints, ENDPOINTS);
			const [sent] = fake.sent;
			assert.lengthOf(fake.sent, 1);
			assert.strictEqual(sent?.method, "GET");
			assert.strictEqual(sent?.headers.get("accept"), "application/json");
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("answers no revocation endpoint where the document names none", () => {
		const fake = fakeFetch(() => json(metadata({ revocation_endpoint: undefined })));
		return Effect.gen(function* () {
			assert.deepStrictEqual(Object.keys(yield* OAuthMetadata.discover(ISSUER)), ["authorization", "token"]);
		}).pipe(Effect.provide(fake.layer));
	});

	// RFC 8414 section 3.1 and OpenID Connect Discovery section 4.1: one slash that ends the path is left out of the
	// address. The issuer itself is compared as it was given.
	const HOST = "https://issuer.example.com";
	const addresses: ReadonlyArray<readonly [string, string, string]> = [
		[HOST, `${HOST}${OAUTH}`, `${HOST}${OPENID}`],
		[`${HOST}/`, `${HOST}${OAUTH}`, `${HOST}${OPENID}`],
		[`${HOST}/a`, `${HOST}${OAUTH}/a`, `${HOST}/a${OPENID}`],
		[`${HOST}/a/`, `${HOST}${OAUTH}/a`, `${HOST}/a${OPENID}`],
		[`${HOST}/a/b`, `${HOST}${OAUTH}/a/b`, `${HOST}/a/b${OPENID}`],
		[`${HOST}/a%2Fb`, `${HOST}${OAUTH}/a%2Fb`, `${HOST}/a%2Fb${OPENID}`],
		[`${HOST}/a//`, `${HOST}${OAUTH}/a/`, `${HOST}/a/${OPENID}`],
		[`${HOST}//evil.example/a`, `${HOST}${OAUTH}//evil.example/a`, `${HOST}//evil.example/a${OPENID}`],
		// What an issuer should not have is in neither address.
		[`${HOST}/a?tenant=one#two`, `${HOST}${OAUTH}/a`, `${HOST}/a${OPENID}`],
		["https://user:password@issuer.example.com/a", `${HOST}${OAUTH}/a`, `${HOST}/a${OPENID}`],
		[`${HOST}:8443/a`, `${HOST}:8443${OAUTH}/a`, `${HOST}:8443/a${OPENID}`],
	];
	for (const [issuer, first, second] of addresses) {
		it.effect(`asks for ${issuer} at the OAuth address, then at the OpenID one`, () =>
			Effect.gen(function* () {
				const found = yield* reading(() => json(metadata({ issuer })), issuer);
				assert.strictEqual(found.exit._tag, "Success");
				assert.deepStrictEqual(found.asked, [first]);

				const later = yield* reading(({ url }) => (url === first ? json({}, 404) : json(metadata({ issuer }))), issuer);
				assert.strictEqual(later.exit._tag, "Success");
				assert.deepStrictEqual(later.asked, [first, second]);
			}),
		);
	}

	for (const status of [201, 204, 302, 400, 401, 403, 405, 410, 429, 500, 503]) {
		it.effect(`a ${status} is a refusal, and the second address is not asked`, () =>
			Effect.gen(function* () {
				const { error, asked } = yield* failing(() =>
					status === 204 ? new Response(null, { status }) : json(metadata(), status),
				);
				assert.strictEqual(error.reason, "refused");
				assert.include(error.message, String(status));
				assert.deepStrictEqual(asked, [`${ISSUER}${OAUTH}`, `${ISSUER}${OAUTH}`]);
			}),
		);
	}

	it.effect("a 404 at both addresses is a refusal", () =>
		Effect.gen(function* () {
			const { error, asked } = yield* failing(() => json({}, 404));
			assert.strictEqual(error.reason, "refused");
			assert.lengthOf(asked, 4);
		}),
	);

	it.effect("no answer is `unreachable`, and the second address is not asked", () =>
		Effect.gen(function* () {
			const { error, asked } = yield* failing(() => {
				throw new TypeError("network lost");
			});
			assert.strictEqual(error.reason, "unreachable");
			assert.strictEqual(error.issuer, `${ISSUER}/`);
			assert.lengthOf(asked, 2);
		}),
	);

	/** An answer whose connection is lost after some of its body. */
	const cutShort = (status = 200) =>
		new Response(
			new ReadableStream({
				start: (body) => body.enqueue(new TextEncoder().encode('{"issuer":')),
				pull: (body) => body.error(new TypeError("network lost")),
			}),
			{ status },
		);

	it.effect("an answer that breaks off is `unreachable`, and the second address is not asked", () =>
		Effect.gen(function* () {
			const { error, asked } = yield* failing(() => cutShort());
			assert.strictEqual(error.reason, "unreachable");
			assert.lengthOf(asked, 2);
		}),
	);

	it.effect("the status of an answer that breaks off still counts", () =>
		Effect.gen(function* () {
			assert.strictEqual((yield* failing(() => cutShort(503))).error.reason, "refused");
			const { exit } = yield* reading(({ url }) => (url.endsWith(OPENID) ? json(metadata()) : cutShort(404)));
			assert.strictEqual(exit._tag, "Success");
		}),
	);

	const LIMIT = 65_536;
	const sized = (bytes: number, headers: Record<string, string> = {}) =>
		new Response(JSON.stringify(metadata()).padEnd(bytes, " "), { headers });
	const malformed: ReadonlyArray<readonly [string, () => Response]> = [
		["HTML", () => new Response("<html></html>")],
		["no body", () => new Response(null)],
		["bytes that are not UTF-8", () => new Response(new Uint8Array([0x7b, 0xff, 0x7d]))],
		["JSON that is no object", () => json([metadata()])],
		["a document that streams past 64 KiB", () => sized(LIMIT + 1)],
		["a document that declares more than 64 KiB", () => sized(LIMIT + 1, { "content-length": String(LIMIT + 1) })],
		["no issuer", () => json(metadata({ issuer: undefined }))],
		["no authorization endpoint", () => json(metadata({ authorization_endpoint: undefined }))],
		["no token endpoint", () => json(metadata({ token_endpoint: undefined }))],
		["a token endpoint that is no text", () => json(metadata({ token_endpoint: 1 }))],
		[
			"no yes or no to the issuer in the callback",
			() => json(metadata({ authorization_response_iss_parameter_supported: "true" })),
		],
		["a revocation endpoint that is no text", () => json(metadata({ revocation_endpoint: null }))],
		["challenge methods that are no list", () => json(metadata({ code_challenge_methods_supported: "S256" }))],
	];
	for (const [what, respond] of malformed) {
		it.effect(`${what} is \`malformed\`, and the second address is not asked`, () =>
			Effect.gen(function* () {
				const { error, asked } = yield* failing(respond);
				assert.strictEqual(error.reason, "malformed");
				assert.lengthOf(asked, 2);
			}),
		);
	}

	it.effect("reads a document of exactly 64 KiB", () =>
		Effect.gen(function* () {
			assert.strictEqual((yield* reading(() => sized(LIMIT))).exit._tag, "Success");
		}),
	);

	const others: ReadonlyArray<readonly [string, string]> = [
		[ISSUER, "https://elsewhere.example.com"],
		[ISSUER, `${ISSUER}/`],
		[`${ISSUER}/`, ISSUER],
		[`${ISSUER}/a`, `${ISSUER}/a/`],
		[`${ISSUER}/a/`, `${ISSUER}/a`],
		[`${ISSUER}/a`, `${ISSUER}/A`],
		[ISSUER, "https://ISSUER.example.com"],
		[ISSUER, `${ISSUER}:443`],
	];
	for (const [asked, named] of others) {
		it.effect(`a document of ${named} is not one of ${asked}`, () =>
			Effect.gen(function* () {
				const { error } = yield* failing(() => json(metadata({ issuer: named })), asked);
				assert.strictEqual(error.reason, "issuer_mismatch");
			}),
		);
	}

	for (const issuer of ["http://issuer.example.com", "http://127.0.0.1.example.com", "issuer", "ftp://127.0.0.1/"]) {
		it.effect(`refuses the issuer ${issuer} and sends nothing`, () =>
			Effect.gen(function* () {
				const { error, asked } = yield* failing(() => json(metadata({ issuer })), issuer);
				assert.strictEqual(error.reason, "insecure");
				assert.deepStrictEqual(asked, []);
			}),
		);
	}

	const LOCAL = "http://127.0.0.1:8080";
	for (const field of ["authorization_endpoint", "token_endpoint", "revocation_endpoint"]) {
		for (const [what, issuer, endpoint] of [
			["http", ISSUER, "http://issuer.example.com/x"],
			["http on this machine for an https issuer", ISSUER, `${LOCAL}/x`],
			["http for an https issuer on this machine", "https://127.0.0.1:8443", `${LOCAL}/x`],
			["http elsewhere for an issuer on this machine", LOCAL, "http://issuer.example.com/x"],
			["no URL", ISSUER, "/oauth/x"],
			["no web address", ISSUER, "javascript:alert(1)"],
		] as const) {
			it.effect(`refuses ${field} that is ${what}`, () =>
				Effect.gen(function* () {
					const { error } = yield* failing(() => json(metadata({ issuer, [field]: endpoint })), issuer);
					assert.strictEqual(error.reason, "insecure");
				}),
			);
		}
	}

	for (const host of ["127.0.0.1:8080", "localhost:8080", "[::1]:8080"]) {
		it.effect(`accepts plain http on ${host}`, () =>
			Effect.gen(function* () {
				const issuer = `http://${host}`;
				const document = {
					issuer,
					authorization_endpoint: `${issuer}/authorize`,
					token_endpoint: `${issuer}/token`,
				};
				const { exit, asked } = yield* reading(() => json(document), issuer);
				assert.strictEqual(exit._tag, "Success");
				assert.deepStrictEqual(asked, [`${issuer}${OAUTH}`]);
			}),
		);
	}

	for (const methods of [[], ["plain"], ["s256"]]) {
		it.effect(`refuses an issuer whose challenge methods are ${JSON.stringify(methods)}`, () =>
			Effect.gen(function* () {
				const { error } = yield* failing(() => json(metadata({ code_challenge_methods_supported: methods })));
				assert.strictEqual(error.reason, "no_s256");
			}),
		);
	}

	it.effect("accepts an issuer that does not say which challenge methods it has", () =>
		Effect.gen(function* () {
			const { exit } = yield* reading(() => json(metadata({ code_challenge_methods_supported: undefined })));
			assert.strictEqual(exit._tag, "Success");
		}),
	);
});

describe("OAuthClient.make without endpoints", () => {
	it.effect("uses the ones in the issuer's metadata, read once", () => {
		const token = "https://tokens.example.com/t";
		const fake = fakeFetch(({ url }) => json(url === token ? answer() : metadata({ token_endpoint: token })));
		return Effect.gen(function* () {
			const client = yield* OAuthClient.make(withoutEndpoints);
			yield* exchange(client);
			yield* exchange(client);
			assert.deepStrictEqual(
				fake.sent.map(({ url }) => url),
				[`${ISSUER}${OAUTH}`, token, token],
			);
			const url = client.authorizeUrl({ challenge: "c", state: "s", redirectUri: "http://127.0.0.1:1/callback" });
			assert.isTrue(url.startsWith(`${ENDPOINTS.authorization}?`));
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("cannot revoke where the metadata names no address for it", () => {
		const fake = fakeFetch(() => json(metadata({ revocation_endpoint: undefined })));
		return Effect.gen(function* () {
			const client = yield* OAuthClient.make(withoutEndpoints);
			assert.strictEqual((yield* Effect.flip(revoke(client))).reason, "not_sent");
			assert.lengthOf(fake.sent, 1);
		}).pipe(Effect.provide(fake.layer));
	});

	it.effect("sends nothing where the endpoints are given by hand", () => {
		const fake = fakeFetch(() => json(metadata()));
		return Effect.gen(function* () {
			yield* OAuthClient.make(options);
			assert.lengthOf(fake.sent, 0);
			// The control: without them the same client does.
			yield* OAuthClient.make(withoutEndpoints);
			assert.lengthOf(fake.sent, 1);
		}).pipe(Effect.provide(fake.layer));
	});
});

describe("how the metadata is asked for", () => {
	const limits: ReadonlyArray<
		readonly [string, number, Effect.Effect<unknown, OAuthMetadata.OAuthMetadataError, HttpClient.HttpClient>]
	> = [
		["discover", 30, OAuthMetadata.discover(ISSUER)],
		["make", 30, OAuthClient.make(withoutEndpoints)],
		["make with a timeout of its own", 40, OAuthClient.make({ ...withoutEndpoints, timeout: "40 seconds" })],
	];
	for (const [name, seconds, read] of limits) {
		for (const [where, respond] of [
			["never answers", never],
			["never finishes its answer", () => new Response(new ReadableStream())],
		] as const) {
			it.effect(`${name} ends after ${seconds} seconds when the issuer ${where}`, () => {
				const arrived = gate();
				const fake = fakeFetch(() => {
					arrived.open();
					return respond();
				});
				return Effect.gen(function* () {
					const fiber = yield* Effect.forkChild(Effect.flip(Effect.uninterruptible(read)));
					yield* arrived.opened;
					yield* TestClock.adjust(`${seconds - 1} seconds`);
					assert.isUndefined(fiber.pollUnsafe());
					yield* TestClock.adjust("1 second");
					assert.strictEqual((yield* Fiber.join(fiber)).reason, "unreachable");
					assert.lengthOf(fake.sent, 1);
					assert.isTrue(fake.sent[0]?.signal?.aborted);
				}).pipe(Effect.provide(fake.layer));
			});
		}
	}

	// Nothing reads a body refused for its declared length, so the request has to be ended or its connection stays open.
	for (const [status, count] of [
		[200, 1],
		[400, 1],
		[404, 2],
	] as const) {
		it.effect(`ends the request of a ${status} it refuses for its declared length`, () => {
			const fake = fakeFetch(
				() => new Response(new ReadableStream(), { status, headers: { "content-length": "70000" } }),
			);
			return Effect.gen(function* () {
				yield* Effect.flip(OAuthMetadata.discover(ISSUER));
				assert.deepStrictEqual(
					fake.sent.map(({ signal }) => signal?.aborted),
					Array.from({ length: count }, () => true),
				);
			}).pipe(Effect.provide(fake.layer));
		});
	}

	for (const [name, read] of readers) {
		it.effect(`${name} adds nothing of the caller's request steps`, () => {
			const fake = fakeFetch(() => json(metadata()));
			return Effect.gen(function* () {
				const client = (yield* HttpClient.HttpClient).pipe(
					HttpClient.mapRequest(HttpClientRequest.setUrl("https://elsewhere.example.com/")),
					HttpClient.mapRequest(HttpClientRequest.bearerToken("callers-own")),
				);
				yield* read(ISSUER).pipe(Effect.provideService(HttpClient.HttpClient, client));
				assert.strictEqual(fake.sent[0]?.url, `${ISSUER}${OAUTH}`);
				assert.isNull(fake.sent[0]?.headers.get("authorization"));
			}).pipe(Effect.provide(fake.layer));
		});

		it.effect(`${name} adds no header of the caller's fetch options`, () => {
			const fake = fakeFetch(() => json(metadata()));
			return Effect.gen(function* () {
				yield* read(ISSUER);
				assert.isNull(fake.sent[0]?.headers.get("authorization"));
			}).pipe(
				Effect.provide(
					Layer.merge(
						fake.layer,
						Layer.succeed(FetchHttpClient.RequestInit, { headers: { authorization: "callers-own" } }),
					),
				),
			);
		});

		it.effect(`${name} follows no redirect`, () => {
			const fake = fakeFetch(
				() => new Response(null, { status: 307, headers: { location: "https://elsewhere.example.com/" } }),
			);
			return Effect.gen(function* () {
				assert.strictEqual((yield* Effect.flip(read(ISSUER))).reason, "refused");
				assert.deepStrictEqual(
					fake.sent.map(({ redirect }) => redirect),
					["manual"],
				);
			}).pipe(Effect.provide(fake.layer));
		});

		/** Reads through the caller's client changed by `change`, and says how it ended and what was asked. */
		const through = (
			change: (client: HttpClient.HttpClient) => HttpClient.HttpClient,
			respond: (sent: Sent) => Response | Promise<Response>,
			issuer: string = ISSUER,
		) => {
			const fake = fakeFetch(respond);
			return Effect.gen(function* () {
				const client = change(yield* HttpClient.HttpClient);
				const result = yield* Effect.result(read(issuer)).pipe(Effect.provideService(HttpClient.HttpClient, client));
				return {
					error: result._tag === "Failure" ? result.failure : undefined,
					asked: fake.sent.map(({ url }) => url),
					aborted: fake.sent.map(({ signal }) => signal?.aborted),
				};
			}).pipe(Effect.provide(fake.layer));
		};
		const first = `${ISSUER}${OAUTH}`;
		const second = `${ISSUER}${OPENID}`;

		for (const elsewhere of ["https://elsewhere.example.com/metadata", `${ISSUER}/metadata`]) {
			it.effect(`${name} uses no document from ${elsewhere}, where followRedirects went`, () =>
				Effect.gen(function* () {
					const { error, asked } = yield* through(HttpClient.followRedirects(), ({ url }) =>
						url === elsewhere
							? json(metadata())
							: new Response(null, { status: 302, headers: { location: elsewhere } }),
					);
					assert.strictEqual(error?.reason, "refused");
					assert.include(error?.message, "another address");
					assert.notInclude(error?.message, "elsewhere");
					assert.deepStrictEqual(asked, [first, elsewhere]);
				}),
			);
		}

		it.effect(`${name} is \`unreachable\` where followRedirects went to a host that refuses the connection`, () =>
			Effect.gen(function* () {
				const elsewhere = "https://elsewhere.example.com/metadata";
				const { error, asked } = yield* through(HttpClient.followRedirects(), ({ url }) => {
					if (url !== elsewhere) return new Response(null, { status: 307, headers: { location: elsewhere } });
					throw new TypeError("fetch failed", {
						cause: Object.assign(new Error("lost"), { code: "ECONNREFUSED", syscall: "connect" }),
					});
				});
				assert.strictEqual(error?.reason, "unreachable");
				assert.deepStrictEqual(asked, [first, elsewhere]);
			}),
		);

		it.effect(`${name} does not take a 404 from elsewhere for the issuer's own`, () =>
			Effect.gen(function* () {
				const elsewhere = "https://elsewhere.example.com/metadata";
				const respond = ({ url }: Sent) =>
					url === elsewhere ? json({}, 404) : new Response(null, { status: 302, headers: { location: elsewhere } });
				for (const change of [
					HttpClient.followRedirects(),
					(client: HttpClient.HttpClient) => HttpClient.filterStatusOk(HttpClient.followRedirects(client)),
				]) {
					const { error, asked } = yield* through(change, respond);
					assert.strictEqual(error?.reason, "refused");
					assert.deepStrictEqual(asked, [first, elsewhere]);
				}
			}),
		);

		it.effect(`${name} works through followRedirects where nothing redirects`, () =>
			Effect.gen(function* () {
				const { error, asked } = yield* through(HttpClient.followRedirects(), ({ url }) =>
					url === first ? json({}, 404) : json(metadata()),
				);
				assert.isUndefined(error);
				assert.deepStrictEqual(asked, [first, second]);
			}),
		);

		it.effect(`${name} asks the second address on a 404 that filterStatusOk refused`, () =>
			Effect.gen(function* () {
				const { error, asked } = yield* through(HttpClient.filterStatusOk, ({ url }) =>
					url === first ? json({}, 404) : json(metadata()),
				);
				assert.isUndefined(error);
				assert.deepStrictEqual(asked, [first, second]);
			}),
		);

		const refusals: ReadonlyArray<readonly [number, Array<string>]> = [
			[404, [first, second]],
			[302, [first]],
			[503, [first]],
		];
		for (const [status, asked] of refusals) {
			it.effect(`${name} says a ${status} that filterStatusOk refused is a refusal, and ends its request`, () =>
				Effect.gen(function* () {
					const found = yield* through(
						HttpClient.filterStatusOk,
						() =>
							new Response(new ReadableStream(), {
								status,
								headers: { "content-length": "70000" },
							}),
					);
					assert.strictEqual(found.error?.reason, "refused");
					assert.include(found.error?.message, String(status));
					assert.deepStrictEqual(found.asked, asked);
					assert.deepStrictEqual(
						found.aborted,
						asked.map(() => true),
					);
				}),
			);
		}

		it.effect(`${name} sends no trace header`, () => {
			const fake = fakeFetch(() => json(metadata()));
			return Effect.gen(function* () {
				yield* read(ISSUER);
				assert.isNull(fake.sent[0]?.headers.get("traceparent"));
				assert.isNull(fake.sent[0]?.headers.get("b3"));
				// The control: the same client does send them.
				yield* HttpClient.get("https://api.example.com/");
				assert.isNotNull(fake.sent[1]?.headers.get("traceparent"));
			}).pipe(Effect.withSpan("caller"), Effect.provide(fake.layer));
		});

		it.effect(`${name} sends once through a client that retries`, () => {
			const fake = fakeFetch(() => {
				throw new TypeError("network lost");
			});
			return Effect.gen(function* () {
				const client = HttpClient.retry(yield* HttpClient.HttpClient, { times: 2 });
				const error = yield* Effect.flip(read(ISSUER)).pipe(Effect.provideService(HttpClient.HttpClient, client));
				assert.strictEqual(error.reason, "unreachable");
				assert.lengthOf(fake.sent, 1);
			}).pipe(Effect.provide(fake.layer));
		});
	}
});

describe("what a failure and a span say", () => {
	const ECHO = "secret-code";
	const SHOWN = `${ISSUER}/a`;
	/** An issuer with something secret wherever an address can hold it. */
	const PRIVATE = `https://secret-client:secret-client@issuer.example.com/a?key=secret-client#secret-client`;
	const answers: ReadonlyArray<readonly [OAuthMetadata.OAuthMetadataError["reason"], () => Response]> = [
		[
			"unreachable",
			() => {
				throw new TypeError(ECHO, { cause: new Error(ECHO) });
			},
		],
		["refused", () => json({ error: ECHO }, 400)],
		["malformed", () => new Response(`<html>${ECHO}</html>`)],
		["issuer_mismatch", () => json(metadata({ issuer: `https://${ECHO}.example.com` }))],
		["insecure", () => json(metadata({ issuer: PRIVATE, token_endpoint: `http://${ECHO}.example.com/` }))],
		["no_s256", () => json(metadata({ issuer: PRIVATE, code_challenge_methods_supported: [ECHO] }))],
	];
	for (const [reason, respond] of answers) {
		it.effect(`${reason}: nothing of the answer, and of the issuer only its origin and path`, () => {
			const fake = fakeFetch(respond);
			return Effect.gen(function* () {
				for (const [, read] of readers) {
					const { exit, spans } = yield* recordSpans(Effect.flip(read(PRIVATE)));
					if (exit._tag !== "Success") return assert.fail("it did not fail as typed");
					assert.strictEqual(exit.value.reason, reason);
					assert.strictEqual(exit.value.issuer, SHOWN);
					assertNoSecret(everyText(exit));
					assert.isNotEmpty(spans);
					for (const span of spans) {
						if (span.status._tag !== "Ended") return assert.fail(`${span.name} did not end`);
						assertNoSecret(
							[everyText(span.status.exit), everyText(span.attributes), everyText(span.events)].join("\n"),
						);
					}
				}
				for (const { url } of fake.sent) assert.isFalse(holdsSecret(url));
			}).pipe(Effect.provide(fake.layer));
		});
	}

	it.effect("a span is one for the reading, with the host and the last status, and none of core's", () => {
		const fake = fakeFetch(({ url }) => (url.endsWith(OPENID) ? json(metadata()) : json({}, 404)));
		return Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(OAuthClient.make(withoutEndpoints));
			assert.deepStrictEqual(
				spans
					.map(({ name, outcome, attributes }) => [name, outcome, Object.fromEntries(attributes)] as const)
					.sort(([a], [b]) => a.localeCompare(b)),
				[
					["effected.oauth.OAuthClient.make", "success", {}],
					[
						"effected.oauth.OAuthMetadata.discover",
						"success",
						{ "server.address": "issuer.example.com", "http.response.status_code": 200 },
					],
				],
			);
		}).pipe(Effect.provide(fake.layer));
	});
});
