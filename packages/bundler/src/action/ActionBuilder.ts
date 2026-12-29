import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import { ActionConfig } from "../config/ActionConfig.js";
import { safely } from "../report/progress.js";
import { ActionBundle, BuildResult } from "./ActionBundle.js";
import { ActionCheck, DriftEntry } from "./ActionCheck.js";
import type {
	ActionYmlPathError,
	BundleFailed,
	CleanError,
	ManifestPathError,
	PersistLocalError,
	PersistPathError,
	WriteError,
} from "./ActionErrors.js";
import { CheckUnavailable, NoOutput } from "./ActionErrors.js";
import { ActionManifestPath, persistedManifest } from "./ActionManifestPath.js";
import { ActionValidation, ValidationResult } from "./ActionValidation.js";
import { PersistLocal } from "./PersistLocal.js";
import { PersistTarget } from "./PersistTarget.js";
import type { ActionProgress } from "./progress.js";
import { realOrResolved } from "./tree.js";

/**
 * Validation stopped an action build, before bundling or on a bundle's size afterwards.
 *
 * @public
 */
export class ValidationFailed extends Schema.TaggedError<ValidationFailed>()("ValidationFailed", {
	/** How many errors it found. */
	errorCount: Schema.Number,
	/** How many warnings it found, the allowed ones included. */
	warningCount: Schema.Number,
	/** A summary. */
	message: Schema.String,
	/** Everything it found. */
	validation: ValidationResult,
	/** How bundling went, when validation stopped the build after it. */
	build: Schema.optionalKey(BuildResult),
}) {}

/**
 * An entry of an action failed to bundle or does not load.
 *
 * @public
 */
export class BuildFailed extends Schema.TaggedError<BuildFailed>()("BuildFailed", {
	/** A summary. */
	message: Schema.String,
	/** How many entries failed. */
	failedEntries: Schema.Number,
	/** Every entry's result. */
	build: BuildResult,
	/** What validation found before bundling. */
	validation: ValidationResult,
}) {}

/**
 * Check mode found the committed build differs from a fresh one.
 *
 * @public
 */
export class CheckFailed extends Schema.TaggedError<CheckFailed>()("CheckFailed", {
	/** A summary. */
	message: Schema.String,
	/** Every file that differs. */
	drift: Schema.Array(DriftEntry),
	/** How bundling went. */
	build: BuildResult,
	/** What validation found. */
	validation: ValidationResult,
}) {}

/**
 * What {@link ActionBuilder.build} can fail with.
 *
 * @public
 */
export type ActionBuilderError =
	| ValidationFailed
	| BuildFailed
	| CheckFailed
	| CheckUnavailable
	| NoOutput
	| BundleFailed
	| CleanError
	| WriteError
	| PersistLocalError
	| PersistPathError
	| ManifestPathError
	| ActionYmlPathError
	| PlatformError.PlatformError;

/**
 * What {@link ActionBuilder.build} takes.
 *
 * @public
 */
export interface ActionBuilderOptions {
	/** The action's directory. */
	readonly cwd: string;
	/** The workspace root, which a `"workspace"` persist path is relative to. */
	readonly root: string;
	/** The decoded `[action]` table. */
	readonly config: ActionConfig;
	/** Whether to validate before bundling, and check the bundles' sizes and raw control bytes after it. */
	readonly validate: boolean;
	/** Whether to copy the build locally. `persistLocal.enabled = false` turns that off too. */
	readonly persist: boolean;
	/** Told what will run, and of each step and entry as it starts and ends. A failure or a defect in it is dropped. */
	readonly onProgress?: ((event: ActionProgress) => Effect.Effect<void>) | undefined;
	/** Whether this run is under CI, which is what an unset `validation.strict` follows. */
	readonly ci: boolean;
	/** Whether to compare a fresh build against the committed one and write nothing. Needs persisting to be available. */
	readonly check: boolean;
}

/**
 * What a whole action build did.
 *
 * @public
 */
