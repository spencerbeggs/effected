/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	bucket: "effected.s3.bucket",
	keyLength: "effected.s3.key_length",
	prefixLength: "effected.s3.prefix_length",
} as const;
