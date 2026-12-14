/**
 * The publisher's SHA-256 digest for a Node.js, Bun or Deno archive, fetched
 * from the checksum file a `RuntimeDistribution` names.
 *
 * @remarks
 * The effectful companion of `@effected/runtimes/distribution`: that subpath
 * says where an archive and its checksum file are, with no IO; this one
 * fetches the file through `HttpClient`, the only requirement, and reads the
 * archive's entry. It imports neither the resolvers, the GitHub client nor
 * the bundled release snapshots, so an Action bundle can carry it.
 *
 * `RuntimeChecksum.sha256` answers `Option.none()` with no request when the
 * publisher ships no checksum for the release, a `ChecksumFetchError` when
 * the file could not be fetched, and a `ChecksumFileError` when it arrived
 * but does not name exactly one valid digest for the archive.
 *
 * @example
 * ```ts
 * import { RuntimeChecksum } from "@effected/runtimes/checksum";
 * import { RuntimeDistribution } from "@effected/runtimes/distribution";
 * import { Effect, Option } from "effect";
 * import { FetchHttpClient } from "effect/http";
 *
 * const program = Effect.gen(function* () {
 *   const node = yield* RuntimeDistribution.resolve("node", { version: "24.11.0", os: "linux", arch: "x64" });
 *   const sha256 = yield* RuntimeChecksum.sha256(node);
 *   // `None` when the publisher ships no checksum for the release.
 *   return { url: node.url, sha256: Option.getOrUndefined(sha256) };
 * });
 *
 * Effect.runPromise(program.pipe(Effect.provide(FetchHttpClient.layer)));
 * ```
 *
 * @packageDocumentation
 */

export {
	ChecksumFetchError,
	ChecksumFileError,
	type ChecksumLocation,
	type ChecksumSubject,
	RuntimeChecksum,
	type RuntimeChecksumError,
	type RuntimeChecksumOptions,
} from "./RuntimeChecksum.js";