export class ActionBuildResult extends Schema.Class<ActionBuildResult>("ActionBuildResult")({
	/** What validation found, including any bundle over its size limit. Empty and valid when validation was skipped. */
	validation: ValidationResult,
	/** How bundling went. */
	build: BuildResult,
	/** Whether the build was copied to the local action directory. */
	persisted: Schema.Boolean,
	/** Where it was copied, relative to the package directory. Present only when `persisted`. */
	persistedTo: Schema.optionalKey(Schema.String),
	/** What differs from the committed build. Present only under check, and empty when nothing does. */
	drift: Schema.optionalKey(Schema.Array(DriftEntry)),
	/**
	 * Whether validation (and with it the bundle size and control-byte checks) ran. `false` when the build was asked
	 * not to validate, which `validation` alone cannot say: a skipped validation is empty and valid. Absent on a result
	 * written before it was reported.
	 */
	validated: Schema.optionalKey(Schema.Boolean),
	/** Whether a warning failed the build like an error: `validation.strict`, else whether the run was under CI. */
	strict: Schema.optionalKey(Schema.Boolean),
	/** The resolved `[action]` configuration the build ran with, for a verbose report. */
	config: Schema.optionalKey(ActionConfig),
	/**
	 * Every file the bundle step wrote, as `dist/<path>` in sorted order: the bundles, their source maps and the
	 * `package.json` that marks them ESM. Under check they were written to a staging directory that is gone.
	 */
	files: Schema.optionalKey(Schema.Array(Schema.String)),
}) {}

const failValidation = (validation: ValidationResult, build?: BuildResult): ValidationFailed =>
	new ValidationFailed({
		errorCount: validation.errors.length,
		warningCount: validation.warnings.length,
		message: validation.errors.length > 0 ? "Validation failed" : "Warnings treated as errors in strict mode",
		validation,
		...(build !== undefined ? { build } : {}),
	});

/**
 * Builds a GitHub Action.
 *
 * @public
 */
export class ActionBuilder {
	private constructor() {}

