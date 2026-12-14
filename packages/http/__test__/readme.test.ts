// The README's examples, compiled and run, so the published page cannot drift from the API.
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ResponseBody } from "../src/index.js";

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
});
