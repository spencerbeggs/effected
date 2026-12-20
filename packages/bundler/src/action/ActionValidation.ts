import { RuntimeEnv } from "@effected/env";
import { Yaml } from "@effected/yaml";
import type { PlatformError } from "effect";
import { Effect, FileSystem, Option, Path, Result, Schema } from "effect";
import type { ActionConfig } from "../config/ActionConfig.js";
import { ActionManifestPath } from "./ActionManifestPath.js";
import { ActionYml } from "./ActionYml.js";
import { invalidWorkerName, workerSource } from "./entries.js";
import type { ValidationErrorCode, ValidationWarningCode } from "./validation-codes.js";

/**
 * One problem a validation found.
 *
 * @public
 */
export class ValidationIssue extends Schema.Class<ValidationIssue>("ValidationIssue")({
	/** What kind of problem it is, such as `MAIN_ENTRY_MISSING`. */
	code: Schema.String,
	/** What went wrong. */
	message: Schema.String,
	/** The file at fault. */
	file: Schema.optionalKey(Schema.String),
	/** How to fix it. */
	suggestion: Schema.optionalKey(Schema.String),
	/**
	 * Why this warning is allowed: the reason `[action.validation] allow` gives for its code. Present only on an
	 * allowed warning, which is reported like any other and does not fail a strict build.
	 */
	allowed: Schema.optionalKey(Schema.String),
}) {}

/**
 * What a validation found.
 *
 * @public
 */
export class ValidationResult extends Schema.Class<ValidationResult>("ValidationResult")({
	/** Whether the build may go ahead: no errors, and in strict mode no warning that is not allowed either. */
	valid: Schema.Boolean,
	/** Problems that always stop a build. */
	errors: Schema.Array(ValidationIssue),
	/** Problems that stop a build only in strict mode, and not then when `allowed`. */
	warnings: Schema.Array(ValidationIssue),
}) {}

/**
 * How {@link ActionValidation.validate} decides strict mode.
 *
 * @public
 */
export interface ActionValidationRunOptions {
	/** Whether this run is under CI, which is what an unset `validation.strict` follows. */
	readonly ci: boolean;
	/** What the persist path is relative to: under `"workspace"` the committed action carries no `node_modules`. */
	readonly base: "package" | "workspace";
	/**
	 * The workspace root a configured `[action] manifest` must stay inside. Absent, the action's directory, so a
	 * manifest outside the package is refused unless the caller names the root.
	 */
	readonly root?: string | undefined;
}

const UNIT_BYTES: Readonly<Record<string, number>> = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };

/** A size such as `"5mb"` in bytes, counting 1024 to the next unit, or `undefined` when it does not read as one. */
const parseSize = (size: string): number | undefined => {
	const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)$/i.exec(size.trim());
	const unit = match?.[2]?.toLowerCase();
	return match?.[1] === undefined || unit === undefined ? undefined : Number(match[1]) * (UNIT_BYTES[unit] ?? 1);
};

