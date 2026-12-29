import * as SemVer from "@effected/semver/SemVer";

/**
 * The oldest pnpm `PackagePublish.publishWithProvenance` runs: the only version its routing was tested against.
 * Public as `PackagePublish.provenancePnpmFloor`.
 *
 * @internal
 */
export const PNPM_PROVENANCE_FLOOR_VERSION: SemVer.SemVer = SemVer.make(12, 30, 1);

/** {@link PNPM_PROVENANCE_FLOOR_VERSION} as text, for messages. @internal */
export const PNPM_PROVENANCE_FLOOR: string = PNPM_PROVENANCE_FLOOR_VERSION.toString();
