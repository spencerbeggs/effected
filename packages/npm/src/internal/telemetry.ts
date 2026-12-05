/**
 * Span attribute and log annotation keys this package emits.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects a call site that writes a key outside
 * this object or the semantic-convention allowlist.
 */
export const Attr = {
	audience: "effected.npm.audience",
	credentialKind: "effected.npm.credential_kind",
	npmrcPath: "effected.npm.npmrc_path",
	packageDir: "effected.npm.package_dir",
	packageName: "effected.npm.package_name",
	packageVersion: "effected.npm.package_version",
	registry: "effected.npm.registry",
	tarballPath: "effected.npm.tarball_path",
} as const;
