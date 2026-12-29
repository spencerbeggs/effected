import { stripVTControlCharacters } from "node:util";
// Compression is CPU work with no platform service behind it, as in the report's metrics plugin.
import { gzipSync } from "node:zlib";
import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { rolldown } from "rolldown";
import type { ActionConfig } from "../config/ActionConfig.js";
import { escapeControlsPlugin } from "../passes/escape-controls-plugin.js";
import { safely } from "../report/progress.js";
import { BundleFailed, CleanError, WriteError } from "./ActionErrors.js";
import { DEFAULT_LIFECYCLE_ENTRIES, invalidWorkerName, workerImportCheck, workerSource } from "./entries.js";
import { ignoreStubPlugin } from "./ignore-stub-plugin.js";
import { checkImport } from "./import-check.js";
import type { ActionProgress } from "./progress.js";

/**
 * What one bundle came to.
 *
 * @public
 */
export class BundleStats extends Schema.Class<BundleStats>("BundleStats")({
	/** The entry: `main`, `pre`, `post` or a worker's name. */
	entry: Schema.String,
	/** The bundle's size in bytes. */
	size: Schema.Number,
	/** How long the entry took to bundle and check, in milliseconds. */
	duration: Schema.Number,
	/** The output path, relative to the action. */
	outputPath: Schema.String,
	/** The bundle's gzip size in bytes. */
	gzip: Schema.optionalKey(Schema.Number),
}) {}

/**
 * What an entry's load check found: `passed`, `failed`, `skipped` when `build.importCheck` or the worker's own
 * `importCheck` turned it off, or `incomplete` when it stopped at a package in `build.externals` that is not installed
 * and so learned nothing about the bundle past that import.
 *
 * @public
 */
export const ImportCheckOutcome = Schema.Literals(["passed", "failed", "skipped", "incomplete"]);

/**
 * The type of {@link (ImportCheckOutcome:variable)}.
 *
 * @public
 */
export type ImportCheckOutcome = typeof ImportCheckOutcome.Type;

/**
 * How one entry's bundling went.
 *
 * @public
 */
export class BundleResult extends Schema.Class<BundleResult>("BundleResult")({
	/** Whether the entry bundled and its bundle loaded. */
	success: Schema.Boolean,
	/** The entry's name. Absent on a result written before entries were named. */
	entry: Schema.optionalKey(Schema.String),
	/** The bundle's statistics, on success. */
	stats: Schema.optionalKey(BundleStats),
	/** What went wrong, on failure. */
	error: Schema.optionalKey(Schema.String),
	/** The warnings rolldown logged for this entry, when it logged any. */
	warnings: Schema.optionalKey(Schema.Array(Schema.String)),
	/**
	 * What the entry's load check found. Absent when the entry failed to bundle, so the check never ran, and on a result
	 * written before the check was reported.
	 */
	importCheck: Schema.optionalKey(ImportCheckOutcome),
}) {}

/**
 * How a whole action bundle went.
 *
 * @public
 */
export class BuildResult extends Schema.Class<BuildResult>("BuildResult")({
	/** Whether every entry succeeded. */
	success: Schema.Boolean,
	/** Each entry's result: `main`, `pre`, `post`, then the workers. */
	entries: Schema.Array(BundleResult),
	/** How long the build took, in milliseconds. */
	duration: Schema.Number,
	/** A summary of what went wrong, on failure. */
	error: Schema.optionalKey(Schema.String),
}) {}

interface EntryToBuild {
	readonly name: string;
	readonly source: string;
	/** Whether the entry's own setting leaves its load check on; `build.importCheck` can still turn it off. */
	readonly importCheck: boolean;
}

/**
 * The entries to build. A `pre` or `post` the config names must exist, and the conventional `src/pre.ts` and
 * `src/post.ts` are built when they do.
 */
