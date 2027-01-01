// Resolving Deno versions.

import type * as Range from "@effected/semver/Range";
import * as SemVer from "@effected/semver/SemVer";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type { GitHubReleaseFeed, GitHubReleaseFeedError } from "./GitHubReleaseFeed.js";
import { denoDefaults } from "./internal/defaults/deno.js";
import type { GitHubRuntimeShape } from "./internal/githubRuntime.js";
import { build } from "./internal/githubRuntime.js";
import type { ReleaseIndex } from "./internal/releaseIndex.js";
import { populateAuto, populateFresh, populateOffline } from "./internal/strategy.js";
import type {
	FreshnessError,
	NoMatchingVersionError,
	ResolvedVersions,
	UnresolvableDefaultError,
} from "./ResolvedVersions.js";
import { Increments } from "./ResolvedVersions.js";

/**
 * One published Deno release.
 *
 * @public
 */
export class DenoRelease extends Schema.Class<DenoRelease>("DenoRelease")({
	/** The released version. */
	version: SemVer.SemVer,
	/** When it was published. */
	date: Schema.DateTimeUtc,
}) {}

/**
 * How to resolve Deno versions.
 *
 * @public
 */
export const DenoResolverOptions = Schema.Struct({
	/** The semver range to match. Defaults to `*`. */
	range: Schema.optionalKey(Schema.String),
	/** How to group matches. Defaults to `latest`. */
	increments: Schema.optionalKey(Increments),
	/** A range whose newest match becomes the `default` field. */
	defaultVersion: Schema.optionalKey(Schema.String),
});

/**
 * How to resolve Deno versions.
 *
 * @public
 */
export type DenoResolverOptions = typeof DenoResolverOptions.Type;

/**
 * Resolves a semver range to concrete Deno versions, with release data from GitHub
 * (`denoland/deno`) or a bundled snapshot.
 *
 * @remarks
 * Choose a strategy with the layer: `layer` tries GitHub and falls back to the
 * snapshot, `layerFresh` fails rather than fall back, and `layerOffline` uses
 * only the snapshot. `resolve` fails with `InvalidRangeError`,
 * `NoMatchingVersionError`, `UnresolvableDefaultError` or `FreshnessError`.
 *
 * @example
 * ```ts
 * import { DenoResolver } from "@effected/runtimes";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const resolver = yield* DenoResolver;
 *   return (yield* resolver.resolve({ range: "^2.0.0" })).latest;
 * }).pipe(Effect.provide(DenoResolver.layerOffline));
 * ```
 *
 * @public
 */
export class DenoResolver extends Context.Service<
	DenoResolver,
	{
		/** Resolve a range to the matching versions, newest first. */
		readonly resolve: (
			options?: DenoResolverOptions,
		) => Effect.Effect<
			ResolvedVersions,
			Range.InvalidRangeError | NoMatchingVersionError | UnresolvableDefaultError | FreshnessError
		>;
	}
>()("@effected/runtimes/DenoResolver") {
	/**
	 * Try GitHub, fall back to the bundled snapshot.
	 *
	 * Lazy: building the layer performs no IO. The feed is fetched by the first
	 * `resolve` and shared by every later (and concurrent) one; a fallback to
	 * the snapshot is memoized like any other successful population.
	 */
	static readonly layer: Layer.Layer<DenoResolver, never, GitHubReleaseFeed> = mk(this, (index, live, offline) =>
		populateAuto(index, "deno", live, offline),
	);

	/**
	 * GitHub or nothing.
	 *
	 * Lazy: building the layer performs no IO, so an unreachable feed surfaces
	 * as a `FreshnessError` from `resolve`, not from layer acquisition. A failed
	 * fetch is not memoized — the next `resolve` retries; a successful one is.
	 * Resolves running concurrently share one fetch and its outcome, so when
	 * that fetch fails, every one of them fails with its `FreshnessError`.
	 */
	static readonly layerFresh: Layer.Layer<DenoResolver, never, GitHubReleaseFeed> = mk(this, (index, live) =>
		populateFresh(index, "deno", live),
	);

	/**
	 * The bundled snapshot only. Requires nothing and performs no IO — the
	 * snapshot is decoded lazily by the first `resolve`, like the live layers.
	 */
	static readonly layerOffline: Layer.Layer<DenoResolver> = mk(this, (index, _live, offline) =>
		populateOffline(index, offline),
	);
}

/**
 * The tag arrives as `this` rather than by name.
 *
 * A static initializer runs while the module-scope `DenoResolver` binding is
 * still in its temporal dead zone, so naming the class here throws "Cannot
 * access 'DenoResolver' before initialization" at import time. Inside a static
 * initializer `this` *is* the class, which is why `Layer.effect(this, ...)` is
 * the idiomatic v4 spelling.
 */
function mk<E extends FreshnessError, RIn>(
	tag: Context.Key<DenoResolver, GitHubRuntimeShape>,
	strategy: (
		index: ReleaseIndex<DenoRelease>,
		live: Effect.Effect<ReadonlyArray<DenoRelease>, GitHubReleaseFeedError, GitHubReleaseFeed>,
		offline: Effect.Effect<ReadonlyArray<DenoRelease>>,
	) => Effect.Effect<void, E, RIn>,
): Layer.Layer<DenoResolver, never, RIn> {
	return build(
		{
			tag,
			runtime: "deno",
			owner: "denoland",
			repo: "deno",
			// span-seal-allow: internal/githubRuntime.ts passes SpanSeal.seal where it applies traceResolve.
			traceResolve: Effect.fn("effected.runtimes.DenoResolver.resolve"),
			defaults: denoDefaults,
			make: (fields) => DenoRelease.make(fields),
		},
		strategy,
	);
}
