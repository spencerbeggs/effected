// The shared vocabulary of resolution: what a resolver returns, and how it fails.

import * as Schema from "effect/Schema";

export {
	FreshnessError,
	NoMatchingVersionError,
	ResolutionSource,
	ResolvedVersions,
	UnresolvableDefaultError,
} from "./internal/resolvedVersions.js";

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
