/**
 * The version a local build writes into the emitted manifest: `version` with the next release version as build
 * metadata (`0.44.0+next.0.45.0`), or `undefined` when there is nothing to mark.
 *
 * @remarks
 * A package linked from `dist/prod` otherwise claims the version already on the registry, with nothing to say it holds
 * unreleased work. SemVer ignores build metadata when it orders and matches versions, so every range that admits
 * `version` admits the marked one; a prerelease or the next version itself would fall outside them.
 *
 * A version already holding build metadata is left alone: SemVer allows one `+`.
 */
export const markedVersion = (version: string | undefined, next: string | undefined): string | undefined =>
	version === undefined || next === undefined || next === version || version.includes("+") || next.includes("+")
		? undefined
		: `${version}+next.${next}`;
