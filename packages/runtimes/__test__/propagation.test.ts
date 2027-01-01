import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { GitHubAuth, GitHubReleaseFeed } from "../src/index.js";
import * as RuntimeChecksum from "../src/RuntimeChecksum.js";
import * as RuntimeDistribution from "../src/RuntimeDistribution.js";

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
			yield* Effect.flatMap(GitHubReleaseFeed.GitHubReleaseFeed, (client) =>
				client.listReleases("oven-sh", "bun", { pages: 1 }),
			).pipe(
				Effect.provide(GitHubReleaseFeed.layer.pipe(Layer.provide(Layer.mergeAll(GitHubAuth.layerAnonymous, http)))),
			);
			assert.strictEqual(seen.length, 2);
			assert.isFalse(seen[1]?.has("traceparent"));
			assert.isFalse(seen[1]?.has("b3"));
		}),
	);

	it.effect("sends a checksum host no trace context under a live tracer", () =>
		Effect.gen(function* () {
			const seen: Array<Headers> = [];
			const fake: typeof globalThis.fetch = async (_input, init) => {
				seen.push(new Headers(init?.headers));
				return new Response(`${"a".repeat(64)}  bun-linux-x64.zip\n`, { status: 200 });
			};
			const http = FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fake)));
			// The control, as above: the same transport used directly sends the headers.
			yield* HttpClient.get("https://elsewhere.example/").pipe(Effect.provide(http));
			assert.isTrue(seen[0]?.has("traceparent"));
			const bun = yield* RuntimeDistribution.resolve("bun", { version: "1.4.5", os: "linux", arch: "x64" });
			yield* RuntimeChecksum.sha256(bun).pipe(Effect.provide(http));
			assert.strictEqual(seen.length, 2);
			assert.isFalse(seen[1]?.has("traceparent"));
			assert.isFalse(seen[1]?.has("b3"));
		}),
	);
});
