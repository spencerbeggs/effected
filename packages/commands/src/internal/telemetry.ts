/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	argumentCount: "effected.commands.argument_count",
	command: "effected.commands.command",
	escalated: "effected.commands.escalated",
	stopReason: "effected.commands.stop_reason",
	runOnceKey: "effected.commands.run_once_key",
	runOnceOutcome: "effected.commands.run_once_outcome",
	toolName: "effected.commands.tool_name",
	toolSource: "effected.commands.tool_source",
} as const;
