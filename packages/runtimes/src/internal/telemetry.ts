/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	githubOwner: "effected.runtimes.github_owner",
	githubRepo: "effected.runtimes.github_repo",
	runtime: "effected.runtimes.runtime",
	versionRange: "effected.runtimes.version_range",
} as const;
