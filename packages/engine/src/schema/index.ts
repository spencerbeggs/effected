/**
 * The `effected schema` machinery the tool's front ends share.
 *
 * @packageDocumentation
 */

export { AjvInstanceValidator } from "./AjvInstanceValidator.js";
export { AjvValidator } from "./AjvValidator.js";
export {
	type ConfigLoadOptions,
	ConfigLoader,
	ConfigNotFoundError,
	type LoadedConfig,
	SchemastoreConfigLoadError,
} from "./ConfigLoader.js";
export { Report } from "./Report.js";
export {
	CatalogDirError,
	FrozenVersionIdMismatchError,
	FrozenVersionMissingError,
	Runner,
	type RunnerOptions,
	type SchemaChecked,
} from "./Runner.js";
export {
	CatalogConflict,
	CatalogReport,
	CatalogSliceReport,
	DocumentLineDiff,
	InvalidSlice,
	LineDiffHunkSchema,
	LineDiffLineSchema,
	MergedCatalogReport,
	RunOverride,
	RunReport,
	type SchemaOutcome,
	SchemaReport,
} from "./RunReport.js";
export {
	ConflictingFlagsError,
	type SchemaProgress,
	SchemaRun,
	type SchemaRunDeps,
	type SchemaRunInput,
	SchemaRunResult,
} from "./SchemaRun.js";
export {
	LocatedFinding,
	MissingSchemaRefError,
	PayloadError,
	SchemaResolutionError,
	SchemaValidate,
	type SchemaValidateInput,
	SourcePoint,
	ValidateReport,
} from "./SchemaValidate.js";
export { StepSummary } from "./StepSummary.js";
export { VersionCheck, VersionMismatch, VersionMismatchError } from "./VersionCheck.js";