const entriesToBuild = Effect.fnUntraced(function* (
	config: ActionConfig,
	cwd: string,
): Effect.fn.Return<ReadonlyArray<EntryToBuild>, BundleFailed, FileSystem.FileSystem | Path.Path> {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	// An entry that cannot be checked reads as absent, as `existsSync` answered.
	const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false));
	const { main, pre, post, workers } = config.entries;
	const mainSource = path.resolve(cwd, main);
	if (!(yield* exists(mainSource))) {
		return yield* new BundleFailed({ entry: main, cause: new Error("Main entry point not found") });
	}
	const entries: Array<EntryToBuild> = [{ name: "main", source: mainSource, importCheck: true }];
	for (const [name, explicit, fallback] of [
		["pre", pre, DEFAULT_LIFECYCLE_ENTRIES.pre],
		["post", post, DEFAULT_LIFECYCLE_ENTRIES.post],
	] as const) {
		const source = path.resolve(cwd, explicit ?? fallback);
		if (yield* exists(source)) entries.push({ name, source, importCheck: true });
		else if (explicit !== undefined) {
			return yield* new BundleFailed({ entry: name, cause: new Error(`Entry point not found: ${explicit}`) });
		}
	}
	for (const [name, worker] of Object.entries(workers)) {
		const source = workerSource(worker);
		const reason = invalidWorkerName(name);
		if (reason !== undefined) return yield* new BundleFailed({ entry: name, cause: new Error(reason) });
		const resolved = path.resolve(cwd, source);
		if (!(yield* exists(resolved))) {
			return yield* new BundleFailed({ entry: name, cause: new Error(`Worker entry point not found: ${source}`) });
		}
		entries.push({ name, source: resolved, importCheck: workerImportCheck(worker) });
	}
	return entries;
});

/** A bundled entry before its size is read, or the result of an entry that failed. */
type Bundled =
	| {
			readonly _tag: "Bundled";
			readonly file: string;
			readonly started: number;
			readonly warnings: Array<string>;
			readonly importCheck: ImportCheckOutcome;
	  }
	| { readonly _tag: "Failed"; readonly result: BundleResult };

/**
 * Bundles one entry and, unless the config turns it off, proves the bundle loads. A failure comes back as a result.
 * `out` is the output directory (`outDir`, by default `cwd`'s `dist`), joined by the caller: rolldown and the load
 * check work on the host disk.
 */
const bundleEntry = async (
	entry: EntryToBuild,
	config: ActionConfig,
	cwd: string,
	out: { readonly dir: string; readonly file: string },
	signal: AbortSignal,
): Promise<Bundled> => {
	const started = Date.now();
	const { minify, sourceMap, externals, ignore, importCheck } = config.build;
	const warnings: Array<string> = [];
	const logged = () => (warnings.length > 0 ? { warnings } : {});
	try {
		const build = await rolldown({
			input: { [entry.name]: entry.source },
			cwd,
			platform: "node",
			treeshake: true,
			// A module in both lists is stubbed: the ignore plugin only sees what is not external.
			external: [/^node:/, ...externals.filter((name) => !ignore.includes(name))],
			// Rolldown's node default leads with `main`, which takes a UMD build whose factory receives `require` as a
			// value. Its relative requires then stay runtime calls, so the bundle cannot load, and the build reports nothing.
			resolve: { mainFields: ["module", "main"] },
			transform: {
				define: {
					// A bundled CommonJS module may read these. Rolldown leaves them bare, and they throw when reached.
					__dirname: "import.meta.dirname",
					__filename: "import.meta.filename",
					"process.env.NODE_ENV": '"production"',
				},
			},
			plugins: [ignoreStubPlugin(ignore), escapeControlsPlugin()],
			onLog(level, log) {
				if (level === "warn") warnings.push(stripVTControlCharacters(log.message));
			},
		});
		try {
			await build.write({
				dir: out.dir,
				format: "esm",
				entryFileNames: "[name].js",
				minify,
				sourcemap: sourceMap,
				// One file per entry: a dynamic import of a static path folds into its parent.
				codeSplitting: false,
				comments: { legal: true, annotation: false, jsdoc: false },
			});
		} finally {
			await build.close();
		}

		const { file } = out;
		let checked: ImportCheckOutcome = "skipped";
		if (importCheck && entry.importCheck) {
			const verdict = await checkImport(file, { externals, signal });
			if (verdict.kind === "failed") {
				return {
					_tag: "Failed",
					result: BundleResult.make({
						success: false,
						entry: entry.name,
						error: `${entry.name} does not load: ${verdict.message}`,
						...logged(),
						importCheck: "failed",
					}),
				};
			}
			if (verdict.kind === "external-missing") {
				warnings.push(
					`${verdict.packageName} is in build.externals and is not installed, so the load check stopped there`,
				);
			}
			checked = verdict.kind === "external-missing" ? "incomplete" : "passed";
		}
		return { _tag: "Bundled", file, started, warnings, importCheck: checked };
	} catch (cause) {
		return { _tag: "Failed", result: failedToBundle(entry, cause, warnings) };
	}
};

