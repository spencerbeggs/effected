/**
 * Resolve semver-compatible Node.js, Bun and Deno runtime versions.
 *
 * Three resolver services, each available in three cache strategies:
 *
 * - `layer` — fetch live, fall back to the bundled snapshot (and say so).
 * - `layerFresh` — live data or a typed failure.
 * - `layerOffline` — the bundled snapshot, no IO, no requirements.
 *
 * Every result carries honest provenance in its `source` field.
 *
 * `RuntimeDistribution` says where a release is downloaded from, with no IO, and
 * `RuntimeChecksum` fetches the publisher's SHA-256 digest for that archive.
 * Neither reaches a resolver or a bundled snapshot. Code that runs unbundled
 * imports `@effected/runtimes/RuntimeDistribution` and
 * `@effected/runtimes/RuntimeChecksum`, which load neither.
 *
 * @example
 * ```ts
 * import { GitHubReleaseFeed, BunResolver, NodeResolver } from "@effected/runtimes";
 * import { Effect, Layer } from "effect";
 * import { FetchHttpClient } from "effect/http";
 *
 * const program = Effect.gen(function* () {
 *   const node = yield* NodeResolver;
 *   const bun = yield* BunResolver;
 *   return {
 *     node: (yield* node.resolve({ range: ">=20", phases: ["active-lts"] })).latest,
 *     bun: (yield* bun.resolve({ range: "^1.0.0" })).latest,
 *   };
 * });
 *
 * const layer = Layer.mergeAll(
 *   NodeResolver.layer.pipe(Layer.provide(FetchHttpClient.layer)),
 *   BunResolver.layer.pipe(Layer.provide(GitHubReleaseFeed.layerDefault)),
 * );
 *
 * Effect.runPromise(program.pipe(Effect.provide(layer)));
 * ```
 *
 * @packageDocumentation
 */

export { BunRelease, BunResolver, BunResolverOptions } from "./BunResolver.js";
export { DenoRelease, DenoResolver, DenoResolverOptions } from "./DenoResolver.js";
export { GitHubAuth, type GitHubAuthShape } from "./GitHubAuth.js";
export {
	AuthenticationError,
	GitHubReleaseEntry,
	GitHubReleaseFeed,
	type GitHubReleaseFeedError,
	type GitHubReleaseFeedListOptions,
	type GitHubReleaseFeedShape,
	GitHubTag,
	NetworkError,
	RateLimitError,
	ResponseParseError,
} from "./GitHubReleaseFeed.js";
export { NodeRelease } from "./NodeRelease.js";
export { NodeResolver, NodeResolverOptions } from "./NodeResolver.js";
export {
	InvalidScheduleDateError,
	NodePhase,
	type NodeReleaseLine,
	NodeSchedule,
	NodeScheduleData,
	NodeScheduleEntry,
	isLtsPhase,
	nodeReleaseLine,
} from "./NodeSchedule.js";
export {
	FreshnessError,
	Increments,
	NoMatchingVersionError,
	ResolutionSource,
	ResolvedVersions,
	UnresolvableDefaultError,
} from "./ResolvedVersions.js";
export { Runtime } from "./Runtime.js";
export {
	ChecksumFetchError,
	ChecksumFileError,
	type ChecksumLocation,
	type ChecksumSubject,
	RuntimeChecksum,
	type RuntimeChecksumError,
	type RuntimeChecksumOptions,
} from "./RuntimeChecksum.js";
export {
	type DistributionError,
	type DistributionRequest,
	RuntimeArch,
	RuntimeChecksumSource,
	RuntimeDistribution,
	RuntimeHost,
	RuntimeOs,
	UnsupportedHostError,
	UnsupportedVersionError,
} from "./RuntimeDistribution.js";