const formatBytes = (bytes: number): string => {
	if (bytes < 1024) return `${bytes} B`;
	return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/** How many offsets a control-byte warning names, and how many of them it quotes. */
const MAX_OFFSETS = 10;
const MAX_EXCERPTS = 3;
/** How many bytes of context an excerpt takes on each side of the byte. */
const EXCERPT_RADIUS = 32;

/**
 * Whether `byte` is a C0 control other than tab, LF and CR, or DEL: what makes a text tool refuse a file.
 * A `0x7f` byte is always DEL in UTF-8, since every multi-byte sequence uses bytes at `0x80` and above.
 */
const isControlByte = (byte: number): boolean =>
	byte === 0x7f || (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d);

/** A control's name for a message: `NUL`, else `U+001B` and the like. */
const controlName = (byte: number): string =>
	byte === 0 ? "NUL" : `U+${byte.toString(16).toUpperCase().padStart(4, "0")}`;

/** Every C0 control and DEL in `text` written as a visible escape, so an excerpt is one printable line. */
const visible = (text: string): string =>
	text.replace(
		// biome-ignore lint/suspicious/noControlCharactersInRegex: the controls are what it makes visible
		/[\u0000-\u001f\u007f]/g,
		(char) => `\\x${(char.codePointAt(0) ?? 0).toString(16).padStart(2, "0")}`,
	);

/**
 * The text around the byte at `offset`, cut on UTF-8 character boundaries. A C0 byte is never part of a multi-byte
 * sequence, so the offset itself is always a boundary.
 */
const excerpt = (bytes: Uint8Array, offset: number): string => {
	const isContinuation = (at: number): boolean => ((bytes[at] ?? 0) & 0xc0) === 0x80;
	let start = Math.max(0, offset - EXCERPT_RADIUS);
	while (start < offset && isContinuation(start)) start++;
	let end = Math.min(bytes.length, offset + EXCERPT_RADIUS + 1);
	while (end < bytes.length && isContinuation(end)) end++;
	return visible(new TextDecoder().decode(bytes.subarray(start, end)));
};

/** A finding under a code `validation-codes.ts` lists, which is what keeps `validation.allow`'s keys complete. */
const issue = (
	code: ValidationErrorCode | ValidationWarningCode,
	message: string,
	file?: string,
	suggestion?: string,
): ValidationIssue =>
	ValidationIssue.make({
		code,
		message,
		...(file !== undefined ? { file } : {}),
		...(suggestion !== undefined ? { suggestion } : {}),
	});

/** Recommended fields a valid `action.yml` still leaves out. */
const recommendations = (content: Readonly<Record<string, unknown>>, file: string): ReadonlyArray<ValidationIssue> => {
	const warnings: Array<ValidationIssue> = [];
	if (!content.branding) {
		warnings.push(
			issue(
				"ACTION_YML_NO_BRANDING",
				"No branding configuration found",
				file,
				"Add branding.icon and branding.color for better marketplace visibility",
			),
		);
	} else {
		const branding = content.branding as Readonly<Record<string, unknown>>;
		if (!branding.icon) {
			warnings.push(
				issue(
					"ACTION_YML_NO_BRANDING_ICON",
					"Branding icon not specified",
					file,
					"Add branding.icon for better marketplace visibility",
				),
			);
		}
		if (!branding.color) {
			warnings.push(
				issue(
					"ACTION_YML_NO_BRANDING_COLOR",
					"Branding color not specified",
					file,
					"Add branding.color for better marketplace visibility",
				),
			);
		}
	}
	const described = (key: "inputs" | "outputs"): ReadonlyArray<readonly [string, Readonly<Record<string, unknown>>]> =>
		Object.entries((content[key] ?? {}) as Readonly<Record<string, Readonly<Record<string, unknown>>>>);
	for (const [name, input] of described("inputs")) {
		if (!input.description) {
			warnings.push(
				issue(
					"ACTION_YML_INPUT_NO_DESCRIPTION",
					`Input '${name}' has no description`,
					file,
					`Add a description for the '${name}' input`,
				),
			);
		}
	}
	for (const [name, output] of described("outputs")) {
		if (!output.description) {
			warnings.push(
				issue(
					"ACTION_YML_OUTPUT_NO_DESCRIPTION",
					`Output '${name}' has no description`,
					file,
					`Add a description for the '${name}' output`,
				),
			);
		}
	}
	return warnings;
};

const checkActionYml = Effect.fnUntraced(function* (config: ActionConfig, cwd: string, root: string) {
	const errors: Array<ValidationIssue> = [];
	const warnings: Array<ValidationIssue> = [];
	if (!config.validation.requireActionYml) return { errors, warnings };

	const fs = yield* FileSystem.FileSystem;
	const resolved = yield* Effect.result(ActionManifestPath.resolve(config, { cwd, root }));
	if (Result.isFailure(resolved)) {
		errors.push(
			issue(
				"ACTION_YML_PATH_REFUSED",
				resolved.failure.message,
				resolved.failure.path,
				"Point [action] manifest in effected.toml at a file inside the workspace root",
			),
		);
		return { errors, warnings };
	}
	const file = resolved.success;
	const name = config.manifest ?? ActionManifestPath.DEFAULT;
	if (!(yield* fs.exists(file))) {
		warnings.push(
			issue("ACTION_YML_MISSING", `${name} not found`, file, `Create ${name} to define your action metadata`),
		);
		return { errors, warnings };
	}

	const parsed = Yaml.parseResult(yield* fs.readFileString(file));
	if (Result.isFailure(parsed)) {
		errors.push(issue("ACTION_YML_SYNTAX_ERROR", parsed.failure.message, file));
		return { errors, warnings };
	}
	const content = parsed.success;
	if (!content || typeof content !== "object") {
		errors.push(issue("ACTION_YML_SYNTAX_ERROR", "action.yml must be an object", file));
		return { errors, warnings };
	}

	const decoded = yield* Effect.result(Schema.decodeUnknownEffect(ActionYml)(content));
	if (Result.isFailure(decoded)) {
		errors.push(issue("ACTION_YML_SCHEMA_ERROR", decoded.failure.message, file));
		return { errors, warnings };
	}
	warnings.push(...recommendations(content as Readonly<Record<string, unknown>>, file));
	return { errors, warnings };
});

const checkEntries = Effect.fnUntraced(function* (config: ActionConfig, cwd: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const errors: Array<ValidationIssue> = [];
	const { main, pre, post, workers } = config.entries;
	if (!(yield* fs.exists(path.resolve(cwd, main)))) {
		errors.push(
			issue(
				"MAIN_ENTRY_MISSING",
				`Main entry point not found: ${main}`,
				main,
				"Create src/main.ts or specify a different path in config",
			),
		);
	}
	for (const [name, source] of [
		["pre", pre],
		["post", post],
	] as const) {
		if (source !== undefined && !(yield* fs.exists(path.resolve(cwd, source)))) {
			errors.push(
				issue(
					"ENTRY_FILE_MISSING",
					`The ${name} entry point was not found: ${source}`,
					source,
					`Create ${source} or remove entries.${name} from the config`,
				),
			);
		}
	}
	for (const [name, worker] of Object.entries(workers)) {
		const source = workerSource(worker);
		const reason = invalidWorkerName(name);
		if (reason !== undefined) {
			errors.push(issue("WORKER_ENTRY_INVALID_NAME", `Invalid worker name "${name}": ${reason}`));
		} else if (!(yield* fs.exists(path.resolve(cwd, source)))) {
			errors.push(
				issue(
					"WORKER_ENTRY_MISSING",
					`Worker entry point not found: ${source}`,
					source,
					`Create ${source} or specify a different path for the '${name}' worker`,
				),
			);
		}
	}
	return errors;
});

/**
 * Checks an action's config, entry points and `action.yml`, and the size and bytes of what it built.
 *
 * @public
 */
export class ActionValidation {
	private constructor() {}

	/**
	 * Whether `env` describes a CI run, by `@effected/env`'s one rule: a known provider's marker, or a truthy `CI` or
	 * `CONTINUOUS_INTEGRATION`.
	 */
	static isCI(env: Readonly<Record<string, string | undefined>>): boolean {
		return Option.isSome(RuntimeEnv.fromRecord(env).ci);
	}

	/**
	 * Whether warnings stop this build: `validation.strict` when it is set, otherwise whether this is a CI run.
	 */
	static isStrict(config: ActionConfig, options: { readonly ci: boolean }): boolean {
		return config.validation.strict ?? options.ci;
	}

	/**
	 * Validates the action at `cwd` before a build.
	 *
	 * @remarks
	 * Every finding comes back in the result, whatever its severity: the effect fails only when a file cannot be
	 * read. A missing `main`, a `pre`, `post` or worker the config names with no file, a bad worker name, an unreadable `maxBundleSize` and a broken
	 * `action.yml` are errors. A missing `action.yml` and missing recommended fields are warnings, and `valid` turns
	 * false on them in strict mode, unless `validation.allow` names the warning's code. The `action.yml` read is the one `[action] manifest` names, by
	 * {@link ActionManifestPath.resolve} against `options.root`; a manifest it refuses is the error `ACTION_YML_PATH_REFUSED`.
	 *
	 * @param cwd - The action's directory.
	 * @param options - `ci` says whether this run is under CI. Answer it once at `main`, with {@link ActionValidation.isCI}.
	 */
	static readonly validate: (
		config: ActionConfig,
		cwd: string,
		options: ActionValidationRunOptions,
	) => Effect.Effect<ValidationResult, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"effected.bundler.ActionValidation.validate",
	)(function* (config: ActionConfig, cwd: string, options: ActionValidationRunOptions) {
		const entryErrors = yield* checkEntries(config, cwd);
		const { maxBundleSize } = config.validation;
		const sizeErrors =
			maxBundleSize !== undefined && parseSize(maxBundleSize) === undefined
				? [
						issue(
							"MAX_BUNDLE_SIZE_INVALID",
							`Cannot read maxBundleSize: ${maxBundleSize}`,
							undefined,
							'Write a size such as "5mb" or "500kb"',
						),
					]
				: [];
		const actionYml = yield* checkActionYml(config, cwd, options.root ?? cwd);
		const errors = [...entryErrors, ...sizeErrors, ...actionYml.errors];
		// An external that `build.ignore` also names is stubbed into the bundle, so nothing imports it at runtime.
		const ignored = new Set(config.build.ignore);
		const externals = config.build.externals.filter((name) => !ignored.has(name));
		const externalsWarnings =
			options.base === "workspace" && externals.length > 0
				? [
						issue(
							"EXTERNALS_NOT_COMMITTED",
							`build.externals (${externals.join(", ")}) are imported at runtime, but a committed action under the workspace has no node_modules`,
							undefined,
							"Bundle them, or move to the package base where node_modules sits beside the action",
						),
					]
				: [];
		return ActionValidation.resultOf(
			errors,
			[...actionYml.warnings, ...externalsWarnings],
			ActionValidation.isStrict(config, options),
			config.validation.allow,
		);
	});

	/**
	 * The bundles past `validation.maxBundleSize`, one warning each. Nothing when no limit is set or it cannot be read.
	 */
	static checkBundleSizes(
		config: ActionConfig,
		bundles: ReadonlyArray<{ readonly entry: string; readonly size: number; readonly outputPath: string }>,
	): ReadonlyArray<ValidationIssue> {
		const { maxBundleSize } = config.validation;
		const limit = maxBundleSize === undefined ? undefined : parseSize(maxBundleSize);
		if (maxBundleSize === undefined || limit === undefined) return [];
		return bundles
			.filter((bundle) => bundle.size > limit)
			.map((bundle) =>
				issue(
					"MAX_BUNDLE_SIZE_EXCEEDED",
					`Bundle '${bundle.entry}' is ${formatBytes(bundle.size)}, past the ${maxBundleSize} limit`,
					bundle.outputPath,
					"Raise validation.maxBundleSize, or move a dependency to build.externals or build.ignore",
				),
			);
	}

	/**
	 * The bundles holding a raw C0 control byte other than tab, newline and CR, or a DEL, one warning each.
	 *
	 * @remarks
	 * A bundler can write a control character the source spelled as an escape (`\0` in a template) as the raw byte. A
	 * NUL makes git treat the committed bundle as binary, so its diff disappears from review, and a text lint refuses
	 * any of them. The bundle still runs, which is why this is a warning and not an error: like an oversized bundle,
	 * it stops the build only in strict mode, which CI turns on. Each warning names the bundle, the offsets of the
	 * first ten such bytes with their line and column, and quotes the text around the first three.
	 */
	static checkBundleBytes(
		bundles: ReadonlyArray<{ readonly entry: string; readonly outputPath: string; readonly bytes: Uint8Array }>,
	): ReadonlyArray<ValidationIssue> {
		return bundles.flatMap((bundle) => {
			// One pass: every offset counted, the first MAX_OFFSETS described with their 1-based line and byte column.
			const listed: Array<string> = [];
			let found = 0;
			let line = 1;
			let lineStart = 0;
			for (let at = 0; at < bundle.bytes.length; at++) {
				const byte = bundle.bytes[at] ?? 0x20;
				if (byte === 0x0a) {
					line++;
					lineStart = at + 1;
				} else if (isControlByte(byte)) {
					if (found < MAX_OFFSETS) {
						const where = `${controlName(byte)} at byte ${at} (line ${line}, column ${at - lineStart + 1})`;
						listed.push(found < MAX_EXCERPTS ? `${where} in "${excerpt(bundle.bytes, at)}"` : where);
					}
					found++;
				}
			}
			if (found === 0) return [];
			const more = found > MAX_OFFSETS ? `; and ${found - MAX_OFFSETS} more` : "";
			const count = `${found} raw control byte${found === 1 ? "" : "s"}`;
			return [
				issue(
					"BUNDLE_CONTROL_BYTES",
					`Bundle '${bundle.entry}' holds ${count}, which git and text tools may refuse: ${listed.join("; ")}${more}`,
					bundle.outputPath,
					"Find the escape in the source that reaches the bundle (often `\\0` or `\\x1b` in a template literal) and build the character at run time with String.fromCodePoint, or use a sentinel that is no control character",
				),
			];
		});
	}

	/**
	 * A result from its findings: valid with no errors, and in strict mode no warning that is not allowed either.
	 *
	 * @remarks
	 * A warning whose code is a key of `allow` comes back with that reason as its `allowed`, in strict mode and out of
	 * it, and one that already carries a reason keeps it. Errors are never allowed.
	 *
	 * @param allow - `validation.allow`: a warning's code to the reason it is allowed. Absent, nothing is.
	 */
	static resultOf(
		errors: ReadonlyArray<ValidationIssue>,
		warnings: ReadonlyArray<ValidationIssue>,
		strict: boolean,
		allow: Readonly<Record<string, string | undefined>> = {},
	): ValidationResult {
		const marked = warnings.map((warning) => {
			// An own key only: a code is a string, and `allow` may be any record a caller built.
			const reason = Object.hasOwn(allow, warning.code) ? allow[warning.code] : undefined;
			return warning.allowed !== undefined || reason === undefined
				? warning
				: ValidationIssue.make({ ...warning, allowed: reason });
		});
		return ValidationResult.make({
			valid: errors.length === 0 && (!strict || marked.every((warning) => warning.allowed !== undefined)),
			errors,
			warnings: marked,
		});
	}
}
