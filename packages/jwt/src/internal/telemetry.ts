/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	audience: "effected.jwt.audience",
	droppedKeyCount: "effected.jwt.dropped_key_count",
	issuer: "effected.jwt.issuer",
	keyCount: "effected.jwt.key_count",
} as const;
