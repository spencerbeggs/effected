import { assert, describe, it } from "@effect/vitest";
import * as Range from "@effected/semver/Range";
import { Effect, Layer } from "effect";
import { BunResolver, DenoResolver, GitHubReleaseFeed, ResolvedVersions } from "../src/index.js";

const release = (tag: string, date = "2024-03-01T00:00:00Z") =>
	GitHubReleaseFeed.Entry.make({ tag_name: tag, draft: false, prerelease: false, published_at: date });

/** A client that serves a canned release list, whatever repository it is asked for. */
const feedServing = (releases: ReadonlyArray<GitHubReleaseFeed.Entry>) =>
	Layer.succeed(GitHubReleaseFeed.GitHubReleaseFeed)({
		listReleases: () => Effect.succeed(releases),
		listTags: () => Effect.succeed([]),
	});

/** A client whose every call fails, to drive the auto strategy onto its fallback. */
const deadFeed = Layer.succeed(GitHubReleaseFeed.GitHubReleaseFeed)({
	listReleases: () => Effect.fail(new GitHubReleaseFeed.NetworkError({ url: "https://api.github.com", cause: "down" })),
	listTags: () => Effect.fail(new GitHubReleaseFeed.NetworkError({ url: "https://api.github.com", cause: "down" })),
});

describe("BunResolver", () => {
	it.effect("resolves live releases and marks them as api", () =>
		Effect.gen(function* () {
			const result = yield* Effect.gen(function* () {
				const resolver = yield* BunResolver.BunResolver;
				return yield* resolver.resolve({ range: "^1.0.0", increments: "patch" });
			}).pipe(
				Effect.provide(
					BunResolver.layer.pipe(
						Layer.provide(feedServing([release("bun-v1.2.0"), release("bun-v1.1.0"), release("bun-v0.9.0")])),
					),
				),
			);

			assert.strictEqual(result.source, "api", "a live answer must say so");
			assert.deepStrictEqual(result.versions, ["1.2.0", "1.1.0"], "the bun- prefix is stripped and ^1 excludes 0.9");
			assert.strictEqual(result.latest, "1.2.0");
			assert.isUndefined(result.lts, "bun has no LTS notion");
		}),
	);

	it.effect("the auto strategy falls back to the snapshot and marks it as cache", () =>
		Effect.gen(function* () {
			const result = yield* Effect.gen(function* () {
				const resolver = yield* BunResolver.BunResolver;
				return yield* resolver.resolve({ range: "^1.0.0" });
			}).pipe(Effect.provide(BunResolver.layer.pipe(Layer.provide(deadFeed))));

			assert.strictEqual(result.source, "cache");
			assert.isAbove(result.versions.length, 0);
		}),
	);

	it.effect("the fresh strategy fails rather than serving a snapshot", () =>
		Effect.gen(function* () {
			// `exit._tag === "Failure"` alone would stay green for a regression that
			// failed with any error at all — including the NetworkError leaking straight
			// through, which is precisely what `FreshnessError` exists to wrap.
			const error = yield* Effect.flip(
				Effect.gen(function* () {
					const resolver = yield* BunResolver.BunResolver;
					return yield* resolver.resolve({ range: "^1.0.0" });
				}).pipe(Effect.provide(BunResolver.layerFresh.pipe(Layer.provide(deadFeed)))),
			);
			assert.instanceOf(error, ResolvedVersions.FreshnessError);
			assert.strictEqual(error.runtime, "bun");
		}),
	);

	it.effect("a default range that matches nothing fails rather than being dropped", () =>
		Effect.gen(function* () {
			// Bun has no LTS fallback, so an unresolvable default could only ever have
			// been silently omitted from the response. Silently omitting a field the
			// caller explicitly asked for is the same defect as node's silent LTS swap.
			const error = yield* Effect.flip(
				Effect.gen(function* () {
					const resolver = yield* BunResolver.BunResolver;
					return yield* resolver.resolve({ range: "^1.0.0", defaultVersion: ">=900" });
				}).pipe(Effect.provide(BunResolver.layerOffline)),
			);
			assert.instanceOf(error, ResolvedVersions.UnresolvableDefaultError);
			assert.strictEqual(error.runtime, "bun");
			assert.strictEqual(error.defaultVersion, ">=900");
		}),
	);

	it.effect("a default range that does match is still resolved", () =>
		Effect.gen(function* () {
			const result = yield* Effect.gen(function* () {
				const resolver = yield* BunResolver.BunResolver;
				return yield* resolver.resolve({ range: "^1.0.0", defaultVersion: "^1.0.0" });
			}).pipe(Effect.provide(BunResolver.layerOffline));
			assert.isDefined(result.default);
			assert.strictEqual(result.default, result.latest, "the newest match of the default range");
		}),
	);

	it.effect("drops drafts, prereleases and undated releases", () =>
		Effect.gen(function* () {
			const result = yield* Effect.gen(function* () {
				const resolver = yield* BunResolver.BunResolver;
				return yield* resolver.resolve({ range: "*", increments: "patch" });
			}).pipe(
				Effect.provide(
					BunResolver.layer.pipe(
						Layer.provide(
							feedServing([
								release("bun-v1.2.0"),
								GitHubReleaseFeed.Entry.make({
									tag_name: "bun-v1.3.0",
									draft: true,
									prerelease: false,
									published_at: "2024-04-01T00:00:00Z",
								}),
								GitHubReleaseFeed.Entry.make({
									tag_name: "bun-v1.4.0",
									draft: false,
									prerelease: true,
									published_at: "2024-05-01T00:00:00Z",
								}),
								// v3 invented `new Date()` for an undated release, which made
								// every historical one look like it shipped today.
								GitHubReleaseFeed.Entry.make({
									tag_name: "bun-v1.5.0",
									draft: false,
									prerelease: false,
									published_at: null,
								}),
								GitHubReleaseFeed.Entry.make({
									tag_name: "not-a-version",
									draft: false,
									prerelease: false,
									published_at: "2024-06-01T00:00:00Z",
								}),
							]),
						),
					),
				),
			);

			assert.deepStrictEqual(result.versions, ["1.2.0"]);
		}),
	);

	it.effect("an invalid range is a range error", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				Effect.gen(function* () {
					const resolver = yield* BunResolver.BunResolver;
					return yield* resolver.resolve({ range: "%%%" });
				}).pipe(Effect.provide(BunResolver.layerOffline)),
			);
			assert.instanceOf(error, Range.InvalidRangeError);
		}),
	);

	it.effect("a range matching nothing is a not-found naming bun", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				Effect.gen(function* () {
					const resolver = yield* BunResolver.BunResolver;
					return yield* resolver.resolve({ range: ">=900" });
				}).pipe(Effect.provide(BunResolver.layerOffline)),
			);
			assert.instanceOf(error, ResolvedVersions.NoMatchingVersionError);
			assert.strictEqual(error.runtime, "bun");
			assert.isUndefined(error.phases, "phases are a Node concept and must not appear here");
		}),
	);
});

