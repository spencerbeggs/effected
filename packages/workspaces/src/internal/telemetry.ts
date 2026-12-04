/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	catalogCount: "effected.workspaces.catalog_count",
	fileCount: "effected.workspaces.file_count",
	packageCount: "effected.workspaces.package_count",
	releaseAgeMinutes: "effected.workspaces.release_age_minutes",
	rootMarker: "effected.workspaces.root_marker",
} as const;
