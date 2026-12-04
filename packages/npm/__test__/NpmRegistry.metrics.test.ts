import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Metric } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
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

const readTags = (replies: ReadonlyArray<Response | "fail">) =>
	Effect.exit(
		Effect.gen(function* () {
			return yield* (yield* NpmRegistry).distTags("pkg");
		}).pipe(Effect.provide(NpmRegistry.layer.pipe(Layer.provide(scripted(replies))))),
	);

describe("NpmRegistry outbound HTTP metrics", () => {
	it.effect("counts a 2xx attempt by method and status class and times it once", () =>
		isolated(
			Effect.gen(function* () {
				yield* readTags([new Response(JSON.stringify({ latest: "1.0.0" }), { status: 200 })]);
				assert.deepStrictEqual(yield* series("effected.npm.http.requests"), [requests("GET", "2xx", 1)]);
				const [duration] = yield* series("effected.npm.http.duration");
				assert.deepStrictEqual(duration?.attributes, { unit: "s", "http.request.method": "GET" });
				assert.strictEqual((duration?.state as { count: number } | undefined)?.count, 1);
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
});