const failedToBundle = (entry: EntryToBuild, cause: unknown, warnings: Array<string>): BundleResult =>
	BundleResult.make({
		success: false,
		entry: entry.name,
		error: `${entry.name} failed to bundle: ${CauseMessage.fromUnknown(cause) ?? String(cause)}`,
		...(warnings.length > 0 ? { warnings } : {}),
	});

/**
 * What {@link ActionBundle.build} takes beside the config.
 *
 * @public
 */
export interface ActionBundleOptions {
	/** The action's directory. */
	readonly cwd: string;
	/** Whether to remove the output directory first. */
	readonly clean: boolean;
	/** The absolute directory to bundle into; omitted, `dist` in `cwd`. */
	readonly outDir?: string;
	/** Told the entries, and of each as it starts and ends. A failure or a defect in it is dropped. */
	readonly onProgress?: ((event: ActionProgress) => Effect.Effect<void>) | undefined;
}

/**
 * Bundles a GitHub Action with rolldown.
 *
 * @public
 */
export class ActionBundle {
	private constructor() {}

	/**
	 * Bundles every entry of the action at `options.cwd` into `<entry>.js` in the output directory (`options.outDir`,
	 * by default `dist` in `cwd`), and writes a `package.json` there so Node reads them as ESM.
	 *
	 * @remarks
	 * Each bundle is self-contained apart from `node:` builtins and `build.externals`, and the output does not depend
	 * on when or where it is built. A control character other than tab, newline and CR in a string, an untagged template
	 * or a regular expression is written as a `\xNN` escape, never as the raw byte, so git and text tools read the
	 * bundle as text. A regular expression that held the raw byte matches the same text, and its `source` spells the
	 * escape.
	 *
	 * Each bundle is then imported in a fresh Node, because a bundle can build cleanly and not load. Set
	 * `build.importCheck = false` to skip that for every bundle, or `importCheck = false` in a worker's own table to
	 * skip it for that worker alone. The child has no `GITHUB_*` variable, token or `PATH`, and runs in a
	 * temporary directory, for at most a minute. An action's `GITHUB_ACTIONS` guard stays closed, but an action with no
	 * guard runs for real there. A failure asking for an input passes. A package listed in `build.externals` that is not
	 * installed passes with a warning on the entry, and the check learns nothing about the bundle past that import.
	 *
	 * An entry that fails to bundle or load is reported in the result with the others still built, and leaves no bundle
	 * in the output directory. A missing `main`, a `pre`, `post` or worker the config names with no file, and a bad
	 * worker name fail {@link BundleFailed} before the output directory is touched. Interrupting the build kills a
	 * running load check.
	 *
	 * Cleaning the output directory, writing its `package.json` and reading each bundle's size go through the provided `FileSystem`
	 * and `Path`, while rolldown and the load check work on the host disk, so provide the host's.
	 *
	 * @param options - `cwd` is the action's directory; `clean` removes the output directory first; `outDir` is the
	 * absolute directory to bundle into and defaults to `dist` in `cwd`, while the reported output path stays
	 * `dist/<entry>.js`.
	 */
	static readonly build: (
		config: ActionConfig,
		options: ActionBundleOptions,
	) => Effect.Effect<BuildResult, BundleFailed | CleanError | WriteError, FileSystem.FileSystem | Path.Path> =
		Effect.fn("effected.bundler.ActionBundle.build")(function* (config: ActionConfig, options: ActionBundleOptions) {
			const emit = safely(options.onProgress);
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const started = Date.now();
			// Rolldown names modules relative to its cwd in unminified output, and a module's id is always a real path, so a
			// cwd reached through a symlink would write the machine's directory layout into the bundle.
			const requested = path.resolve(options.cwd);
			const cwd = yield* fs.realPath(requested).pipe(Effect.orElseSucceed(() => requested));
			const dist = options.outDir ?? path.join(cwd, "dist");
			const entries = yield* entriesToBuild(config, cwd);
			yield* emit({
				_tag: "Entries",
				entries: entries.map((entry) => entry.name),
				importChecked: entries
					.filter((entry) => config.build.importCheck && entry.importCheck)
					.map((entry) => entry.name),
			});

			if (options.clean) {
				yield* fs
					.remove(dist, { recursive: true, force: true })
					.pipe(Effect.mapError((cause) => new CleanError({ directory: dist, cause })));
			}
			const manifest = path.join(dist, "package.json");
			yield* fs.makeDirectory(dist, { recursive: true }).pipe(
				Effect.andThen(fs.writeFileString(manifest, '{ "type": "module" }')),
				Effect.mapError((cause) => new WriteError({ path: manifest, cause })),
			);

			const results: Array<BundleResult> = [];
			for (const entry of entries) {
				const out = { dir: dist, file: path.join(dist, `${entry.name}.js`) };
				yield* emit({ _tag: "EntryStarted", entry: entry.name });
				const entryStarted = Date.now();
				const bundled = yield* Effect.promise((signal) => bundleEntry(entry, config, cwd, out, signal));
				const result: BundleResult =
					bundled._tag === "Failed"
						? bundled.result
						: yield* fs.readFile(bundled.file).pipe(
								Effect.map((bytes) =>
									BundleResult.make({
										success: true,
										entry: entry.name,
										stats: BundleStats.make({
											entry: entry.name,
											size: bytes.byteLength,
											duration: Date.now() - bundled.started,
											outputPath: `dist/${entry.name}.js`,
											gzip: gzipSync(bytes).length,
										}),
										...(bundled.warnings.length > 0 ? { warnings: bundled.warnings } : {}),
										importCheck: bundled.importCheck,
									}),
								),
								// A bundle that cannot be stat'd fails the entry, as the stat inside the bundling step did.
								Effect.catch((cause) => Effect.succeed(failedToBundle(entry, cause, bundled.warnings))),
							);
				if (!result.success) {
					yield* fs.remove(path.join(dist, `${entry.name}.js`), { force: true }).pipe(
						Effect.andThen(fs.remove(path.join(dist, `${entry.name}.js.map`), { force: true })),
						Effect.mapError((cause) => new CleanError({ directory: dist, cause })),
					);
				}
				results.push(result);
				yield* emit({
					_tag: "EntryDone",
					entry: entry.name,
					ms: result.stats?.duration ?? Date.now() - entryStarted,
					bytes: result.stats?.size ?? 0,
					gzip: result.stats?.gzip ?? 0,
					ok: result.success,
					...(result.importCheck !== undefined ? { importCheck: result.importCheck } : {}),
				});
			}

			const failed = results.filter((result) => !result.success).length;
			return BuildResult.make({
				success: failed === 0,
				entries: results,
				duration: Date.now() - started,
				...(failed > 0 ? { error: `${failed} of ${results.length} entries failed to build` } : {}),
			});
		}, SpanSeal.seal);
}
