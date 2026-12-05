/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	eventTag: "effected.jsonl.event_tag",
	journalId: "effected.jsonl.journal_id",
} as const;
