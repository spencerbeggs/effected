/**
 * The `effected package build`, `effected action build` and `effected action init` machinery the tool's front ends share.
 *
 * @packageDocumentation
 */

export type { BuildIssues, BuildReport, BundleResult, ValidationIssue } from "@effected/bundler";
export {
	ActionBuildResult,
	ActionValidation,
	BuildResult,
	ValidationResult,
} from "@effected/bundler";
// What `BuildRun.run` fails with when the build journal cannot be written, so a front end names it through the engine.
export type { AppendError } from "@effected/jsonl";
export {
	ActionInit,
	type ActionInitDeps,
	type ActionInitInput,
	ActionInitResult,
	ActionMetadataInvalidError,
	ActionMetadataMissingError,
	ActionScaffold,
	ActionScaffoldFile,
	type ActionScaffoldInput,
	ScaffoldConflict,
	ScaffoldConflictError,
	ScaffoldExistsError,
	ScaffoldWriteError,
} from "./ActionInit.js";
export {
	ActionRun,
	type ActionRunDeps,
	type ActionRunInput,
	type ActionRunProgress,
	NotAnActionError,
} from "./ActionRun.js";
export { ActionRunResult } from "./ActionRunResult.js";
export { BuildLockHolder, type BuildLockOptions, BuildLockTimeoutError } from "./BuildLock.js";
export {
	type BuildProgress,
	BuildRun,
	type BuildRunDeps,
	type BuildRunInput,
	NotAPackageError,
} from "./BuildRun.js";
export { BuildRunResult } from "./BuildRunResult.js";
export {
	BuildWatch,
	type BuildWatchOptions,
	DEFAULT_EXCLUDES,
	type WatchTarget,
	type WatchTrigger,
} from "./BuildWatch.js";
