import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber, Layer, Metric } from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { GitHubAuth, GitHubClient } from "../src/index.js";
import { methodTag, statusClass } from "../src/internal/metrics.js";

/**
 * The outbound HTTP instruments, driven through the real client over a fake `fetch`.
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

const json = (body: unknown, init: ResponseInit = {}): Response =>
	new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

const release = { tag_name: "v1.0.0", draft: false, prerelease: false, published_at: "2024-03-01T00:00:00Z" };

const listReleases = (fake: typeof globalThis.fetch) =>
	listReleasesOver(FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fake))));

const listReleasesOver = (http: Layer.Layer<HttpClient.HttpClient>) =>
	Effect.gen(function* () {
		const client = yield* GitHubClient;
		return yield* client.listReleases("oven-sh", "bun", { pages: 1 });
	}).pipe(Effect.provide(GitHubClient.layer.pipe(Layer.provide(Layer.mergeAll(GitHubAuth.anonymous, http)))));

describe("runtimes outbound HTTP metrics", () => {
	it.effect("counts a 2xx attempt by method and status class and times it once", () =>
		isolated(
			Effect.gen(function* () {
				yield* listReleases(async () => json([release]));
				assert.deepStrictEqual(yield* series("effected.runtimes.http.requests"), [requests("GET", "2xx", 1)]);
				const [duration] = yield* series("effected.runtimes.http.duration");
				assert.deepStrictEqual(duration?.attributes, { unit: "s", "http.request.method": "GET" });
				assert.strictEqual((yield* histogram("effected.runtimes.http.duration")).count, 1);
				assert.deepStrictEqual(yield* series("effected.runtimes.http.retries"), []);
			}),
		),
	);

	it.effect("counts a 4xx attempt as 4xx", () =>
		isolated(
			Effect.gen(function* () {
				yield* Effect.flip(listReleases(async () => json({ message: "Bad credentials" }, { status: 401 })));
				assert.deepStrictEqual(yield* series("effected.runtimes.http.requests"), [requests("GET", "4xx", 1)]);
			}),
		),
	);

	it.effect("counts a transport failure as error", () =>
		isolated(
			Effect.gen(function* () {
				yield* Effect.flip(listReleases(() => Promise.reject(new TypeError("fetch failed"))));
				assert.deepStrictEqual(yield* series("effected.runtimes.http.requests"), [requests("GET", "error", 1)]);
			}),
		),
	);

	it.effect("counts a rate-limit retry and both attempts", () =>
		isolated(
			Effect.gen(function* () {
				let attempt = 0;
				const fake: typeof globalThis.fetch = async () =>
					++attempt === 1
						? json(
								{},
								{
									status: 429,
									headers: {
										"content-type": "application/json",
										"x-ratelimit-limit": "60",
										"x-ratelimit-remaining": "0",
									},
								},
							)
						: json([release]);
				const fiber = yield* Effect.forkChild(listReleases(fake));
				yield* TestClock.adjust("1 minute");
				yield* Fiber.join(fiber);
				assert.deepStrictEqual(yield* series("effected.runtimes.http.requests"), [
					requests("GET", "4xx", 1),
					requests("GET", "2xx", 1),
				]);
				assert.deepStrictEqual(yield* series("effected.runtimes.http.retries"), [
					{ attributes: { unit: "{retry}", "http.request.method": "GET" }, state: { count: 1, incremental: true } },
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
				yield* Effect.exit(listReleasesOver(filtered));
				assert.deepStrictEqual(yield* series("effected.runtimes.http.requests"), [requests("GET", "5xx", 1)]);
			}),
		),
	);

	it.effect("counts an attempt a timeout interrupts as cancelled, with its elapsed duration", () =>
		isolated(
			Effect.gen(function* () {
				let arrive: () => void = () => {};
				const arrived = new Promise<void>((resolve) => {
					arrive = resolve;
				});
				const silent: typeof globalThis.fetch = () => {
					arrive();
					return new Promise<Response>(() => {});
				};
				const fiber = yield* Effect.forkChild(Effect.exit(listReleases(silent).pipe(Effect.timeout("2 seconds"))));
				yield* Effect.promise(() => arrived);
				yield* Effect.yieldNow;
				yield* TestClock.adjust("2 seconds");
				const exit = yield* Fiber.join(fiber);
				assert.strictEqual(exit._tag, "Failure", "the timeout still fails the listing");
				assert.deepStrictEqual(yield* series("effected.runtimes.http.requests"), [requests("GET", "cancelled", 1)]);
				const state = yield* histogram("effected.runtimes.http.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 2);
			}),
		),
	);
});

describe("runtimes metric tag values", () => {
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
