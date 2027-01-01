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
 *   const node = yield* NodeResolver.NodeResolver;
 *   const bun = yield* BunResolver.BunResolver;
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

/** Resolving Bun versions. */
export * as BunResolver from "./BunResolver.js";
/** Resolving Deno versions. */
export * as DenoResolver from "./DenoResolver.js";
/** How requests to GitHub are authenticated. */
export * as GitHubAuth from "./GitHubAuth.js";
/** A repository's tags and releases over the GitHub REST API, and the errors every release feed fails with. */
export * as GitHubReleaseFeed from "./GitHubReleaseFeed.js";
/** The names of the three JavaScript runtimes. */
export * as JsRuntime from "./JsRuntime.js";
/** A published Node.js release, and its lifecycle phase under a schedule. */
export * as NodeRelease from "./NodeRelease.js";
/** Resolving Node.js versions. */
export * as NodeResolver from "./NodeResolver.js";
/** The Node.js release schedule and the lifecycle phases derived from it. */
export * as NodeSchedule from "./NodeSchedule.js";
/** What a resolver returns, and how it fails. */
export * as ResolvedVersions from "./ResolvedVersions.js";
/** The publisher's SHA-256 digest for a runtime archive, fetched from its checksum file. */
export * as RuntimeChecksum from "./RuntimeChecksum.js";
/** Where a runtime release is downloaded from, and how its archive is laid out. */
export * as RuntimeDistribution from "./RuntimeDistribution.js";
