/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	catalogCount: "effected.workspaces.catalog_count",
	filesCount: "effected.workspaces.files_count",
	packagesCount: "effected.workspaces.packages_count",
	releaseAgeMinutes: "effected.workspaces.release_age_minutes",
	rootMarker: "effected.workspaces.root_marker",
} as const;
