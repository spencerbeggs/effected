import { assert, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Effect, Option } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as HttpTracing from "../src/HttpTracing.js";

/**
 * `it.effect` runs under core's native tracer, so core's client opens a span for each request and, with propagation
 * on, writes `b3` and `traceparent`.
 */
const recording = () => {
	const seen: Array<Readonly<Record<string, string>>> = [];
	const client = HttpClient.make((request) =>
		Effect.sync(() => {
			seen.push(request.headers);
			return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }));
		}),
	);
	return { seen, client };
};

describe("HttpTracing.withoutPropagation", () => {
	it.effect("the control: the bare client sends trace context under a live tracer", () =>
		Effect.gen(function* () {
			const { seen, client } = recording();
			yield* client.get("https://third-party.test/");
			assert.property(seen[0], "traceparent");
			assert.property(seen[0], "b3");
		}),
	);

	it.effect("sends no trace context from any request", () =>
		Effect.gen(function* () {
			const { seen, client } = recording();
			const quiet = HttpTracing.withoutPropagation(client);
			yield* quiet.get("https://third-party.test/a");
			yield* quiet.post("https://third-party.test/b");
			assert.strictEqual(seen.length, 2);
			for (const headers of seen) {
				assert.notProperty(headers, "traceparent");
				assert.notProperty(headers, "b3");
			}
		}),
	);

	it.effect("still records core's client span, under the caller's", () =>
		Effect.gen(function* () {
			const { client } = recording();
			const quiet = HttpTracing.withoutPropagation(client);
			const { spans } = yield* SpanCapture.run(quiet.get("https://third-party.test/").pipe(Effect.withSpan("caller")));
			const clientSpan = spans.find((span) => span.kind === "client");
			if (clientSpan === undefined) return assert.fail("no client span");
			assert.deepStrictEqual(clientSpan.parent, Option.some("caller"));
			assert.strictEqual(clientSpan.attributes.get("http.request.method"), "GET");
		}),
	);

	it.effect("leaves propagation on for requests outside the wrapped client", () =>
		Effect.gen(function* () {
			const { seen, client } = recording();
			HttpTracing.withoutPropagation(client);
			yield* client.get("https://own-service.test/");
			assert.property(seen[0], "traceparent");
		}),
	);
});