describe("DenoResolver", () => {
	it.effect("strips a leading v and reports live provenance", () =>
		Effect.gen(function* () {
			const result = yield* Effect.gen(function* () {
				const resolver = yield* DenoResolver.DenoResolver;
				return yield* resolver.resolve({ range: "^2.0.0", increments: "patch" });
			}).pipe(
				Effect.provide(DenoResolver.layer.pipe(Layer.provide(feedServing([release("v2.1.0"), release("v2.0.0")])))),
			);

			assert.strictEqual(result.source, "api");
			assert.deepStrictEqual(result.versions, ["2.1.0", "2.0.0"]);
		}),
	);

	it.effect("resolves from the bundled snapshot offline", () =>
		Effect.gen(function* () {
			const result = yield* Effect.gen(function* () {
				const resolver = yield* DenoResolver.DenoResolver;
				return yield* resolver.resolve({ range: "^2.0.0" });
			}).pipe(Effect.provide(DenoResolver.layerOffline));

			assert.strictEqual(result.source, "cache");
			assert.isAbove(result.versions.length, 0);
		}),
	);

	it.effect("a not-found names deno, not bun", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				Effect.gen(function* () {
					const resolver = yield* DenoResolver.DenoResolver;
					return yield* resolver.resolve({ range: ">=900" });
				}).pipe(Effect.provide(DenoResolver.layerOffline)),
			);
			assert.instanceOf(error, ResolvedVersions.NoMatchingVersionError);
			assert.strictEqual(error.runtime, "deno");
		}),
	);
});
