/**
 * Changeset files, `.changeset/config.json` and the release plan as Effect
 * schemas and pure functions.
 *
 * @remarks
 * {@link ChangesetFile} parses one file and {@link PendingChangesets} reads a
 * repository's pending set. {@link ChangesetConfig} decodes the config.
 * {@link ReleasePlan} works out what those release, including packages reached
 * only as dependents. Nothing here versions a package; `ChangesetFile.write`
 * is the one write, of a single changeset file.
 *
 * @packageDocumentation
 */

export { BreakingFloor, FloorCause } from "./BreakingFloors.js";
export { BumpType, ReleaseType } from "./BumpType.js";
export type {
	ChangelogEntryOptions,
	ChangelogFunctions,
	GetDependencyReleaseLine,
	GetReleaseLine,
} from "./Changelog.js";
export {
	Changelog,
	ChangelogError,
	ComprehensiveRelease,
	ModCompWithPackage,
	NewChangeset,
	NewChangesetWithCommit,
	PackageJSON,
	VersionType,
} from "./Changelog.js";
export { ChangesetConfig } from "./ChangesetConfig.js";
export type { ChangesetFileInput } from "./ChangesetFile.js";
export { ChangesetFile, ChangesetMetadata, ParsedChangeset } from "./ChangesetFile.js";
export type { VersioningErrorCode } from "./errors.js";
export {
	AmbiguousPackageError,
	ChangesetConfigError,
	ChangesetParseError,
	ChangesetRenderError,
	LedgerError,
	MissingPackageError,
	SnapshotPreModeError,
	SnapshotTemplateError,
	UnknownPackageError,
	VersioningError,
} from "./errors.js";
export type { Consumption } from "./Ledger.js";
export { Ledger, LedgerEntry } from "./Ledger.js";
export type { PendingChangesetFailure, ProjectRef, SettledChangesets } from "./PendingChangesets.js";
export { PendingChangeset, PendingChangesets } from "./PendingChangesets.js";
export { PreState } from "./PreState.js";
export type { RegistryVersionsShape } from "./RegistryVersions.js";
export { RegistryVersions } from "./RegistryVersions.js";
export { ReleaseCause } from "./ReleaseCause.js";
export { ChangesetMove, ManifestEdit, RangeEdit, ReleaseEdits } from "./ReleaseEdits.js";
export type { ReleaseManagerDetectOptions } from "./ReleaseManager.js";
export { ReleaseManager } from "./ReleaseManager.js";
export type { ReleaseSnapshot } from "./ReleasePlan.js";
export { PlannedRelease, ReleaseContext, ReleasePlan } from "./ReleasePlan.js";
export type { VersioningViolation } from "./VersioningCheck.js";
export { EpicOutOfBand, FixedOutOfStep, VersioningCheck } from "./VersioningCheck.js";
