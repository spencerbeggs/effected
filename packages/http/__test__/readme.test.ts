// The README's examples, compiled and run, so the published page cannot drift from the API.
import { assert, describe, it } from "@effect/vitest";
import { MetricSnapshot } from "@effected/testing";
import { Effect, Layer, Metric } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { HttpMetrics, HttpTracing, ResponseBody } from "../src/index.js";

// README: Count requests and keep trace context in
const requests = Metric.counter("myapp.http.requests", { attributes: { unit: "{request}" }, incremental: true });
const duration = Metric.histogram("myapp.http.duration", {
	attributes: { unit: "s" },
	boundaries: [0.01, 0.1, 1, 10],
});

export const thirdPartyClient = Effect.map(HttpClient.HttpClient, (client) =>
	HttpMetrics.instrument(HttpTracing.withoutPropagation(client), { requests, duration }),
);

// README: Read a body under a cap
export const fetchKeys = (url: string) =>
	Effect.flatMap(HttpClient.get(url), (response) => ResponseBody.readLimitedText(response, { maxBytes: "1 MiB" }));

// README: Tell the refusals apart
export const describeChecksum = (response: HttpClientResponse.HttpClientResponse) =>
	ResponseBody.readLimited(response, { maxBytes: "64 KiB" }).pipe(
		Effect.map((bytes) => `read ${bytes.byteLength} bytes`),
		Effect.catchTag("HttpBodyTooLargeError", (error) =>
			Effect.succeed(
				error.reason === "declared"
					? `refused unread: the server declared ${error.declaredBytes} bytes`
					: `stopped reading past ${error.maxBytes} bytes`,
			),
		),
	);

const respond = (body: Uint8Array | string, headers: Record<string, string> = {}) =>
	HttpClientResponse.fromWeb(HttpClientRequest.get("https://example.test/"), new Response(body, { headers }));

describe("README examples", () => {
	it.effect("fetchKeys reads a small body through the client", () =>
		Effect.gen(function* () {
			const client = HttpClient.make((request) =>
				Effect.succeed(HttpClientResponse.fromWeb(request, new Response('{"keys":[]}'))),
			);
			const text = yield* fetchKeys("https://issuer.test/jwks").pipe(
				Effect.provide(Layer.succeed(HttpClient.HttpClient, client)),
			);
			assert.strictEqual(text, '{"keys":[]}');
		}),
	);

	it.effect("describeChecksum tells a declared refusal from a streamed overrun", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* describeChecksum(respond("abc")), "read 3 bytes");
			assert.strictEqual(
				yield* describeChecksum(respond("x", { "content-length": "100000" })),
				"refused unread: the server declared 100000 bytes",
			);
			assert.strictEqual(
				yield* describeChecksum(respond(new Uint8Array(65 * 1024))),
				"stopped reading past 65536 bytes",
			);
		}),
	);

	it.effect("thirdPartyClient counts a request and sends no trace context", () =>
		MetricSnapshot.isolated(
			Effect.gen(function* () {
				const seen: Array<Readonly<Record<string, string>>> = [];
				const base = HttpClient.make((request) =>
					Effect.sync(() => {
						seen.push(request.headers);
						return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }));
					}),
				);
				const client = yield* thirdPartyClient.pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, base)));
				yield* client.get("https://third-party.test/");
				assert.notProperty(seen[0], "traceparent");
				assert.deepStrictEqual(yield* MetricSnapshot.series("myapp.http.requests"), [
					{
						attributes: { unit: "{request}", "http.request.method": "GET", status_class: "2xx" },
						state: { count: 1, incremental: true },
					},
				]);
			}),
		),
	);
});
