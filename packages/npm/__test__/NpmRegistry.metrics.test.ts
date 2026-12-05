import { assert, describe, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Layer, Metric } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { methodTag, statusClass } from "../src/internal/metrics.js";
import { NpmRegistry } from "../src/NpmRegistry.js";

/**
 * The outbound HTTP instruments.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates. The read's own outcome is ignored: an attempt counts whether the
 * document decodes or not.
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

/** A client answering each request with the next scripted response, or a transport failure for `"fail"`. */
const scripted = (replies: ReadonlyArray<Response | "fail">) => {
	let index = 0;
	return Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.suspend(() => {
				const reply = replies[Math.min(index++, replies.length - 1)];
				return reply === "fail" || reply === undefined
					? Effect.fail(
							new HttpClientError.HttpClientError({
								reason: new HttpClientError.TransportError({ request, cause: new Error("ECONNRESET") }),
							}),
						)
					: Effect.succeed(HttpClientResponse.fromWeb(request, reply));
			}),
		),
	);
};

const readTags = (replies: ReadonlyArray<Response | "fail">) => readTagsOver(scripted(replies));

const readTagsOver = (client: Layer.Layer<HttpClient.HttpClient>) =>
	Effect.exit(
		Effect.gen(function* () {
			return yield* (yield* NpmRegistry).distTags("pkg");
		}).pipe(Effect.provide(NpmRegistry.layer.pipe(Layer.provide(client)))),
	);

describe("NpmRegistry outbound HTTP metrics", () => {
	it.effect("counts a 2xx attempt by method and status class and times it once", () =>
		isolated(
			Effect.gen(function* () {
				yield* readTags([new Response(JSON.stringify({ latest: "1.0.0" }), { status: 200 })]);
				assert.deepStrictEqual(yield* series("effected.npm.http.requests"), [requests("GET", "2xx", 1)]);
				const [duration] = yield* series("effected.npm.http.duration");
				assert.deepStrictEqual(duration?.attributes, { unit: "s", "http.request.method": "GET" });
				assert.strictEqual((yield* histogram("effected.npm.http.duration")).count, 1);
			}),
		),
	);

	it.effect("counts a 404 absence as 4xx and a 500 as 5xx", () =>
		isolated(
			Effect.gen(function* () {
				yield* readTags([new Response(null, { status: 404 })]);
				yield* readTags([new Response(null, { status: 500 })]);
				assert.deepStrictEqual(yield* series("effected.npm.http.requests"), [
					requests("GET", "4xx", 1),
					requests("GET", "5xx", 1),
				]);
			}),
		),
	);

	it.effect("counts a transport failure as error", () =>
		isolated(
			Effect.gen(function* () {
				yield* readTags(["fail"]);
				assert.deepStrictEqual(yield* series("effected.npm.http.requests"), [requests("GET", "error", 1)]);
			}),
		),
	);

	it.effect("counts each redirect hop as its own attempt", () =>
		isolated(
			Effect.gen(function* () {
				yield* readTags([
					new Response(null, { status: 302, headers: { location: "https://mirror.example.com/pkg" } }),
					new Response(JSON.stringify({ latest: "1.0.0" }), { status: 200 }),
				]);
				assert.deepStrictEqual(yield* series("effected.npm.http.requests"), [
					requests("GET", "3xx", 1),
					requests("GET", "2xx", 1),
				]);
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
				yield* readTagsOver(filtered);
				assert.deepStrictEqual(yield* series("effected.npm.http.requests"), [requests("GET", "5xx", 1)]);
			}),
		),
	);

	it.effect("counts an attempt a timeout interrupts as cancelled, with its elapsed duration", () =>
		isolated(
			Effect.gen(function* () {
				const arrived = yield* Deferred.make<void>();
				const silent = Layer.succeed(
					HttpClient.HttpClient,
					HttpClient.make(() => Deferred.succeed(arrived, undefined).pipe(Effect.andThen(Effect.never))),
				);
				const fiber = yield* Effect.forkChild(
					Effect.exit(
						Effect.gen(function* () {
							return yield* (yield* NpmRegistry).distTags("pkg");
						}).pipe(Effect.timeout("2 seconds"), Effect.provide(NpmRegistry.layer.pipe(Layer.provide(silent)))),
					),
				);
				yield* Deferred.await(arrived);
				yield* Effect.yieldNow;
				yield* TestClock.adjust("2 seconds");
				const exit = yield* Fiber.join(fiber);
				assert.strictEqual(exit._tag, "Failure", "the timeout still fails the read");
				assert.deepStrictEqual(yield* series("effected.npm.http.requests"), [requests("GET", "cancelled", 1)]);
				const state = yield* histogram("effected.npm.http.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 2);
			}),
		),
	);
});

describe("npm metric tag values", () => {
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