	/**
	 * Validates the action, bundles it, checks the bundles' sizes and copies the build locally.
	 *
	 * @remarks
	 * It writes nothing to stdout; rendering belongs to the caller. A step that fails stops the ones after it, so an
	 * invalid action leaves `dist` as it was, and a failed build or size check persists nothing. In strict mode, set
	 * by `validation.strict` or else by running under CI, a warning fails like an error, unless `validation.allow` names
	 * its code: an allowed warning is reported with its reason and stops nothing. A bundle past
	 * `validation.maxBundleSize`, or holding a raw C0 control byte other than tab, newline and CR, or a DEL, is a warning
	 * ({@link ActionValidation.checkBundleBytes}). With `validate` false, neither validation nor those two bundle checks
	 * run. `build.importCheck` and a worker's own `importCheck` alone decide whether each bundle is imported to prove it
	 * loads, per {@link ActionBundle.build}.
	 *
	 * The `action.yml` it validates, checks and persists is the one `[action] manifest` names
	 * ({@link ActionManifestPath.resolve}), which fails {@link ManifestPathError} before anything runs when it leaves the
	 * workspace root. A set manifest's `runs` paths are checked after bundling, from the manifest's own directory, and
	 * one naming no built file fails {@link ActionYmlPathError}.
	 *
	 * Validation and persisting go through the provided `FileSystem`, while bundling always works on the real disk,
	 * because rolldown does. A memory filesystem therefore suits {@link ActionValidation} and {@link PersistLocal} tests,
	 * not this method.
	 */
	static readonly build: (
		options: ActionBuilderOptions,
	) => Effect.Effect<ActionBuildResult, ActionBuilderError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"effected.bundler.ActionBuilder.build",
	)(function* (options: ActionBuilderOptions) {
		const { config, cwd } = options;
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const target = yield* PersistTarget.resolve(config, { cwd, root: options.root });
		const manifest = yield* ActionManifestPath.resolve(config, { cwd, root: options.root });
		const strict = ActionValidation.isStrict(config, options);
		const check = options.check;
		if (check && (!options.persist || !target.enabled)) {
			return yield* new CheckUnavailable({ reason: "persist-disabled" });
		}
		if (!target.keepDist && !options.persist && !check) return yield* new NoOutput({ reason: "persist-off" });

		const emit = safely(options.onProgress);
		const persists = !check && options.persist && config.persistLocal.enabled;
		yield* emit({
			_tag: "Planned",
			steps: [
				...(options.validate ? (["validate"] as const) : []),
				...(check ? (["check"] as const) : persists ? (["persist"] as const) : []),
			],
		});
		if (options.validate) yield* emit({ _tag: "StepStarted", step: "validate" });
		const before = options.validate
			? yield* ActionValidation.validate(config, cwd, { ci: options.ci, base: target.base, root: options.root })
			: ActionValidation.resultOf([], [], false);
		if (options.validate) yield* emit({ _tag: "StepDone", step: "validate", ok: before.valid });
		if (!before.valid) return yield* failValidation(before);

		const stage = !target.keepDist || check;
		const outDir = stage ? target.stagingDir : path.join(yield* realOrResolved(cwd), "dist");
		const bundleAndPersist = Effect.gen(function* () {
			const build = yield* ActionBundle.build(config, { cwd, clean: true, outDir, onProgress: options.onProgress });
			// The bundle step writes one flat directory: each bundle, its map, and the ESM package.json.
			const files = (yield* fs.readDirectory(outDir).pipe(Effect.orElseSucceed(() => [])))
				.sort()
				.map((file) => `dist/${file}`);
			const reported = { validated: options.validate, strict, config, files };
			if (!build.success) {
				return yield* new BuildFailed({
					message: build.error ?? "One or more entries failed to build",
					failedEntries: build.entries.filter((entry) => !entry.success).length,
					build,
					validation: before,
				});
			}

			const built = build.entries.flatMap((entry) => (entry.stats !== undefined ? [entry.stats] : []));
			const oversized = options.validate ? ActionValidation.checkBundleSizes(config, built) : [];
			// Each bundle as written, read back for the raw control bytes no escape could replace (a NUL makes git call it binary).
			const controlBytes = options.validate
				? ActionValidation.checkBundleBytes(
						yield* Effect.forEach(built, (stats) =>
							Effect.map(fs.readFile(path.join(outDir, `${stats.entry}.js`)), (bytes) => ({
								entry: stats.entry,
								outputPath: stats.outputPath,
								bytes,
							})),
						),
					)
				: [];
			const validation = ActionValidation.resultOf(
				before.errors,
				[...before.warnings, ...oversized, ...controlBytes],
				strict && options.validate,
				config.validation.allow,
			);
			if (!validation.valid) return yield* failValidation(validation, build);
			// A manifest outside the package is checked where it is, against the bundles as they were written. One in the
			// package keeps its check on the persisted copy alone, as it always had.
			if (config.manifest !== undefined) yield* ActionManifestPath.checkRuns(manifest, { cwd, distDir: outDir });

			if (check) {
				yield* emit({ _tag: "StepStarted", step: "check" });
				const present = yield* fs.exists(manifest);
				const stagedActionYml = present ? Option.some(manifest) : Option.none<string>();
				const drift = [
					...(yield* ActionCheck.compare({
						stagedActionYml,
						...(present ? { stagedActionYmlBytes: yield* persistedManifest(manifest, cwd) } : {}),
						stagedDist: outDir,
						targetDir: target.outputPath,
						target: "persisted",
						includeActionYml: true,
					})),
					...(target.keepDist
						? yield* ActionCheck.compare({
								stagedActionYml: Option.none(),
								stagedDist: outDir,
								targetDir: path.join(yield* realOrResolved(cwd), "dist"),
								target: "dist",
								includeActionYml: false,
							})
						: []),
				];
				yield* emit({ _tag: "StepDone", step: "check", ok: drift.length === 0 });
				if (drift.length > 0) {
					return yield* new CheckFailed({
						message: `${drift.length} file${drift.length === 1 ? "" : "s"} differ from the committed build`,
						drift,
						build,
						validation,
					});
				}
				return ActionBuildResult.make({ validation, build, persisted: false, drift, ...reported });
			}

			const persisted = options.persist && config.persistLocal.enabled;
			if (persisted) {
				yield* emit({ _tag: "StepStarted", step: "persist" });
				yield* PersistLocal.persist(target, { cwd, distDir: outDir, manifest }).pipe(
					Effect.tapError(() => emit({ _tag: "StepDone", step: "persist", ok: false })),
				);
				const persistedTo = path.relative(yield* realOrResolved(cwd), target.outputPath);
				yield* emit({ _tag: "StepDone", step: "persist", ok: true, detail: persistedTo });
				return ActionBuildResult.make({ validation, build, persisted, persistedTo, ...reported });
			}

			return ActionBuildResult.make({ validation, build, persisted, ...reported });
		});
		// A failed removal must not mask what the build raised.
		return yield* !stage
			? bundleAndPersist
			: bundleAndPersist.pipe(
					Effect.ensuring(fs.remove(target.stagingDir, { recursive: true, force: true }).pipe(Effect.ignore)),
				);
	}, SpanSeal.seal);
}
