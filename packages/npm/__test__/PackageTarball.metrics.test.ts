import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Layer, Metric, Option, Schema } from "effect";
import { Digest } from "effect/crypto";
import { HttpClient, HttpClientResponse } from "effect/http";
import { NpmRegistry, PackageTarball, PublishedVersion } from "../src/index.js";
import { scripted } from "./publish-fixtures.js";

/**
 * The outbound HTTP instruments at both `PackageTarball` request sites: the `extract` download and the `changelog`
 * read.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`. The registry lookup is a stub, so the only request either test
 * sends is the tarball download it is about.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

const series = (id: string) =>
	Effect.map(Metric.snapshot, (all) =>
		all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
	);

const requests = (method: string, statusClass: string, count: number) => ({
	attributes: { unit: "{request}", "http.request.method": method, status_class: statusClass },
	state: { count, incremental: true },
});

const TARBALL = "https://registry.test/some-pkg/-/some-pkg-1.2.3.tgz";
const version = Schema.decodeUnknownSync(PublishedVersion)({ name: "some-pkg", version: "1.2.3", tarball: TARBALL });

/** Every request answers 404. */
const notFound = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make((request) =>
		Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 404 }))),
	),
);

describe("PackageTarball outbound HTTP metrics", () => {
	it.effect("counts the extract download", () =>
		isolated(
			Effect.gen(function* () {
				const layer = PackageTarball.layer.pipe(
					Layer.provide(
						Layer.mergeAll(
							scripted(() => ({ exit: 0 })).layer,
							MemoryFileSystem.layer,
							Digest.layerWebCrypto,
							notFound,
						),
					),
				);
				yield* Effect.exit(
					Effect.gen(function* () {
						return yield* (yield* PackageTarball).extract(version);
					}).pipe(Effect.scoped, Effect.provide(layer)),
				);
				assert.deepStrictEqual(yield* series("effected.npm.http.requests"), [requests("GET", "4xx", 1)]);
			}),
		),
	);

	it.effect("counts the changelog read", () =>
		isolated(
			Effect.gen(function* () {
				const registry = Layer.mock(NpmRegistry)({ version: () => Effect.succeed(Option.some(version)) });
				yield* Effect.exit(
					PackageTarball.changelog({ registry: "https://registry.test" }, "some-pkg", "1.2.3").pipe(
						Effect.provide(Layer.merge(registry, notFound)),
					),
				);
				assert.deepStrictEqual(yield* series("effected.npm.http.requests"), [requests("GET", "4xx", 1)]);
			}),
		),
	);
});
