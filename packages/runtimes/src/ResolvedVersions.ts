// The shared vocabulary of resolution: what a resolver returns, and how it fails.

import * as Schema from "effect/Schema";
import { NodePhase } from "./NodeSchedule.js";
import { Runtime } from "./Runtime.js";

/**
 * Where a resolution's release data came from.
 *
 * - `api` — a live fetch of the upstream feed succeeded.
 * - `cache` — the bundled snapshot was used, either because the offline
 *   strategy was chosen or because the auto strategy fell back to it.
 *
 * This is honest provenance: a caller can always tell a live answer from a
 * snapshot served after a network failure.
 *
 * @public
 */
export const ResolutionSource = Schema.Literals(["api", "cache"]);

/**
 * Where a resolution's release data came from.
 *
 * @public
 */
export type ResolutionSource = typeof ResolutionSource.Type;

/**
 * The granularity at which matching versions are grouped.
 *
 * - `latest` — the newest version of each major line.
 * - `minor` — the newest patch of each minor line.
 * - `patch` — every matching release.
 *
 * @public
 */
export const Increments = Schema.Literals(["latest", "minor", "patch"]);

/**
 * The granularity at which matching versions are grouped.
 *
 * @public
 */
export type Increments = typeof Increments.Type;

/**
 * What every resolver returns: the matching versions, the newest one, and where the data came from.
 *
 * @public
 */
export class ResolvedVersions extends Schema.Class<ResolvedVersions>("ResolvedVersions")({
	/** Whether this answer came from a live feed or the bundled snapshot. */
	source: ResolutionSource,
	/** Every matching version, newest first. */
	versions: Schema.Array(Schema.String),
	/** The newest matching version. Always present — an empty match is an error, not an empty result. */
	latest: Schema.String,
	/** The newest matching LTS version. Node only, and only when one matches. */
	lts: Schema.optionalKey(Schema.String),
	/** The version the caller asked to treat as the default, resolved. */
	default: Schema.optionalKey(Schema.String),
}) {}

/**
 * No release matched the constraint.
 *
 * Distinct from an invalid constraint: `@effected/semver`'s `InvalidRangeError`
 * says the range is malformed, this says the range is fine and nothing matched.
 *
 * @public
 */
export class NoMatchingVersionError extends Schema.TaggedError<NoMatchingVersionError>()("NoMatchingVersionError", {
	/** The runtime that was searched. */
	runtime: Runtime,
	/** The semver range that matched nothing. */
	constraint: Schema.String,
	/** The lifecycle phases the search was restricted to. Node only. */
	phases: Schema.optionalKey(Schema.Array(NodePhase)),
}) {
	override get message(): string {
		const where = this.phases?.length ? ` in the phases ${this.phases.join(", ")}` : "";
		return `no ${this.runtime} release matches "${this.constraint}"${where}`;
	}
}

/**
 * An explicit `defaultVersion` was asked for and nothing matched it.
 *
 * Distinct from {@link NoMatchingVersionError}, which says the *main* range
 * matched nothing. Here the main range resolved fine and the caller's separate
 * default range did not.
 *
 * It has to be its own failure rather than a silently dropped field. `default`
 * is `optionalKey`, so an unresolvable default could simply be omitted — and for
 * Node, whose default falls back to the LTS pick, the caller would then be handed
 * the LTS version as though they had asked for it. Naming a default that does not
 * exist is a mistake, and it reaches the caller as one.
 *
 * @public
 */
export class UnresolvableDefaultError extends Schema.TaggedError<UnresolvableDefaultError>()(
	"UnresolvableDefaultError",
	{
		/** The runtime that was searched. */
		runtime: Runtime,
		/** The range the caller asked to treat as the default. */
		defaultVersion: Schema.String,
	},
) {
	override get message(): string {
		return `no ${this.runtime} release matches the default version "${this.defaultVersion}"`;
	}
}

/**
 * Fresh data was required and could not be obtained.
 *
 * Raised only by the `layerFresh` strategy, at layer construction: the caller
 * asked for live data and said, by choosing that strategy, that a snapshot is
 * not an acceptable substitute.
 *
 * @public
 */
export class FreshnessError extends Schema.TaggedError<FreshnessError>()("FreshnessError", {
	/** The runtime whose feed could not be reached. */
	runtime: Runtime,
	/** The underlying transport or parse failure. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `fresh ${this.runtime} release data was required, and the live feed could not provide it`;
	}
}
