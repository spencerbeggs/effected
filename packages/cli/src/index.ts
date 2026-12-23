/**
 * The `effected` command's tree and version. The runnable program is the
 * `./main` entrypoint.
 *
 * @packageDocumentation
 */

export {
	ActionBuildFailedError,
	ActionConfigError,
	ActionInitError,
	ActionRunError,
} from "./commands/action/errors.js";
export type { ActionCommandDeps } from "./commands/action/execute.js";
export type { ActionCommandError } from "./commands/action/index.js";
export type { CommandServices } from "./commands/output.js";
export { ConflictingLevelError } from "./commands/output.js";
export { BuildFailedError, PackageConfigError, PackageRunError } from "./commands/package/errors.js";
export type { PackageCommandDeps, PackageCommandError } from "./commands/package/execute.js";
export type { CommandDeps, CommandError } from "./commands/root.js";
export { makeRootCommand } from "./commands/root.js";
export {
	CatalogMergeError,
	DriftError,
	GateError,
	NoConfigError,
	SchemaConfigError,
	SchemaRunError,
	StaleError,
	ValidationFailedError,
} from "./commands/schema/errors.js";
export type { SchemaCommandDeps, SchemaExecuteError } from "./commands/schema/execute.js";
export type { SchemaCommandError } from "./commands/schema/index.js";
export type { SchemaValidateError } from "./commands/schema/validate.js";
export { WatchUnderCiError } from "./commands/watch.js";
export { CLI_VERSION } from "./version.js";
