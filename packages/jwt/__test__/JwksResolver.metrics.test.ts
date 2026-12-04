import { assert, describe, it, layer } from "@effect/vitest";
import { Deferred, Effect, Fiber, Layer, Metric } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { methodTag, statusClass } from "../src/internal/metrics.js";
import { JwksResolver } from "../src/JwksResolver.js";
import { JwksStore } from "../src/JwksStore.js";
import { Jws } from "../src/Jws.js";
import { JwtKey } from "../src/JwtKey.js";
import { CryptoLive } from "./crypto.js";

/**
 * The outbound HTTP instruments of the JWKS fetch.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

/** The snapshot entries of one instrument, as attributes and state. */
const series = (id: string) =>
	Effect.map(Metric.snapshot, (all) =>
		all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
	);

/** The state of one histogram series, failing the test when there is none. */
const histogram = (id: string) =>
	Effect.map(Metric.snapshot, (all) => {
		const entry = all.find((candidate) => candidate.id === id);
		if (entry === undefined || entry.type !== "Histogram") return assert.fail(`no histogram ${id}`);
		return entry.state;
	});

const requests = (method: string, statusClass: string, count: number) => ({
	attributes: { unit: "{request}", "http.request.method": method, status_class: statusClass },
	state: { count, incremental: true },
});

const ISSUER = "https://issuer.example";
const DISCOVERY = `${ISSUER}/.well-known/openid-configuration`;
const JWKS_URI = `${ISSUER}/keys`;

/** A client answering by URL, or failing in transport when `answer` gives `undefined`. */
const client = (answer: (url: string) => Response | undefined) =>
	Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request, url) =>
			Effect.suspend(() => {
				const response = answer(url.toString());
				return response === undefined
					? Effect.fail(
							new HttpClientError.HttpClientError({
								reason: new HttpClientError.TransportError({ request, cause: new Error("ECONNRESET") }),
							}),
						)
					: Effect.succeed(HttpClientResponse.fromWeb(request, response));
			}),
		),
	);

const verifyAgainst = (http: Layer.Layer<HttpClient.HttpClient>, resolver = JwksResolver.layer) =>
	Effect.gen(function* () {
		const key = yield* JwtKey.generate("ES256", { kid: "a" });
		const token = yield* Jws.sign({ sub: "x" }, key.signing);
		return yield* Effect.exit(
			Jws.verify(token, JwksResolver.forIssuer(ISSUER)).pipe(
				Effect.provide(resolver.pipe(Layer.provide(Layer.mergeAll(http, JwksStore.layerMemory)))),
			),
		);
	});

layer(CryptoLive, { buildPerTest: true })("JwksResolver outbound HTTP metrics", (it) => {
	it.effect("counts the discovery and JWKS fetches as 2xx GETs and times each", () =>
		isolated(
			Effect.gen(function* () {
				const key = yield* JwtKey.generate("ES256", { kid: "a" });
				const token = yield* Jws.sign({ sub: "x" }, key.signing);
				const http = client((url) =>
					url === DISCOVERY
						? Response.json({ issuer: ISSUER, jwks_uri: JWKS_URI })
						: Response.json({ keys: [key.jwk] }),
				);
				yield* Jws.verify(token, JwksResolver.forIssuer(ISSUER)).pipe(
					Effect.provide(JwksResolver.layer.pipe(Layer.provide(Layer.mergeAll(http, JwksStore.layerMemory)))),
				);
				assert.deepStrictEqual(yield* series("effected.jwt.http.requests"), [requests("GET", "2xx", 2)]);
				const [duration] = yield* series("effected.jwt.http.duration");
				assert.deepStrictEqual(duration?.attributes, { unit: "s", "http.request.method": "GET" });
				assert.strictEqual((yield* histogram("effected.jwt.http.duration")).count, 2);
			}),
		),
	);

	it.effect("counts a refused discovery status as 4xx, though the status filter fails the fetch", () =>
		isolated(
			Effect.gen(function* () {
				const exit = yield* verifyAgainst(client(() => new Response(null, { status: 404 })));
				assert.strictEqual(exit._tag, "Failure");
				assert.deepStrictEqual(yield* series("effected.jwt.http.requests"), [requests("GET", "4xx", 1)]);
			}),
		),
	);

	it.effect("counts a transport failure as error", () =>
		isolated(
			Effect.gen(function* () {
				const exit = yield* verifyAgainst(client(() => undefined));
				assert.strictEqual(exit._tag, "Failure");
				assert.deepStrictEqual(yield* series("effected.jwt.http.requests"), [requests("GET", "error", 1)]);
			}),
		),
	);

	it.effect("reads the status off a status-filtered consumer client's failure", () =>
		isolated(
			Effect.gen(function* () {
				const filtered = Layer.succeed(
					HttpClient.HttpClient,
					HttpClient.filterStatusOk(
						HttpClient.make((request) =>
							Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 503 }))),
						),
					),
				);
				yield* verifyAgainst(filtered);
				assert.deepStrictEqual(yield* series("effected.jwt.http.requests"), [requests("GET", "5xx", 1)]);
			}),
		),
	);

	it.effect("counts a fetch the resolver's fetchTimeout interrupts as cancelled, with its elapsed duration", () =>
		isolated(
			Effect.gen(function* () {
				const arrived = yield* Deferred.make<void>();
				const silent = Layer.succeed(
					HttpClient.HttpClient,
					HttpClient.make(() => Deferred.succeed(arrived, undefined).pipe(Effect.andThen(Effect.never))),
				);
				const fiber = yield* Effect.forkChild(
					verifyAgainst(silent, JwksResolver.layerWith({ fetchTimeout: "2 seconds" })),
				);
				yield* Deferred.await(arrived);
				yield* Effect.yieldNow;
				yield* TestClock.adjust("2 seconds");
				const exit = yield* Fiber.join(fiber);
				assert.strictEqual(exit._tag, "Failure", "the timeout still fails the verification");
				assert.deepStrictEqual(yield* series("effected.jwt.http.requests"), [requests("GET", "cancelled", 1)]);
				const state = yield* histogram("effected.jwt.http.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 2);
			}),
		),
	);
});

describe("jwt metric tag values", () => {
	it("classes a final status by its hundreds and anything outside 200 to 599 as error", () => {
		assert.deepStrictEqual([199, 200, 299, 300, 399, 400, 499, 500, 599, 600, 204.5, Number.NaN].map(statusClass), [
			"error",
			"2xx",
			"2xx",
			"3xx",
			"3xx",
			"4xx",
			"4xx",
			"5xx",
			"5xx",
			"error",
			"error",
			"error",
		]);
	});

	it("tags a known method uppercase and any other as _OTHER", () => {
		assert.deepStrictEqual(
			["GET", "get", "Post", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS", "TRACE", "CONNECT", "PURGE", ""].map(
				methodTag,
			),
			["GET", "GET", "POST", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS", "_OTHER", "_OTHER", "_OTHER", "_OTHER"],
		);
	});
});
