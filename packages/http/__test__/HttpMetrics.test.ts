import { assert, describe, it } from "@effect/vitest";
import { MetricSnapshot } from "@effected/testing";
import { Deferred, Effect, Fiber, Metric } from "effect";
import type { HttpClientRequest } from "effect/http";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import * as HttpMetrics from "../src/HttpMetrics.js";

/**
 * The outbound HTTP family's shared recording, over instruments declared here as a package declares its own.
 *
 * @remarks
 * Every test runs in `MetricSnapshot.isolated`, a fresh registry, so no count carries over. Durations are driven by
 * `TestClock`: no test reads the real clock.
 */
const { isolated, series, histogram } = MetricSnapshot;

const instruments = {
	requests: Metric.counter("test.http.requests", { attributes: { unit: "{request}" }, incremental: true }),
	duration: Metric.histogram("test.http.duration", { attributes: { unit: "s" }, boundaries: [0.5, 1, 5] }),
	retries: Metric.counter("test.http.retries", { attributes: { unit: "{retry}" }, incremental: true }),
};

const requests = (method: string, statusClass: string, count: number) => ({
	attributes: { unit: "{request}", "http.request.method": method, status_class: statusClass },
	state: { count, incremental: true },
});

const respond = (
	request: HttpClientRequest.HttpClientRequest,
	status: number,
	body: ConstructorParameters<typeof Response>[0] = null,
) => HttpClientResponse.fromWeb(request, new Response(body, { status }));

/** A client answering every request with `status`. */
const answering = (status: number, body: ConstructorParameters<typeof Response>[0] = null) =>
	HttpClient.make((request) => Effect.succeed(respond(request, status, body)));

/** A body stream that errors once read, so the response arrives and its body cannot be read. */
const brokenBody = () =>
	new ReadableStream<Uint8Array>({
		pull(controller) {
			controller.error(new TypeError("body broke"));
		},
	});

