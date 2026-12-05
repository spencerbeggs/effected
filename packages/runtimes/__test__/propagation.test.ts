import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { GitHubAuth, GitHubClient } from "../src/index.js";

const release = { tag_name: "v1.0.0", draft: false, prerelease: false, published_at: "2024-03-01T00:00:00Z" };

describe("runtimes trace context", () => {
	it.effect("sends the feed hosts no trace context under a live tracer", () =>
		Effect.gen(function* () {
			const seen: Array<Headers> = [];
			const fake: typeof globalThis.fetch = async (_input, init) => {
				seen.push(new Headers(init?.headers));
				return new Response(JSON.stringify([release]), {
					status: 200,
					headers: { "content-type": "application/json" },
				});
			};
			const http = FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fake)));
			// The control: the same transport, used directly, propagates, so the fake sees the headers when sent.
			yield* HttpClient.get("https://elsewhere.example/").pipe(Effect.provide(http));
			assert.isTrue(seen[0]?.has("traceparent"));
			assert.isTrue(seen[0]?.has("b3"));
			yield* Effect.flatMap(GitHubClient, (client) => client.listReleases("oven-sh", "bun", { pages: 1 })).pipe(
				Effect.provide(GitHubClient.layer.pipe(Layer.provide(Layer.mergeAll(GitHubAuth.anonymous, http)))),
			);
			assert.strictEqual(seen.length, 2);
			assert.isFalse(seen[1]?.has("traceparent"));
			assert.isFalse(seen[1]?.has("b3"));
		}),
	);
});
