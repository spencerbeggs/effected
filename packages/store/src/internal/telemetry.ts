/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	adoptedCount: "effected.store.adopted_count",
	importedCount: "effected.store.imported_count",
	migratorTable: "effected.store.migrator_table",
} as const;