describe("HttpMetrics.methodTag", () => {
	it("tags the standard methods in upper case and any other as _OTHER", () => {
		assert.deepStrictEqual(
			["GET", "get", "post", "HEAD", "put", "PATCH", "delete", "options", "TRACE", "CONNECT", "PURGE", ""].map(
				HttpMetrics.methodTag,
			),
			["GET", "GET", "POST", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS", "_OTHER", "_OTHER", "_OTHER", "_OTHER"],
		);
	});
});

describe("HttpMetrics.statusClass", () => {
	it("classes an integer in 200 to 599 by its hundreds and anything else as error", () => {
		assert.deepStrictEqual(
			[199, 200, 299, 300, 399, 400, 499, 500, 599, 600, 204.5, Number.NaN].map(HttpMetrics.statusClass),
			["error", "2xx", "2xx", "3xx", "3xx", "4xx", "4xx", "5xx", "5xx", "error", "error", "error"],
		);
	});
});

describe("HttpMetrics.observeAttempt", () => {
	it.effect("counts a success by its status and times it with the clock", () =>
		isolated(
			Effect.gen(function* () {
				const attempt = Effect.as(TestClock.adjust("2 seconds"), 204);
				const value = yield* HttpMetrics.observeAttempt(
					instruments,
					"post",
					(status: number) => status,
					() => "no-response",
				)(attempt);
				assert.strictEqual(value, 204);
				assert.deepStrictEqual(yield* series("test.http.requests"), [requests("POST", "2xx", 1)]);
				const timed = yield* histogram("test.http.duration");
				assert.strictEqual(timed.count, 1);
				assert.strictEqual(timed.sum, 2);
				const [duration] = yield* series("test.http.duration");
				assert.deepStrictEqual(duration?.attributes, { unit: "s", "http.request.method": "POST" });
			}),
		),
	);

	it.effect("counts a typed failure by what failureStatus answers, and keeps the failure", () =>
		isolated(
			Effect.gen(function* () {
				const observe = HttpMetrics.observeAttempt<number, { readonly status: number | undefined }>(
					instruments,
					"GET",
					(status) => status,
					(error) => error.status ?? "no-response",
				);
				const refused = yield* Effect.flip(observe(Effect.fail({ status: 503 })));
				assert.deepStrictEqual(refused, { status: 503 });
				yield* Effect.flip(observe(Effect.fail({ status: undefined })));
				assert.deepStrictEqual(yield* series("test.http.requests"), [
					requests("GET", "5xx", 1),
					requests("GET", "error", 1),
				]);
			}),
		),
	);

	it.effect("counts a defect as error and lets it through", () =>
		isolated(
			Effect.gen(function* () {
				const exit = yield* Effect.exit(
					HttpMetrics.observeAttempt(
						instruments,
						"GET",
						(status: number) => status,
						() => 200,
					)(Effect.die("boom")),
				);
				assert.isTrue(exit._tag === "Failure");
				assert.deepStrictEqual(yield* series("test.http.requests"), [requests("GET", "error", 1)]);
			}),
		),
	);

	it.effect("counts an interrupted attempt as cancelled, with its elapsed duration", () =>
		isolated(
			Effect.gen(function* () {
				const started = yield* Deferred.make<void>();
				const fiber = yield* Effect.forkChild(
					HttpMetrics.observeAttempt(
						instruments,
						"GET",
						(status: number) => status,
						() => "no-response",
					)(Effect.andThen(Deferred.succeed(started, undefined), Effect.never)),
				);
				yield* Deferred.await(started);
				yield* TestClock.adjust("3 seconds");
				yield* Fiber.interrupt(fiber);
				assert.deepStrictEqual(yield* series("test.http.requests"), [requests("GET", "cancelled", 1)]);
				assert.strictEqual((yield* histogram("test.http.duration")).sum, 3);
			}),
		),
	);
});

describe("HttpMetrics.instrument", () => {
	it.effect("counts each attempt by method and status class", () =>
		isolated(
			Effect.gen(function* () {
				const ok = HttpMetrics.instrument(answering(200), instruments);
				yield* ok.get("https://host.test/a");
				yield* HttpMetrics.instrument(answering(404), instruments).del("https://host.test/a");
				assert.deepStrictEqual(yield* series("test.http.requests"), [
					requests("GET", "2xx", 1),
					requests("DELETE", "4xx", 1),
				]);
				const durations = yield* series("test.http.duration");
				assert.deepStrictEqual(
					durations.map((entry) => entry.attributes?.["http.request.method"]),
					["GET", "DELETE"],
				);
				assert.deepStrictEqual(yield* series("test.http.retries"), []);
			}),
		),
	);

	it.effect("counts a status-filtered refusal by the status of the response it carries", () =>
		isolated(
			Effect.gen(function* () {
				const client = HttpClient.filterStatusOk(HttpMetrics.instrument(answering(503), instruments));
				const error = yield* Effect.flip(client.get("https://host.test/"));
				assert.strictEqual(error.reason._tag, "StatusCodeError");
				assert.deepStrictEqual(yield* series("test.http.requests"), [requests("GET", "5xx", 1)]);
			}),
		),
	);

	it.effect("counts any failure carrying a response by its status, a transport failure as error", () =>
		isolated(
			Effect.gen(function* () {
				const decodeFailed = HttpClient.make((request) =>
					Effect.fail(
						new HttpClientError.HttpClientError({
							reason: new HttpClientError.DecodeError({ request, response: respond(request, 200) }),
						}),
					),
				);
				const offline = HttpClient.make((request) =>
					Effect.fail(
						new HttpClientError.HttpClientError({
							reason: new HttpClientError.TransportError({ request, cause: new TypeError("fetch failed") }),
						}),
					),
				);
				yield* Effect.flip(HttpMetrics.instrument(decodeFailed, instruments).get("https://host.test/"));
				yield* Effect.flip(HttpMetrics.instrument(offline, instruments).get("https://host.test/"));
				assert.deepStrictEqual(yield* series("test.http.requests"), [
					requests("GET", "2xx", 1),
					requests("GET", "error", 1),
				]);
			}),
		),
	);

	it.effect("stops timing at the response headers: a body read afterwards adds no duration", () =>
		isolated(
			Effect.gen(function* () {
				const client = HttpMetrics.instrument(answering(200, "body"), instruments);
				const response = yield* client.get("https://host.test/");
				yield* TestClock.adjust("4 seconds");
				assert.strictEqual(yield* response.text, "body");
				assert.strictEqual((yield* histogram("test.http.duration")).sum, 0);
			}),
		),
	);
});

describe("HttpMetrics.instrumentWithBody", () => {
	it.effect("reads the body inside the attempt, once, and the caller reads the same bytes", () =>
		isolated(
			Effect.gen(function* () {
				let pulls = 0;
				const client = HttpMetrics.instrumentWithBody(
					HttpClient.make((request) =>
						Effect.succeed(
							respond(
								request,
								200,
								new ReadableStream<Uint8Array>({
									pull(controller) {
										pulls++;
										controller.enqueue(new TextEncoder().encode("whole"));
										controller.close();
									},
								}),
							),
						),
					),
					instruments,
				);
				const response = yield* client.get("https://host.test/");
				// Read inside the attempt already: the stream was pulled before the caller touched it.
				assert.strictEqual(pulls, 1);
				assert.strictEqual(yield* response.text, "whole");
				assert.strictEqual(pulls, 1);
				assert.deepStrictEqual(yield* series("test.http.requests"), [requests("GET", "2xx", 1)]);
			}),
		),
	);

	it.effect("counts a body that fails to read as error, not by its status line", () =>
		isolated(
			Effect.gen(function* () {
				const client = HttpMetrics.instrumentWithBody(
					HttpClient.make((request) => Effect.succeed(respond(request, 200, brokenBody()))),
					instruments,
				);
				const error = yield* Effect.flip(client.get("https://host.test/"));
				assert.strictEqual(error.reason._tag, "DecodeError");
				assert.deepStrictEqual(yield* series("test.http.requests"), [requests("GET", "error", 1)]);
			}),
		),
	);

	it.effect("the control: the same broken body counts by its status under instrument", () =>
		isolated(
			Effect.gen(function* () {
				const client = HttpMetrics.instrument(
					HttpClient.make((request) => Effect.succeed(respond(request, 200, brokenBody()))),
					instruments,
				);
				const response = yield* client.get("https://host.test/");
				yield* Effect.flip(response.text);
				assert.deepStrictEqual(yield* series("test.http.requests"), [requests("GET", "2xx", 1)]);
			}),
		),
	);

	it.effect("counts a status-filtered refusal by its status", () =>
		isolated(
			Effect.gen(function* () {
				const client = HttpMetrics.instrumentWithBody(HttpClient.filterStatusOk(answering(429)), instruments);
				yield* Effect.flip(client.get("https://host.test/"));
				assert.deepStrictEqual(yield* series("test.http.requests"), [requests("GET", "4xx", 1)]);
			}),
		),
	);
});

describe("HttpMetrics.recordRetry", () => {
	it.effect("counts one retry by method", () =>
		isolated(
			Effect.gen(function* () {
				yield* HttpMetrics.recordRetry(instruments, "put");
				yield* HttpMetrics.recordRetry(instruments, "PUT");
				yield* HttpMetrics.recordRetry(instruments, "brew");
				assert.deepStrictEqual(yield* series("test.http.retries"), [
					{ attributes: { unit: "{retry}", "http.request.method": "PUT" }, state: { count: 2, incremental: true } },
					{ attributes: { unit: "{retry}", "http.request.method": "_OTHER" }, state: { count: 1, incremental: true } },
				]);
			}),
		),
	);
});

describe("HttpMetrics.countRetries", () => {
	const retriesCounted = Effect.map(series("test.http.retries"), (all) =>
		all.reduce((sum, { state }) => sum + (state as { readonly count: number }).count, 0),
	);

	it.effect("counts every run after the first, and none for an attempt that succeeds first time", () =>
		isolated(
			Effect.gen(function* () {
				let runs = 0;
				const flaky = Effect.suspend(() => (++runs < 3 ? Effect.fail("transient") : Effect.succeed(runs)));
				const result = yield* HttpMetrics.countRetries(instruments, "GET", flaky, (counted) =>
					Effect.retry(counted, { times: 5 }),
				);
				assert.strictEqual(result, 3);
				assert.strictEqual(yield* retriesCounted, 2);

				yield* HttpMetrics.countRetries(instruments, "GET", Effect.succeed(1), (counted) =>
					Effect.retry(counted, { times: 5 }),
				);
				assert.strictEqual(yield* retriesCounted, 2);
			}),
		),
	);

	it.effect("counts from zero on each run of the returned effect", () =>
		isolated(
			Effect.gen(function* () {
				let runs = 0;
				// Fails every other run: each run of `fetched` takes exactly one retry.
				const alternating = Effect.suspend(() => (++runs % 2 === 1 ? Effect.fail("transient") : Effect.succeed(runs)));
				const fetched = HttpMetrics.countRetries(instruments, "POST", alternating, (counted) =>
					Effect.retry(counted, { times: 5 }),
				);
				yield* fetched;
				yield* fetched;
				// A counter shared across runs would count the second run's first attempt as a retry too (3).
				assert.deepStrictEqual(yield* series("test.http.retries"), [
					{ attributes: { unit: "{retry}", "http.request.method": "POST" }, state: { count: 2, incremental: true } },
				]);
			}),
		),
	);
});
