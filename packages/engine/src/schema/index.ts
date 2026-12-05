/**
 * The `effected schema` machinery the tool's front ends share.
 *
 * @packageDocumentation
 */

// What `SchemaRun.run` and `SchemaValidate.run` fail with from the library, so a front end names them through the
// engine.
export type {
	CanonicalJsonError,
	InstanceValidatorError,
	SchemaConversionError,
	SchemaFileReadError,
	SchemaFileWriteError,
	SchemaValidatorError,
	UndeclaredAnnotationKeyError,
} from "@effected/schemastore";
export { AjvInstanceValidator } from "./AjvInstanceValidator.js";
export { AjvValidator } from "./AjvValidator.js";
export {
	ConfigLoadError,
	type ConfigLoadOptions,
	ConfigLoader,
	ConfigNotFoundError,
	type LoadedConfig,
} from "./ConfigLoader.js";
export { Report } from "./Report.js";
export {
	CatalogDirError,
	FrozenVersionIdMismatchError,
	FrozenVersionMissingError,
	type RunOptions,
	Runner,
	type SchemaChecked,
} from "./Runner.js";
export {
	CatalogConflict,
	CatalogReport,
	CatalogSliceReport,
	DocumentDiff,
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
