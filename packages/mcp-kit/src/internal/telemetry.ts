/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	toolName: "effected.mcp_kit.tool_name",
	toolReplayed: "effected.mcp_kit.tool_replayed",
} as const;
