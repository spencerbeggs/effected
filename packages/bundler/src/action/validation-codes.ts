// The one list of what an action build's validation reports. `ActionValidation` raises a finding only through a code
// listed here, and the `[action.validation] allow` table of `effected.toml` takes its keys from the warnings, so a
// code added below is allowable, and documented in the published config schema, without a second list.

/**
 * Every warning: a finding that stops a build only in strict mode. Each value says when it is raised, and is the
 * description an editor shows for the code's key under `[action.validation.allow]`.
 */
export const VALIDATION_WARNINGS = {
	ACTION_YML_MISSING: "The action's manifest, action.yml, does not exist.",
	ACTION_YML_NO_BRANDING: "action.yml has no branding table.",
	ACTION_YML_NO_BRANDING_ICON: "action.yml's branding names no icon.",
	ACTION_YML_NO_BRANDING_COLOR: "action.yml's branding names no color.",
	ACTION_YML_INPUT_NO_DESCRIPTION: "An input in action.yml has no description.",
	ACTION_YML_OUTPUT_NO_DESCRIPTION: "An output in action.yml has no description.",
	EXTERNALS_NOT_COMMITTED:
		"build.externals names a package imported at runtime, while the action is persisted under the workspace, where it has no node_modules.",
	MAX_BUNDLE_SIZE_EXCEEDED: "A bundle is larger than validation.maxBundleSize.",
	BUNDLE_CONTROL_BYTES: "A bundle holds a raw C0 control byte other than tab, newline and CR, or a DEL.",
} as const;

/** The code of a warning. */
export type ValidationWarningCode = keyof typeof VALIDATION_WARNINGS;

/** The code of an error: a finding that always stops a build, which no config can allow. */
export type ValidationErrorCode =
	| "ACTION_YML_PATH_REFUSED"
	| "ACTION_YML_SYNTAX_ERROR"
	| "ACTION_YML_SCHEMA_ERROR"
	| "MAIN_ENTRY_MISSING"
	| "ENTRY_FILE_MISSING"
	| "WORKER_ENTRY_INVALID_NAME"
	| "WORKER_ENTRY_MISSING"
	| "MAX_BUNDLE_SIZE_INVALID";
