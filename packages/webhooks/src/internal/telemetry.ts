/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	outcome: "effected.webhooks.outcome",
	preset: "effected.webhooks.preset",
	verifiedBy: "effected.webhooks.verified_by",
} as const;
