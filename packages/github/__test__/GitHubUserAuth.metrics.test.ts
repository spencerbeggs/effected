import { assert, describe, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Layer, Metric, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { GitHubUserAuth } from "../src/GitHubUserAuth.js";
import type { Reply } from "./fixtures.js";
import { fetchClient, hangingFetch, scriptedFetch } from "./fixtures.js";

/**
 * The outbound HTTP instruments of the OAuth calls `GitHubUserAuth` sends through the application's `HttpClient`.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates. The token endpoint, client id and tokens are never tags.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

const series = (id: string) =>
	Effect.map(Metric.snapshot, (all) =>
		all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
	);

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

const layerOver = (fetch: typeof globalThis.fetch) =>
	GitHubUserAuth.layer({
		clientId: "Iv23liClientId",
		clientSecret: Redacted.make("secret"),
		timeout: "3 seconds",
	}).pipe(Layer.provide(fetchClient(fetch)));

const refresh = Effect.flatMap(GitHubUserAuth, (auth) => auth.refresh({ refreshToken: Redacted.make("ghr_x") }));

const refreshWith = (replies: ReadonlyArray<Reply>) =>
	Effect.exit(refresh.pipe(Effect.provide(layerOver(scriptedFetch(replies).fetch))));

describe("GitHubUserAuth outbound HTTP metrics", () => {
	it.effect("counts a token POST by status class and times it once", () =>
		isolated(
			Effect.gen(function* () {
				yield* refreshWith([{ status: 200, body: { access_token: "ghu_x", token_type: "bearer", scope: "" } }]);
				yield* refreshWith([{ status: 404, body: { message: "Not Found" } }]);
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [
					requests("POST", "2xx", 1),
					requests("POST", "4xx", 1),
				]);
				assert.strictEqual((yield* histogram("effected.github.http.duration")).count, 2);
				for (const entry of yield* Metric.snapshot)
					for (const value of Object.values(entry.attributes ?? {}))
						assert.notInclude(value, "github.com", "no endpoint is a tag value");
			}),
		),
	);

	it.effect("counts a network failure as error", () =>
		isolated(
			Effect.gen(function* () {
				const offline: typeof globalThis.fetch = () => Promise.reject(new TypeError("fetch failed"));
				yield* Effect.exit(refresh.pipe(Effect.provide(layerOver(offline))));
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [requests("POST", "error", 1)]);
			}),
		),
	);

	it.effect("counts a call its timeout interrupts as cancelled, with its elapsed duration", () =>
		isolated(
			Effect.gen(function* () {
				const hanging = hangingFetch("request");
				const fiber = yield* Effect.forkChild(Effect.exit(refresh.pipe(Effect.provide(layerOver(hanging.fetch)))));
				yield* Deferred.await(hanging.started);
				yield* TestClock.adjust("3 seconds");
				const exit = yield* Fiber.join(fiber);
				assert.strictEqual(exit._tag, "Failure", "the timeout still fails the call");
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [requests("POST", "cancelled", 1)]);
				const state = yield* histogram("effected.github.http.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 3);
			}),
		),
	);

	it.effect("counts a call its timeout interrupts mid-body as cancelled, timing the body read", () =>
		isolated(
			Effect.gen(function* () {
				const hanging = hangingFetch("body");
				const fiber = yield* Effect.forkChild(Effect.exit(refresh.pipe(Effect.provide(layerOver(hanging.fetch)))));
				yield* Deferred.await(hanging.started);
				yield* TestClock.adjust("3 seconds");
				const exit = yield* Fiber.join(fiber);
				assert.strictEqual(exit._tag, "Failure", "the timeout still fails the call");
				assert.strictEqual(hanging.bodyCancelled(), 1, "the body read was aborted");
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [requests("POST", "cancelled", 1)]);
				const state = yield* histogram("effected.github.http.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 3);
			}),
		),
	);

	it.effect("counts a call whose body read fails as error", () =>
		isolated(
			Effect.gen(function* () {
				const broken: typeof globalThis.fetch = async () =>
					new Response(
						new ReadableStream<Uint8Array>({ pull: (controller) => controller.error(new TypeError("terminated")) }),
						{ status: 200, headers: { "content-type": "application/json" } },
					);
				const exit = yield* Effect.exit(refresh.pipe(Effect.provide(layerOver(broken))));
				assert.strictEqual(exit._tag, "Failure");
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [requests("POST", "error", 1)]);
			}),
		),
	);
});
