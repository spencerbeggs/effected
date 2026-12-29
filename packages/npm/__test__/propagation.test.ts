import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Option, Schema } from "effect";
import { Digest } from "effect/crypto";
import { HttpClient, HttpClientResponse } from "effect/http";
import { NpmRegistry, PackageTarball, PublishedVersion } from "../src/index.js";
import { scripted } from "./publish-fixtures.js";

const TARBALL = "https://registry.test/some-pkg/-/some-pkg-1.2.3.tgz";
const version = Schema.decodeUnknownSync(PublishedVersion)({ name: "some-pkg", version: "1.2.3", tarball: TARBALL });

/** A client recording every request's headers and answering 404. */
const recording = () => {
	const seen: Array<Readonly<Record<string, string>>> = [];
	const client = HttpClient.make((request) =>
		Effect.sync(() => {
			seen.push(request.headers);
			return HttpClientResponse.fromWeb(request, new Response(null, { status: 404 }));
		}),
	);
	return { seen, client, layer: Layer.succeed(HttpClient.HttpClient, client) };
};

describe("npm trace context", () => {
	it.effect("sends the registry no trace context from any request site under a live tracer", () =>
		Effect.gen(function* () {
			const { seen, client, layer } = recording();
			// The control: the same client, used directly, propagates, so the recorder sees the headers when sent.
			yield* client.get("https://elsewhere.example/");
			assert.property(seen[0], "traceparent");
			assert.property(seen[0], "b3");

			yield* Effect.exit(
				Effect.flatMap(NpmRegistry, (registry) => registry.distTags("pkg")).pipe(
					Effect.provide(NpmRegistry.layer.pipe(Layer.provide(layer))),
				),
			);
			const tarball = PackageTarball.layer.pipe(
				Layer.provide(
					Layer.mergeAll(scripted(() => ({ exit: 0 })).layer, MemoryFileSystem.layer, Digest.layerWebCrypto, layer),
				),
			);
			yield* Effect.exit(
				Effect.flatMap(PackageTarball, (tarballs) => tarballs.extract(version)).pipe(
					Effect.scoped,
					Effect.provide(tarball),
				),
			);
			const registry = Layer.mock(NpmRegistry)({ version: () => Effect.succeed(Option.some(version)) });
			yield* Effect.exit(
				PackageTarball.changelog({ registry: "https://registry.test" }, "some-pkg", "1.2.3").pipe(
					Effect.provide(Layer.merge(registry, layer)),
				),
			);

			assert.strictEqual(seen.length, 4);
			for (const headers of seen.slice(1)) {
				assert.notProperty(headers, "traceparent");
				assert.notProperty(headers, "b3");
			}
		}),
	);
});
