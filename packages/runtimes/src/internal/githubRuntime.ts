// The layer builder shared by the two GitHub-hosted runtimes.
//
// Bun and Deno are the same resolver pointed at a different repository.

import type * as Range from "@effected/semver/Range";
import type * as SemVer from "@effected/semver/SemVer";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import type * as Context from "effect/Context";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { GitHubReleaseFeed } from "../GitHubReleaseFeed.js";
import type {
	FreshnessError,
	Increments,
	NoMatchingVersionError,
	ResolvedVersions,
	UnresolvableDefaultError,
} from "../ResolvedVersions.js";
import { buildReleases, fetchGitHubReleases } from "./feeds.js";
import type { GitHubReleaseFeedError } from "./httpErrors.js";
import { once } from "./once.js";
import * as ReleaseIndex from "./releaseIndex.js";
import { resolveWith } from "./resolve.js";
import { Attr } from "./telemetry.js";
import type { RawRelease } from "./types.js";

/** Options accepted by the Bun and Deno resolvers. Neither has phases or LTS. */
export interface GitHubRuntimeOptions {
	readonly range?: string;
	readonly increments?: Increments;
	readonly defaultVersion?: string;
}

/** The service shape both resolvers expose. */
export interface GitHubRuntimeShape {
	readonly resolve: (
		options?: GitHubRuntimeOptions,
	) => Effect.Effect<
		ResolvedVersions,
		Range.InvalidRangeError | NoMatchingVersionError | UnresolvableDefaultError | FreshnessError
	>;
}

/** What a resolver needs to know about its runtime, independent of strategy. */
export interface GitHubRuntimeSpec<Self, R extends { readonly version: SemVer.SemVer }> {
	readonly tag: Context.Key<Self, GitHubRuntimeShape>;
	readonly runtime: "bun" | "deno";
	readonly owner: string;
	readonly repo: string;
	/** The resolver's own `Effect.fn(name)`: each resolver is a distinct public operation, named by its own literal. */
	readonly traceResolve: Effect.fn.Traced;
	readonly defaults: ReadonlyArray<RawRelease>;
	readonly make: (fields: { readonly version: SemVer.SemVer; readonly date: DateTime.Utc }) => R;
}

/**
 * Build a **lazy** layer for a GitHub-hosted runtime around a strategy.
 *
 * Acquisition performs no IO: it builds the empty index, captures the
 * strategy's requirements from the layer scope, and gates the strategy behind
 * a run-once memo (see `internal/once.ts`). The first `resolve` runs the
 * population; concurrent first resolves share it and its outcome; success is
 * memoized for the layer's lifetime, while a failure (only the fresh strategy
 * can produce one) reaches every resolve waiting on that run and is retried
 * by the next resolve.
 *
 * The strategy's requirements still flow out into the layer's (`layerOffline`
 * requires no `GitHubReleaseFeed`), and its error channel flows into `resolve`'s —
 * stated by the types, not asserted by a cast.
 */
export const build = <Self, R extends { readonly version: SemVer.SemVer }, E extends FreshnessError, RIn>(
	spec: GitHubRuntimeSpec<Self, R>,
	strategy: (
		index: ReleaseIndex.ReleaseIndex<R>,
		live: Effect.Effect<ReadonlyArray<R>, GitHubReleaseFeedError, GitHubReleaseFeed>,
		offline: Effect.Effect<ReadonlyArray<R>>,
	) => Effect.Effect<void, E, RIn>,
): Layer.Layer<Self, never, RIn> => {
	const { tag, runtime, owner, repo, traceResolve, defaults, make } = spec;

	return Layer.effect(
		tag,
		Effect.gen(function* () {
			const index = yield* ReleaseIndex.make<R>();

			// The client is pulled from the context inside `live`, so only the
			// strategies that actually fetch carry a `GitHubReleaseFeed` requirement.
			const live = Effect.gen(function* () {
				const client = yield* GitHubReleaseFeed;
				const raw = yield* fetchGitHubReleases(client, owner, repo);
				return yield* buildReleases(raw, make);
			});

			const offline = buildReleases(defaults, make);

			const populate = yield* once(strategy(index, live, offline));

			return {
				resolve: traceResolve(function* (options?: GitHubRuntimeOptions) {
					yield* populate;
					const range = options?.range ?? "*";
					yield* Effect.annotateCurrentSpan({ [Attr.runtime]: runtime, [Attr.versionRange]: range });

					return yield* resolveWith({
						index,
						runtime,
						constraint: range,
						increments: options?.increments ?? "latest",
						defaultVersion: options?.defaultVersion,
						defaultsToLts: false,
						refine: (releases) => releases,
						pickLts: () => Option.none(),
					});
				}, SpanSeal.seal),
			};
		}),
	);
};
