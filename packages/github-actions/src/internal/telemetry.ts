/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	artifactId: "effected.github_actions.artifact_id",
	artifactName: "effected.github_actions.artifact_name",
	audience: "effected.github_actions.audience",
	cacheKeyLength: "effected.github_actions.cache_key_length",
	checkDocumentOutcome: "effected.github_actions.check_document_outcome",
	packageManagerName: "effected.github_actions.package_manager_name",
	packageManagerVersion: "effected.github_actions.package_manager_version",
	processId: "effected.github_actions.process_id",
	toolName: "effected.github_actions.tool_name",
	toolVersion: "effected.github_actions.tool_version",
} as const;
