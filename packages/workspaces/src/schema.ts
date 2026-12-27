/**
 * The workspace release vocabulary as pure schemas, for code that must load on
 * workerd: a Cloudflare Worker that reads a repository's publish shape and
 * versioning without a filesystem.
 *
 * @remarks
 * This entry point reaches `effect` and `@effected/telemetry` (which depends
 * only on `effect`), and no `node:` module, no other kit package, and no
 * filesystem-backed module of this package. The classes are
 * the ones the package root exports, not copies, so a value decoded here is an
 * instance of the root's class and a schema extended here composes with the
 * root's services.
 *
 * {@link PublishConfig} is the typed `publishConfig` projection and
 * {@link PublishTarget} a resolved publish destination. {@link VersioningStrategy}
 * classifies a workspace and derives its {@link ReleaseTag}s, with
 * {@link TagStyle} and {@link TrackingTag} beside them. `VersioningStrategy.detect`
 * is still a static of the class, so its requirement types are re-exported here
 * as types only; running it needs the root's `WorkspaceDiscovery` layer, which
 * this entry never loads.
 *
 * @example
 * ```ts
 * import { PublishConfig, VersioningStrategy } from "@effected/workspaces/schema";
 * import { Schema } from "effect";
 *
 * const config = Schema.decodeUnknownSync(PublishConfig)({ access: "public" });
 * const strategy = VersioningStrategy.classify({ packages: ["@acme/a", "@acme/b"] });
 * const tags = strategy.tagsFor([{ name: "@acme/a", version: "1.2.3" }]).map((tag) => tag.value);
 * ```
 *
 * @packageDocumentation
 */

// `VersioningStrategy.detect`'s requirement and error closure, as types only.
export type {
	PublishabilityDetector,
	PublishabilityDetectorShape,
} from "./Publishability.js";
export { PublishTarget } from "./Publishability.js";
// This module is an ENTRY POINT: api-extractor models it as its own surface,
// so every type its signatures name is re-exported here. The type-only block
// at the end is `VersioningStrategy.detect`'s requirement and error closure;
// `export type` is erased, so none of those modules loads at run time.
export { PublishConfig } from "./PublishConfig.js";
export {
	ReleaseTag,
	type TagClassification,
	type TagFormatOptions,
	TagStyle,
	TrackingTag,
	type TrackingTagOptions,
	classifyTag,
} from "./ReleaseTag.js";
export {
	type ClassifyOptions,
	type PackageRelease,
	type VersioningDetectOptions,
	VersioningStrategy,
	VersioningStrategyType,
} from "./VersioningStrategy.js";
export type {
	PackageNotFoundError,
	WorkspaceDiscovery,
	WorkspaceDiscoveryError,
	WorkspaceDiscoveryFailure,
	WorkspaceDiscoveryOptions,
	WorkspaceDiscoveryShape,
	WorkspaceInfo,
	WorkspaceLookupFailure,
	WorkspacePatternError,
} from "./WorkspaceDiscovery.js";
export type { WorkspaceMarker, WorkspaceRootMatch } from "./WorkspaceMarker.js";
export type { DependencyDiff, WorkspaceManifestError, WorkspacePackage } from "./WorkspacePackage.js";
export type {
	FindWorkspaceRootOptions,
	WorkspaceRoot,
	WorkspaceRootNotFoundError,
	WorkspaceRootShape,
} from "./WorkspaceRoot.js";
