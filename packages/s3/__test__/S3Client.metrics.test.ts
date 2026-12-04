import { assert, describe, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Layer, Metric } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { methodTag, statusClass } from "../src/internal/metrics.js";
import type { S3ClientShape } from "../src/S3Client.js";
import { S3Client } from "../src/S3Client.js";
import { CryptoLive, fakeS3, r2Options, xmlError } from "./utils/fake-s3.js";

/**
 * The outbound HTTP instruments.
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

const run = <A, E>(layer: Layer.Layer<S3Client>, body: (s3: S3ClientShape) => Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		return yield* body(yield* S3Client);
	}).pipe(Effect.provide(layer));

const over = (client: HttpClient.HttpClient) =>
	S3Client.layer(r2Options()).pipe(
		Layer.provide(Layer.mergeAll(Layer.succeed(HttpClient.HttpClient, client), CryptoLive)),
	);

describe("S3Client outbound HTTP metrics", () => {
	it.effect("counts a 2xx attempt by method and status class and times it once", () =>
		isolated(
			Effect.gen(function* () {
				yield* run(fakeS3().layer(), (s3) => s3.put("a.json", "{}"));
				assert.deepStrictEqual(yield* series("effected.s3.http.requests"), [requests("PUT", "2xx", 1)]);
				const [duration] = yield* series("effected.s3.http.duration");
				assert.deepStrictEqual(duration?.attributes, { unit: "s", "http.request.method": "PUT" });
				assert.strictEqual((yield* histogram("effected.s3.http.duration")).count, 1);
			}),
		),
	);

	it.effect("counts a 4xx attempt as 4xx", () =>
		isolated(
			Effect.gen(function* () {
				const store = fakeS3(() => xmlError(403, "AccessDenied", "Access Denied"));
				yield* Effect.flip(run(store.layer(), (s3) => s3.delete("a.json")));
				assert.deepStrictEqual(yield* series("effected.s3.http.requests"), [requests("DELETE", "4xx", 1)]);
			}),
		),
	);

	it.effect("counts a transport failure as error, and the operation still fails with its own error", () =>
		isolated(
			Effect.gen(function* () {
				const failing = HttpClient.make((request) =>
					Effect.fail(
						new HttpClientError.HttpClientError({
							reason: new HttpClientError.TransportError({ request, cause: new TypeError("fetch failed") }),
						}),
					),
				);
				const error = yield* Effect.flip(run(over(failing), (s3) => s3.head("a.json")));
				assert.strictEqual(error._tag, "S3TransportError");
				assert.deepStrictEqual(yield* series("effected.s3.http.requests"), [requests("HEAD", "error", 1)]);
				assert.strictEqual((yield* histogram("effected.s3.http.duration")).count, 1);
			}),
		),
	);

	it.effect("reads the status off a status-filtered consumer client's failure", () =>
		isolated(
			Effect.gen(function* () {
				const filtered = HttpClient.filterStatusOk(
					HttpClient.make((request) =>
						Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 503 }))),
					),
				);
				yield* Effect.exit(run(over(filtered), (s3) => s3.head("a.json")));
				assert.deepStrictEqual(yield* series("effected.s3.http.requests"), [requests("HEAD", "5xx", 1)]);
			}),
		),
	);

	it.effect("records the attempt's duration from the test clock", () =>
		isolated(
			Effect.gen(function* () {
				// Signing is real WebCrypto, so the test waits for the request to arrive before moving the clock.
				const arrived = yield* Deferred.make<void>();
				const slow = HttpClient.make((request) =>
					Deferred.succeed(arrived, undefined).pipe(
						Effect.andThen(Effect.sleep("250 millis")),
						Effect.as(HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))),
					),
				);
				const fiber = yield* Effect.forkChild(run(over(slow), (s3) => s3.delete("a.json")));
				yield* Deferred.await(arrived);
				yield* Effect.yieldNow;
				yield* TestClock.adjust("250 millis");
				yield* Fiber.join(fiber);
				const state = yield* histogram("effected.s3.http.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 0.25);
			}),
		),
	);

	it.effect("counts an attempt a timeout interrupts as cancelled, with its elapsed duration", () =>
		isolated(
			Effect.gen(function* () {
				const arrived = yield* Deferred.make<void>();
				const silent = HttpClient.make(() => Deferred.succeed(arrived, undefined).pipe(Effect.andThen(Effect.never)));
				const fiber = yield* Effect.forkChild(
					Effect.exit(run(over(silent), (s3) => s3.head("a.json").pipe(Effect.timeout("2 seconds")))),
				);
				yield* Deferred.await(arrived);
				yield* Effect.yieldNow;
				yield* TestClock.adjust("2 seconds");
				const exit = yield* Fiber.join(fiber);
				assert.strictEqual(exit._tag, "Failure", "the timeout still fails the call");
				assert.deepStrictEqual(yield* series("effected.s3.http.requests"), [requests("HEAD", "cancelled", 1)]);
				const state = yield* histogram("effected.s3.http.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 2);
			}),
		),
	);
});

describe("s3 metric tag values", () => {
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
