import { CatalogResolver } from "@effected/npm";
import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as SpanVeil from "@effected/telemetry/SpanVeil";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type * as FileSystem from "effect/FileSystem";
import * as Fs from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";
import * as PathService from "effect/Path";
import * as Schema from "effect/Schema";
import type { Plugin } from "rolldown";
import type { BundlerPhase } from "./BundlerError.js";
import { BundlerError } from "./BundlerError.js";
import type { BundleConfig, PackageBuildConfig } from "./config/BuildConfig.js";
import { MetaConfig } from "./config/BuildConfig.js";
import { ConfigValidator } from "./config-validation/ConfigValidator.js";
import { writeResolvedTsconfig } from "./dts/resolved-tsconfig.js";
import { assertNoEntryCollisions, extractAmbientDts } from "./entries/ambient-dts.js";
import { readWildcardExports } from "./entries/expand-wildcards.js";
import { deriveExportPaths } from "./entries/export-paths.js";
import { createEntryName, extractEntries } from "./entries/extract.js";
import { BuildConfigError } from "./errors.js";
import type { RunExeBuildOptions } from "./exe/build.js";
import { normalizeExeOptions } from "./exe/config.js";
import { computeExeFileName } from "./exe/filename.js";
import { CAUSE_DEPTH, read } from "./internal/outputText.js";
import type { ResolvedJsxConfig, TsconfigJsx } from "./jsx/config.js";
import { readTsconfigJsx, resolveJsxConfig } from "./jsx/config.js";
import { builtConditionTargets, mismatchedBuiltTargets, stripBuiltCondition } from "./manifest/built-condition.js";
import { buildEmittedManifest } from "./manifest/emit-manifest.js";
import { unmatchedExportPatterns } from "./manifest/export-patterns.js";
import { emittedPackageName, validateManifestSet } from "./manifest/manifest-set.js";
import type { Json } from "./manifest/transform.js";
import { assertBuildableConditionExports } from "./manifest/transform.js";
import { markedVersion } from "./manifest/version-marker.js";
import type { OgImageGenerator } from "./meta/bundle-config.js";
import { bundleMetaOptionsOf } from "./meta/bundle-config.js";
import type { MetaOptions } from "./meta/config.js";
import type { GenerateMetaOptions, MetaResult } from "./meta/generate.js";
import { createMessageSuppressor } from "./meta/message-suppressor.js";
import type { OgGenerateError } from "./meta/og-image.js";
import { resolveOgGenerator } from "./meta/og-image.js";
import type { RunMetaPassOptions } from "./meta/run-pass.js";
import type { BuildTargetGroupsOptions, CssOptions, EntryOverride } from "./passes/build-target-groups.js";
import { buildTargetGroups as realBuildTargetGroups } from "./passes/build-target-groups.js";
import { normalizeLooseFiles } from "./passes/loose-files.js";
import { removeDeclarationMaps } from "./passes/strip-maps.js";
import type { BuildGroupSpec } from "./passes/target-groups.js";
import type { PassKind } from "./report/collector.js";
import { BuildCollector, META_GROUP } from "./report/collector.js";
import { writeIssuesArtifact } from "./report/issues-artifact.js";
import type { BundlerProgress } from "./report/progress.js";
import { PassTracker } from "./report/progress.js";
import { BuildReport, EmittedFile } from "./report/schema.js";
import { createTimer } from "./report/timer.js";
import { writeTargetsBinding as realWriteTargetsBinding } from "./targets/binding.js";
import type { PublishTargets, TargetResolution } from "./targets/config.js";
import { releaseWarnings, resolveTargets } from "./targets/resolve-targets.js";

/**
 * The `package.json` fields the build reads. Any other field reaches the emitted manifest untouched.
 *
 * @public
 */
export interface BundlerPackageJson {
	readonly name?: string;
	readonly version?: string;
	readonly exports?: unknown;
	readonly bin?: unknown;
	readonly publishConfig?: unknown;
	readonly os?: unknown;
	readonly cpu?: unknown;
	readonly [key: string]: unknown;
}

/**
 * The orchestrator's side effects, each replaceable so a test can run it without tsdown, API Extractor or a
 * compiler. Every member defaults to the real implementation.
 *
 * @public
 */
export interface BundlerSeams {
	/** The JS and declaration passes. */
	readonly buildTargetGroups: (options: BuildTargetGroupsOptions) => Promise<void>;
	/** The meta pass, once per build. */
	readonly runMetaPass: (options: RunMetaPassOptions) => Promise<void>;
	/** The API Extractor run inside the real meta pass. */
	readonly generateMeta: (options: GenerateMetaOptions) => Promise<MetaResult>;
	/** The next-version read, for the manifest marker of a local build and inside the real meta pass. */
	readonly resolveNextVersions: (cwd: string) => Promise<{
		readonly versions: ReadonlyMap<string, string>;
		/** The bumps `privatePackages.version` holds back, as `NextVersions.heldPrivate`. */
		readonly heldPrivate?: ReadonlyMap<string, string>;
	}>;
	/** Imports an optional peer of an Open Graph renderer, the check that it is installed. */
	readonly importOgPeer: (specifier: string) => Promise<unknown>;
	/** The SEA compile. */
	readonly runExeBuild: (options: RunExeBuildOptions) => Promise<void>;
	/** Writes `dist/prod/issues.json` and answers its path. */
	readonly writeIssues: (options: {
		readonly cwd: string;
		readonly target: "prod";
		readonly reports: ReadonlyArray<BuildReport>;
		readonly buildOk: boolean;
		readonly failure?: { readonly name?: string | undefined; readonly message: string };
	}) => string | undefined;
	/** Reads the package's `package.json`. */
	readonly readPackageJson: (cwd: string) => BundlerPackageJson;
	/** Writes the resolved tsconfig and answers its path. */
	readonly writeTsconfig: (cwd: string, jsx: ResolvedJsxConfig | undefined) => string;
	/** Writes `dist/prod/targets.json` and answers its path. */
	readonly writeTargetsBinding: (cwd: string, resolution: TargetResolution) => string;
	/** Reads the jsx-relevant slice of the package's tsconfig. */
	readonly readTsconfigJsx: (cwd: string) => TsconfigJsx;
}

/**
 * What the build's message reads from a thrown value: every message along its cause chain, stopping at the first
 * failure {@link CatalogResolver.standIn} stands in for. That failure (a catalog assembly or resolution error, a
 * command error, or a wrapper over one) holds a child's output on its cause, and its own message names it without the
 * output, so the walk never reads past it. Manifest resolution runs a config dependency's hook replay, a subprocess.
 */
const failureMessage = (err: unknown): string => {
	const messages: Array<unknown> = [];
	let node = err;
	for (let depth = 0; depth < CAUSE_DEPTH && node !== undefined && node !== null; depth++) {
		messages.push(typeof node === "string" ? node : read(node, "message"));
		if (CatalogResolver.standIn(node) !== node) break;
		node = read(node, "cause");
	}
	// The walked messages relinked as a chain of their own, so `CauseMessage.fromUnknown` joins them as it joins any chain.
	const chain = messages.reduceRight<unknown>((cause, message) => ({ message, cause }), undefined);
	return CauseMessage.fromUnknown(chain) ?? String(err);
};

/**
 * What the build span may see in place of a failure or defect. Its `BundlerError`'s message never quotes a child's
 * output ({@link failureMessage}), but its cause still holds it: manifest resolution's failure carries what a config
 * dependency's hook replay printed. So a `BundlerError` is rebuilt over `CatalogResolver.standIn` of its cause, and any
 * other value that reaches the span (a command error elected to a defect while the build's own recovery was skipped
 * under an interruption) goes through `CatalogResolver.standIn` itself. A `BuildConfigError` holds no output.
 */
const withoutOutput = (error: unknown): unknown => {
	if (error instanceof BuildConfigError) return error;
	if (!(error instanceof BundlerError)) return CatalogResolver.standIn(error);
	if (error.cause === undefined) return error;
	const cause = CatalogResolver.standIn(error.cause);
	if (cause === error.cause) return error;
	return BundlerError.make({ phase: error.phase, message: error.message, cause, report: error.report });
};

/**
 * The inputs of one package build.
 *
 * @public
 */
export interface BundlerBuildOptions {
	/** The package root, as an absolute path. The build never reads the process's own directory. */
	readonly cwd: string;
	/** The decoded `[package.build]` table. */
	readonly config: PackageBuildConfig;
	/** The decoded `[package.bundle]` table, the config tier of the emitted `bundle.json`. */
	readonly bundle: BundleConfig | undefined;
	/** Skips the SEA compile. The manifest still points at the binary. */
	readonly noExe: boolean;
	/** Turns on rolldown's plugin-timings check, for a profiling session. Off when omitted. */
	readonly pluginTimings?: boolean;
	/**
	 * Told what will run, and of each pass as it starts and ends. A failure or a defect in it is dropped: it cannot end
	 * the build.
	 */
	readonly onProgress?: (event: BundlerProgress) => Effect.Effect<void>;
	/** Rolldown plugins added to the JS and declaration passes, already loaded. */
	readonly plugins: ReadonlyArray<Plugin>;
	/**
	 * Whether this build runs under CI, and read from nothing else. Resolves an `"auto"` optimistic meta setting. When
	 * false, the emitted manifest of a package a pending changeset bumps states the next version as build metadata.
	 */
	readonly ci: boolean;
	/** Replaces side effects, for tests. */
	readonly seams?: Partial<BundlerSeams>;
}

/**
 * A finished build.
 *
 * @public
 */
export class BundlerBuildResult extends Schema.Class<BundlerBuildResult>("BundlerBuildResult")({
	/** Everything the build recorded. */
	report: BuildReport,
	/** Where `issues.json` was written. */
	issuesPath: Schema.String,
	/** Where `targets.json` was written. */
	targetsPath: Schema.UndefinedOr(Schema.String),
}) {}

// Loaded on first use: the meta pass reaches API Extractor and its own TypeScript, which nothing else here needs.
const defaultRunMetaPass = (
	options: RunMetaPassOptions,
): Effect.Effect<void, unknown, FileSystem.FileSystem | Path.Path> =>
	Effect.flatMap(
		Effect.promise(() => import("./meta/run-pass.js")),
		(module) => module.runMetaPass(options),
	);

// Loaded on first use, for the one kind of package that compiles a binary.
const defaultRunExeBuild: BundlerSeams["runExeBuild"] = (options) =>
	import("./exe/build.js").then((module) => module.runExeBuild(options));

/** Reduce a thrown value to the `{ name?, message }` shape the issues artifact stamps on a failed build. */
function describeFailure(err: unknown): { name?: string; message: string } {
	if (err instanceof Error) {
		return err.name !== "" ? { name: err.name, message: err.message } : { message: err.message };
	}
	if (typeof err === "object" && err !== null) {
		const rec = err as { _tag?: unknown; name?: unknown; message?: unknown };
		const name = typeof rec._tag === "string" ? rec._tag : typeof rec.name === "string" ? rec.name : undefined;
		const message = typeof rec.message === "string" ? rec.message : String(err);
		return name !== undefined ? { name, message } : { message };
	}
	return { message: String(err) };
}

/** Read and parse a JSON file, answering `undefined` on any error. */
const readJsonOrUndefined = (file: string): Effect.Effect<unknown, never, FileSystem.FileSystem> =>
	Effect.flatMap(Fs.FileSystem, (fs) =>
		fs.readFileString(file).pipe(
			Effect.flatMap((text) => Effect.try(() => JSON.parse(text) as unknown)),
			Effect.orElseSucceed(() => undefined),
		),
	);

/** Read and parse package.json at cwd, answering an empty object on any error. */
const readPackageJson = (
	cwd: string,
	path: Path.Path,
): Effect.Effect<BundlerPackageJson, never, FileSystem.FileSystem> =>
	Effect.map(readJsonOrUndefined(path.join(cwd, "package.json")), (pkg) => (pkg ?? {}) as BundlerPackageJson);

/** Write the resolved tsconfig with the resolved JSX settings in `compilerOptions`. */
const writeTsconfig = (
	cwd: string,
	jsx: ResolvedJsxConfig | undefined,
): Effect.Effect<string, unknown, FileSystem.FileSystem | Path.Path> =>
	writeResolvedTsconfig({
		cwd,
		...(jsx?.runtime === "automatic" ? { jsx: "react-jsx", jsxImportSource: jsx.importSource } : {}),
		...(jsx?.runtime === "classic" ? { jsx: "react" } : {}),
	});

/** The publish targets declared in `publishConfig.targets`; only the map form drives multi-target. */
function readPublishTargets(pkg: BundlerPackageJson): PublishTargets | undefined {
	const declared = (pkg.publishConfig as { targets?: unknown } | undefined)?.targets;
	return declared !== undefined && !Array.isArray(declared) && typeof declared === "object"
		? (declared as PublishTargets)
		: undefined;
}

/** Resolve the prod build groups and the target binding from publishConfig.targets (or the single-npm default). */
function deriveProdGroups(
	targets: PublishTargets | undefined,
	baseName: string,
): { groups: ReadonlyArray<BuildGroupSpec>; resolution: TargetResolution } {
	const effective: PublishTargets = targets !== undefined && Object.keys(targets).length > 0 ? targets : { npm: true };
	const resolution = resolveTargets({ targets: effective, baseName });
	return { groups: resolution.groups.map((g) => ({ id: g.id, name: g.name })), resolution };
}

const overridesError = (reason: string): BuildConfigError => new BuildConfigError({ path: "overrides", reason });

/** The partitions, base entries and export-key sets that per-entry overrides produce. */
function partitionOverrides(
	config: PackageBuildConfig,
	entries: Record<string, string>,
	exportsMap: Record<string, string> | undefined,
	packageName: string,
): {
	readonly partitions: ReadonlyArray<EntryOverride>;
	readonly baseEntries: Record<string, string>;
	readonly dualExports: ReadonlySet<string> | undefined;
	readonly subdirExports: ReadonlySet<string>;
} {
	const subdirExports = new Set<string>();
	// An empty table overrides nothing: the manifest keeps the uniform format-includes-cjs behaviour.
	if (config.overrides.length === 0) {
		return { partitions: [], baseEntries: entries, dualExports: undefined, subdirExports };
	}
	const partitions: EntryOverride[] = [];
	const overriddenEntryNames = new Set<string>();
	const dualExports = new Set<string>();
	const exportPathByEntry = deriveExportPaths(entries, exportsMap);
	for (const ov of config.overrides) {
		// An outSubdir partition is an isolated single-export sub-package, so it pins exactly one export.
		if (ov.outSubdir !== undefined && ov.entries.length !== 1) {
			throw overridesError(`outSubdir "${ov.outSubdir}" must pin exactly one export path (got ${ov.entries.length})`);
		}
		const partEntry: Record<string, string> = {};
		for (const exportPath of ov.entries) {
			// A non-canonical value like "changesets/markdownlint" still flattens to a valid entry name and builds
			// the JS, but its dualExports key would miss the manifest's "./"-prefixed key and silently drop the
			// require condition.
			if (exportPath !== "." && !exportPath.startsWith("./")) {
				throw overridesError(
					`entry "${exportPath}" must be a canonical export path — use "." for the root or a "./"-prefixed subpath (e.g. "./changesets/markdownlint")`,
				);
			}
			const flatName = createEntryName(exportPath, false);
			const src = entries[flatName];
			if (src === undefined) {
				throw overridesError(
					`export path "${exportPath}" (entry "${flatName}") is not a build entry of ${packageName}`,
				);
			}
			// An outSubdir partition emits a barrel at `<subdir>/index.*`, so its output entry KEY is "index". The
			// source lookup above still uses the flattened name.
			partEntry[ov.outSubdir !== undefined ? "index" : flatName] = src;
			overriddenEntryNames.add(flatName);
			if (ov.outSubdir !== undefined) subdirExports.add(exportPath);
			if ((ov.format ?? config.format).includes("cjs")) dualExports.add(exportPath);
		}
		partitions.push({
			entry: partEntry,
			...(ov.format !== undefined ? { format: ov.format } : {}),
			...(ov.externals !== undefined ? { externals: ov.externals } : {}),
			...(ov.bundle !== undefined ? { bundle: ov.bundle } : {}),
			...(ov.bundleNodeModules !== undefined ? { bundleNodeModules: ov.bundleNodeModules } : {}),
			...(ov.bundledPackages !== undefined ? { bundledPackages: ov.bundledPackages } : {}),
			...(ov.dtsExternals !== undefined ? { dtsExternals: ov.dtsExternals } : {}),
			...(ov.platform !== undefined ? { platform: ov.platform } : {}),
			...(ov.css !== undefined ? { css: ov.css as CssOptions } : {}),
			...(ov.outSubdir !== undefined ? { outSubdir: ov.outSubdir } : {}),
		});
	}
	const baseEntries: Record<string, string> = {};
	const baseIsDual = config.format.includes("cjs");
	for (const [name, src] of Object.entries(entries)) {
		if (overriddenEntryNames.has(name)) continue;
		baseEntries[name] = src;
		if (baseIsDual) dualExports.add(exportPathByEntry[name] ?? (name === "index" ? "." : `./${name}`));
	}
	return { partitions, baseEntries, dualExports, subdirExports };
}

/** Refuses a `copy` the build could not honour: no JS pass to run it, or a destination outside `pkg/`. */
function validateCopy(config: PackageBuildConfig, hasJsEntries: boolean, path: Path.Path): void {
	const { isAbsolute, relative, resolve, sep } = path;
	if (config.copy.length === 0) return;
	if (!hasJsEntries && config.exe !== undefined) {
		throw new BuildConfigError({
			path: "copy",
			reason: "a package that only compiles a binary runs no JS pass, so nothing would copy these files",
		});
	}
	for (const entry of config.copy) {
		if (typeof entry === "string" || entry.to === undefined) continue;
		const fromPkg = relative("/pkg", resolve("/pkg", entry.to));
		if (isAbsolute(entry.to) || fromPkg === ".." || fromPkg.startsWith(`..${sep}`)) {
			throw new BuildConfigError({
				path: "copy",
				reason: `"to" must stay inside the group's pkg/ directory (got "${entry.to}")`,
			});
		}
	}
}

/** Refuses `declarations = "modules"` beside a setting that inlines another package, which a per-module tree cannot hold. */
function validateDeclarations(config: PackageBuildConfig): void {
	if (config.declarations !== "modules") return;
	const tables = [
		{ prefix: "", table: config },
		...config.overrides.map((table, index) => ({ prefix: `overrides[${index}].`, table })),
	];
	for (const { prefix, table } of tables) {
		const inlining = [
			["bundle", (table.bundle ?? []).length > 0],
			["bundledPackages", (table.bundledPackages ?? []).length > 0],
			["bundleNodeModules", table.bundleNodeModules === true],
		] as const;
		for (const [key, inlines] of inlining) {
			if (!inlines) continue;
			throw new BuildConfigError({
				path: `${prefix}${key}`,
				reason: `declarations = "modules" writes one .d.ts per source module and cannot inline another package. Remove ${key}, or set declarations = "rollup".`,
			});
		}
	}
}

/** The source an exe is compiled from. */
const exeSourceOf = (exe: { readonly entry?: string | undefined } | undefined): string => exe?.entry ?? "./src/bin.ts";

/**
 * Refuses two export keys over one source file. A per-module tree holds one file per source, so one key's declarations
 * would not be there.
 */
function assertOneKeyPerSource(
	entries: Readonly<Record<string, string>>,
	exportPaths: Readonly<Record<string, string>>,
	path: Path.Path,
): void {
	const keyBySource = new Map<string, string>();
	for (const [name, key] of Object.entries(exportPaths)) {
		const source = path.normalize(entries[name] as string);
		const first = keyBySource.get(source);
		if (first !== undefined) {
			throw new BuildConfigError({
				path: `exports."${key}"`,
				reason: `"${first}" and "${key}" both name "${source}", and declarations = "modules" writes one file per source. Drop one key, or give it a module of its own that re-exports the other.`,
			});
		}
		keyBySource.set(source, key);
	}
}

/** Whether `publishConfig` publishes the package, whatever the source manifest's `private` says. */
const isPublicPublish = (publishConfig: unknown): boolean =>
	typeof publishConfig === "object" &&
	publishConfig !== null &&
	(publishConfig as { readonly access?: unknown }).access === "public";

/** The `exports` of a group's emitted manifest, or `undefined` when there is none to read. */
const readEmittedExports = (
	cwd: string,
	groupId: string,
	path: Path.Path,
): Effect.Effect<unknown, never, FileSystem.FileSystem> =>
	Effect.map(readJsonOrUndefined(path.join(cwd, "dist", "prod", groupId, "pkg", "package.json")), (manifest) =>
		typeof manifest === "object" && manifest !== null ? (manifest as Json & { exports?: unknown }).exports : undefined,
	);

/**
 * The next-version read, promise-shaped as its seam and the meta pass take it: the real one runs on the build's own
 * services.
 */
const nextVersionsRead = (
	seam: BundlerSeams["resolveNextVersions"] | undefined,
	run: <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>) => Promise<A>,
): BundlerSeams["resolveNextVersions"] =>
	seam ?? ((cwd) => import("./changesets/next-versions.js").then((module) => run(module.resolveNextVersions(cwd))));

/**
 * The optimistic next-version read for a package `set.name` renames: changesets key the release by the workspace
 * package's own name, so the emitted name takes that entry's version.
 */
function aliasNextVersions(
	read: BundlerSeams["resolveNextVersions"],
	sourceName: string,
	emittedName: string,
): BundlerSeams["resolveNextVersions"] {
	return async (cwd) => {
		const { versions } = await read(cwd);
		const own = versions.get(sourceName);
		if (own === undefined) return { versions };
		const aliased = new Map(versions);
		aliased.set(emittedName, own);
		return { versions: aliased };
	};
}

/** A decoded empty `[package.build.meta]` table, which a config that never wrote one also decodes to. */
const defaultMetaFingerprint = JSON.stringify(Schema.decodeUnknownSync(MetaConfig)({}));

/**
 * The generator the bundle table names, if any. A failure is named in `issues.json` the way the meta pass names a
 * renderer failure, since it never reaches that pass.
 */
function resolveConfiguredGenerator(
	options: BundlerBuildOptions,
	packageName: string,
	groups: ReadonlyArray<BuildGroupSpec>,
	collector: BuildCollector,
	seams: Partial<BundlerSeams>,
): Effect.Effect<OgImageGenerator | undefined, OgGenerateError> {
	const name = options.bundle?.openGraph?.generate;
	if (name === undefined) return Effect.succeed(undefined);
	return resolveOgGenerator(name, {
		packageName,
		...(seams.importOgPeer !== undefined ? { importModule: seams.importOgPeer } : {}),
	}).pipe(
		Effect.tapError((err) =>
			Effect.sync(() => {
				for (const g of groups) {
					collector.recordError(g.id, {
						source: "meta",
						level: "error",
						code: "og-generate-failed",
						text: err.message,
					});
				}
			}),
		),
	);
}

/** The mutable facts the failure path reads: how far the build got, and whose build it is. */
interface BuildProgress {
	phase: BundlerPhase;
	packageName: string;
}

/**
 * The orchestration. Its own reads and writes, and those of the JS, declaration and meta passes, go through
 * `FileSystem` and `Path`. tsdown, API Extractor and the SEA compiler stay promise-returning or synchronous and work
 * on the host disk; a rejection from one reaches {@link Bundler.build} as the thrown value itself, and so does a
 * promise-typed seam's. The issues artifact is written on the way out of either terminal path.
 */
const runBuild = Effect.fnUntraced(function* (
	options: BundlerBuildOptions,
	collector: BuildCollector,
	progress: BuildProgress,
	tracker: PassTracker,
): Effect.fn.Return<
	{ readonly issuesPath: string; readonly targetsPath: string | undefined },
	unknown,
	FileSystem.FileSystem | Path.Path
> {
	const { cwd, config, noExe, seams = {} } = options;
	const pluginTimings = options.pluginTimings ?? false;
	const fs = yield* Fs.FileSystem;
	const path = yield* PathService.Path;
	const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
	const { join, resolve } = path;
	let issuesPath = join(cwd, "dist", "prod", "issues.json");

	// Persist the structured diagnostics on every terminal path: a failed build is exactly when an agent wants to
	// read why. `buildOk` is stamped because a crashed build can leave every diagnostic bucket empty, which is
	// otherwise byte-identical to a clean gate. A write failure must never compound or mask the build's outcome.
	const writeIssuesBestEffort = (err?: unknown): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> => {
		// Assembling the input runs inside the swallow too, as it did inside the old `try`.
		const write: Effect.Effect<string | undefined, unknown, FileSystem.FileSystem | Path.Path> = Effect.suspend(() => {
			const input = {
				cwd,
				target: "prod" as const,
				reports: collector.snapshot(progress.packageName),
				buildOk: err === undefined,
				...(err !== undefined ? { failure: describeFailure(err) } : {}),
			};
			return seams.writeIssues !== undefined
				? Effect.sync(() => seams.writeIssues?.(input))
				: writeIssuesArtifact(input);
		});
		return write.pipe(
			Effect.tap((written) =>
				Effect.sync(() => {
					if (written !== undefined) issuesPath = written;
				}),
			),
			// intentionally swallowed — see above
			Effect.catchCause(() => Effect.void),
		);
	};

	const exit = yield* Effect.exit(
		Effect.gen(function* () {
			const sourcePkg =
				seams.readPackageJson !== undefined ? seams.readPackageJson(cwd) : yield* readPackageJson(cwd, path);
			const version = sourcePkg.version ?? "0.0.0";
			// The build reports under the workspace package's own name; everything it emits carries `set.name` when written.
			const sourceName = sourcePkg.name ?? "unknown";
			progress.packageName = sourceName;
			validateManifestSet(config.manifest.set, config.manifest.drop);
			const packageName = emittedPackageName(config.manifest.set, sourceName);
			// The built-output link condition is checked here and removed before anything reads the exports: it is a
			// workspace-only route, and a `./dist/prod/...` target would otherwise read as a build source.
			const builtTargets = builtConditionTargets(sourcePkg.exports);
			const stripped = stripBuiltCondition(sourcePkg);
			const wildcards = yield* readWildcardExports(cwd, stripped.exports, [
				stripped.bin,
				...[config.exe ?? []].flat().map(exeSourceOf),
			]);
			const pkg = wildcards.expanded ? { ...stripped, exports: wildcards.exports } : stripped;

			const tsconfigJsx =
				seams.readTsconfigJsx !== undefined ? seams.readTsconfigJsx(cwd) : yield* readTsconfigJsx(cwd);
			const jsx = resolveJsxConfig(tsconfigJsx, config.jsx);
			const tsconfigPath =
				seams.writeTsconfig !== undefined ? seams.writeTsconfig(cwd, jsx) : yield* writeTsconfig(cwd, jsx);
			const exportsMap = pkg.exports as Record<string, string> | undefined;
			const publishTargets = readPublishTargets(pkg);
			const osCpu = { os: (pkg.os as string[] | undefined) ?? [], cpu: (pkg.cpu as string[] | undefined) ?? [] };
			// "auto" resolves here, against `ci`: left for the meta pass, it would read the process environment instead.
			const meta: MetaOptions | undefined =
				config.meta === false
					? undefined
					: {
							localPaths: config.meta.localPaths,
							optimistic: config.meta.optimistic === "auto" ? !options.ci : config.meta.optimistic,
							tsdoc: config.meta.tsdoc,
						};
			const hasLooseFiles = Object.keys(config.looseFiles).length > 0;

			// Fast-fail config validation, before any build work. An untouched meta table is not a request for a model:
			// a bin-only package with no exports map still builds.
			const metaIsExplicit = config.meta !== false && JSON.stringify(config.meta) !== defaultMetaFingerprint;
			yield* Effect.flatMap(ConfigValidator, (v) =>
				v.validate({
					baseName: packageName,
					hasExports: exportsMap !== undefined && Object.keys(exportsMap).length > 0,
					...(publishTargets !== undefined ? { targets: publishTargets } : {}),
					...(config.exe !== undefined ? { exe: config.exe } : {}),
					osCpu,
					// The validator stats these, so they resolve against the package rather than the process directory.
					...(meta !== undefined && metaIsExplicit
						? { meta: { ...meta, localPaths: meta.localPaths?.map((path) => resolve(cwd, path)) } }
						: {}),
					...(hasLooseFiles ? { looseFiles: config.looseFiles } : {}),
				}),
			).pipe(Effect.provide(ConfigValidator.layer));

			// Resolve the SEA spec once. The emitted filename is computed, not read from disk, so `noExe` can program the
			// same manifest without a build, and the exe entry source is excluded from the JS pass so a pure-binary
			// package emits no dead JS.
			const exeSpecs = config.exe !== undefined ? normalizeExeOptions(config.exe, osCpu) : [];
			// A package's exports["."] resolves to exactly one SEA, so the manifest rewrite below reads the first spec and
			// target. Reject anything else rather than program the manifest for only the first binary.
			if (config.exe !== undefined && (exeSpecs.length !== 1 || (exeSpecs[0]?.targets.length ?? 0) !== 1)) {
				throw new BuildConfigError({
					path: "exe",
					reason: `exe build requires exactly one binary with one target (got ${exeSpecs.length} spec(s), ${exeSpecs[0]?.targets.length ?? 0} target(s) on the first). A package's exports["."] resolves to a single SEA — cross-platform binaries must each ship as their own per-platform package.`,
				});
			}
			const exeSpec = exeSpecs[0];
			const exeTarget = exeSpec?.targets[0];
			const exeFileName = exeSpec && exeTarget ? computeExeFileName(exeSpec.fileName, exeTarget) : undefined;
			const exeEntrySource = exeSourceOf(exeSpec);
			const exeRewrite =
				config.exe !== undefined && exeFileName !== undefined
					? { source: exeEntrySource, fileName: exeFileName, dir: "bin" }
					: undefined;

			const { entries, exportPaths } = extractEntries(
				{ exports: pkg.exports, bin: pkg.bin },
				config.exe !== undefined ? { excludeSources: [exeEntrySource] } : {},
			);
			const hasJsEntries = Object.keys(entries).length > 0;

			// Ambient types-only .d.ts exports are validated here (mixed-export + collision) and copied by the build.
			const ambient = extractAmbientDts({ exports: pkg.exports, bin: pkg.bin }, {});
			assertNoEntryCollisions(Object.keys(entries), ambient);
			// A condition-object export the manifest cannot point at built files is refused here, before any build work,
			// not from inside the JS pass's manifest plugin.
			assertBuildableConditionExports(pkg.exports, config.exe !== undefined ? { exeSource: exeEntrySource } : {});
			// A types-only package has nothing for the JS pass to build, and tsdown would throw an opaque "No input files".
			if (ambient.length > 0 && !hasJsEntries && config.exe === undefined) {
				throw new BuildConfigError({
					path: "exports",
					reason:
						"a types-only package with only ambient .d.ts exports is not supported — add at least one JS entry (or an exe) alongside the ambient declarations",
				});
			}

			validateCopy(config, hasJsEntries, path);
			validateDeclarations(config);
			if (config.declarations === "modules") assertOneKeyPerSource(entries, exportPaths, path);

			const { partitions, baseEntries, dualExports, subdirExports } = partitionOverrides(
				config,
				entries,
				exportsMap,
				sourceName,
			);
			const looseFiles = hasLooseFiles ? normalizeLooseFiles(config.looseFiles) : undefined;

			const { groups, resolution } = deriveProdGroups(publishTargets, packageName);
			// Advisory only: a valid target set no final release reaches. Attributed to the first group.
			const anchor = resolution.groups[0]?.id ?? "npm";
			for (const text of releaseWarnings(resolution)) {
				collector.recordWarning(anchor, { source: "config", level: "warn", code: "targets-no-final-release", text });
			}
			// A map with a wildcard was refused for the same thing; one written by hand still builds.
			const suppressWarnings = config.meta === false ? [] : config.meta.tsdoc.suppressWarnings;
			const suppressor = createMessageSuppressor(suppressWarnings);
			for (const [first, second] of wildcards.collisions) {
				const code = "exports-case-collision";
				const text = `The files of the exports "${first}" and "${second}" differ only in case, so on a case-insensitive file system (macOS, Windows) they are one. Rename one.`;
				if (suppressor.matches(code, text)) {
					collector.recordSuppressed(anchor, { source: "config", level: "warn", code, text });
				} else collector.recordWarning(anchor, { source: "config", level: "warn", code, text });
			}

			// A pure-binary (exe-only) package has no JS entries, and tsdown would throw "No input files". Its manifest is
			// emitted standalone in the exe step below.
			const runsMeta = meta !== undefined && config.emitDts && (config.exe === undefined || hasJsEntries);
			const runsPasses = hasJsEntries || config.exe === undefined;
			const plannedPasses: ReadonlyArray<PassKind> = [
				...(runsPasses ? (["js"] as const) : []),
				...(runsPasses && config.emitDts ? (["dts"] as const) : []),
				...(runsPasses && looseFiles !== undefined ? (["loose"] as const) : []),
				...(exeSpec !== undefined && !noExe ? (["exe"] as const) : []),
			];
			yield* tracker.planned({
				_tag: "Planned",
				groups: groups.map((g) => ({ id: g.id, passes: plannedPasses })),
				meta: runsMeta,
			});
			// A local build of a package a pending changeset bumps says so in the manifest it emits, and nowhere else: the
			// JS keeps the version a CI build stamps, and a CI build is what publishes.
			const readNextVersions = nextVersionsRead(seams.resolveNextVersions, Effect.runPromiseWith(services));
			const next = options.ci ? undefined : yield* Effect.promise(() => readNextVersions(cwd));
			const manifestVersion = markedVersion(sourcePkg.version, next?.versions.get(sourceName));
			// `changeset version` would leave this package where it is, so a marker would name a release that is not coming.
			const held = next?.heldPrivate?.get(sourceName);
			if (held !== undefined && isPublicPublish(pkg.publishConfig)) {
				collector.recordWarning(anchor, {
					source: "config",
					level: "warn",
					code: "changeset-private-package",
					text: `A pending changeset would bump "${sourceName}" to ${held}, but its package.json is private and "privatePackages.version" is off in .changeset/config.json, so "changeset version" skips it and this build marks no next version. Set "privatePackages": { "version": true } to release a package published through publishConfig.access.`,
				});
			}
			if (hasJsEntries || config.exe === undefined) {
				progress.phase = "js";
				const buildOptions: BuildTargetGroupsOptions = {
					cwd,
					version,
					entry: baseEntries,
					tsconfigPath,
					groups,
					devManifest: "preserve",
					externals: config.externals,
					// Always passed, the empty list included: the manifest's standard stripping runs only when it is set.
					drop: config.manifest.drop,
					...(Object.keys(config.manifest.set).length > 0 ? { set: config.manifest.set } : {}),
					...(manifestVersion !== undefined ? { manifestVersion } : {}),
					format: config.format,
					emitDts: config.emitDts,
					declarations: config.declarations,
					emitDeclarations: true,
					collector,
					pluginTimings,
					tracker,
					onPass: (pass) => {
						progress.phase = pass === "dts" ? "dts" : "js";
					},
					...(config.bundledPackages.length > 0 ? { bundledPackages: config.bundledPackages } : {}),
					...(config.dtsExternals.length > 0 ? { dtsExternals: config.dtsExternals } : {}),
					...(config.bundleNodeModules ? { bundleNodeModules: true } : {}),
					...(config.bundle.length > 0 ? { bundle: config.bundle } : {}),
					...(config.minify ? { minify: true } : {}),
					...(config.pureCalls !== false
						? { pureCalls: config.pureCalls === true ? { exclude: [] } : config.pureCalls, suppressWarnings }
						: {}),
					...(Object.keys(config.define).length > 0 ? { define: config.define } : {}),
					...(partitions.length > 0 ? { overrides: partitions } : {}),
					...(dualExports !== undefined ? { dualExports } : {}),
					...(subdirExports.size > 0 ? { subdirExports } : {}),
					...(looseFiles !== undefined ? { looseFiles } : {}),
					...(config.copy.length > 0 ? { copy: config.copy } : {}),
					...(options.plugins.length > 0 ? { extraPlugins: options.plugins } : {}),
					...(exeRewrite !== undefined ? { exeRewrite } : {}),
				};
				const buildGroups = seams.buildTargetGroups;
				if (buildGroups !== undefined) yield* Effect.promise(() => buildGroups(buildOptions));
				else yield* realBuildTargetGroups(buildOptions);
			}

			// The target-to-group binding the release action reads.
			progress.phase = "manifest";
			const targetsPath =
				seams.writeTargetsBinding !== undefined
					? seams.writeTargetsBinding(cwd, resolution)
					: yield* realWriteTargetsBinding(cwd, resolution);

			// The meta bundle, for every group. An exe-only package has no declarations for API Extractor to read, and
			// `emitDts: false` skipped writing them.
			if (meta !== undefined && runsMeta) {
				progress.phase = "meta";
				const generate = yield* resolveConfiguredGenerator(options, packageName, groups, collector, seams);
				const bundleMeta = options.bundle !== undefined ? bundleMetaOptionsOf(options.bundle, generate) : undefined;
				const metaPassOptions: RunMetaPassOptions = {
					cwd,
					packageName,
					tsconfigPath,
					groups,
					entries,
					exportsMap,
					overrides: config.overrides,
					declarations: config.declarations,
					meta: { ...meta, ...(bundleMeta !== undefined ? { bundle: bundleMeta } : {}) },
					collector,
					ci: options.ci,
					...(manifestVersion !== undefined ? { version } : {}),
					targets: resolution.targets,
					...(seams.generateMeta !== undefined ? { generateMeta: seams.generateMeta } : {}),
					...(packageName !== sourceName
						? {
								resolveNextVersions: aliasNextVersions(readNextVersions, sourceName, packageName),
							}
						: seams.resolveNextVersions !== undefined
							? { resolveNextVersions: seams.resolveNextVersions }
							: {}),
				};
				const runMetaPass = seams.runMetaPass;
				const metaTimer = createTimer();
				yield* tracker.start(META_GROUP, "meta");
				yield* (
					runMetaPass !== undefined
						? Effect.promise(() => runMetaPass(metaPassOptions))
						: defaultRunMetaPass(metaPassOptions)
				).pipe(
					Effect.onError(() => Effect.sync(() => tracker.fail(META_GROUP, "meta"))),
					Effect.ensuring(Effect.sync(() => collector.recordMetaTiming(metaTimer.elapsed()))),
				);
				// What the pass wrote, per group. A replaced pass writes nothing, and the directory is then absent.
				for (const g of groups) {
					const metaDir = join(cwd, "dist", "prod", g.id, "meta");
					const names = yield* fs.readDirectory(metaDir, { recursive: true }).pipe(Effect.orElseSucceed(() => []));
					for (const name of [...names].sort()) {
						const info = yield* fs.stat(join(metaDir, name)).pipe(Effect.option);
						if (Option.isSome(info) && info.value.type === "File") {
							collector.recordMeta(EmittedFile.make({ path: `${g.id}/meta/${name}`, bytes: Number(info.value.size) }));
						}
					}
				}
				yield* tracker.done(META_GROUP);
			}

			// Strip declaration source maps from the published dirs. The meta pass reads them for original-source
			// positions, so this runs after it, but they reference sources the tarball does not ship. A rollup build's files
			// keep the comment naming the map.
			progress.phase = "dts";
			const dropComments = config.declarations === "modules";
			for (const g of groups) yield* removeDeclarationMaps(join(cwd, "dist", "prod", g.id, "pkg"), { dropComments });

			// The SEA step: compile the binary into each group's pkg/bin. It runs after the library build so that build's
			// clean cannot wipe the binary. An exe-only package ran no JS pass, so its manifest is emitted here.
			if (exeSpec !== undefined && exeRewrite !== undefined && exeFileName !== undefined) {
				for (const g of groups) {
					const outDir = join(cwd, "dist", "prod", g.id, "pkg");
					if (!hasJsEntries) {
						progress.phase = "manifest";
						const manifest = yield* buildEmittedManifest({
							pkg,
							cwd,
							targetGroup: { id: g.id, name: g.name, isProd: true },
							devManifest: "preserve",
							drop: config.manifest.drop,
							set: config.manifest.set,
							version: manifestVersion,
							exeRewrite,
						});
						yield* fs.makeDirectory(outDir, { recursive: true });
						yield* fs.writeFileString(join(outDir, "package.json"), `${JSON.stringify(manifest, null, "\t")}\n`);
						for (const file of ["LICENSE", "README.md"]) {
							// optional file absent — skip
							yield* fs.copyFile(join(cwd, file), join(outDir, file)).pipe(Effect.ignore);
						}
					}
					if (!noExe) {
						progress.phase = "exe";
						yield* tracker.start(g.id, "exe");
						const binDir = join(outDir, "bin");
						const runExeBuild = seams.runExeBuild ?? defaultRunExeBuild;
						yield* Effect.promise(() =>
							runExeBuild({
								cwd,
								outDir: binDir,
								specs: exeSpecs,
								collector,
								groupId: g.id,
							}),
						).pipe(Effect.onError(() => Effect.sync(() => tracker.fail(g.id, "exe"))));
						yield* tracker.done(g.id);
						// Drift guard: the manifest points at the computed name, so assert the compiler emitted it. An injected
						// compile writes nothing, so it is skipped then.
						if (
							seams.runExeBuild === undefined &&
							!(yield* fs.exists(join(binDir, exeFileName)).pipe(Effect.orElseSucceed(() => false)))
						) {
							throw new Error(
								`exe: expected compiled binary at ${join(binDir, exeFileName)} but it is missing — tsdown's emitted name may have drifted from computeExeFileName`,
							);
						}
					}
				}
			}

			// An export or bin target that nothing in the package matches, a `*` pattern or a literal path, resolves to nothing
			// for a consumer, and the build has no other reason to notice. The SEA's path is left out: `--no-exe` and an injected
			// compile write no binary, and the drift guard above already asserts a real compile emitted it.
			const exeExportPath = exeRewrite !== undefined ? `./${exeRewrite.dir}/${exeRewrite.fileName}` : undefined;
			for (const g of groups) {
				for (const { field, key, target } of yield* unmatchedExportPatterns(join(cwd, "dist", "prod", g.id, "pkg"), {
					...(exeExportPath !== undefined ? { ignore: [exeExportPath] } : {}),
				})) {
					collector.recordWarning(g.id, {
						source: "config",
						level: "warn",
						code: "exports-pattern-unmatched",
						text:
							field === "bin"
								? `The bin "${key}" points at "${target}", which is not a file in the emitted package. Point it at a source the build emits, or ship the file from public/ or with [package.build] copy.`
								: target.includes("*")
									? `The exports pattern "${key}" points at "${target}", which matches no file in the emitted package. Ship the files from public/ or with [package.build] copy.`
									: `The export "${key}" points at "${target}", which is not a file in the emitted package. Point it at a source the build emits, or ship the file from public/ or with [package.build] copy.`,
					});
				}
			}

			// A built-condition target that names no file the build emitted for its export resolves to nothing for the
			// plain-Node consumer it exists for.
			if (builtTargets.length > 0) {
				const emitted = yield* Effect.forEach(groups, (g) =>
					Effect.map(readEmittedExports(cwd, g.id, path), (exports) => ({ groupId: g.id, exports })),
				);
				for (const { exportKey, target, expected } of mismatchedBuiltTargets(builtTargets, emitted)) {
					collector.recordWarning(anchor, {
						source: "config",
						level: "warn",
						code: "exports-built-condition-unmatched",
						text:
							expected !== undefined
								? `The export "${exportKey}" names "${target}" under the effected-built condition, which is not the file the build emits for it. Write "${expected}".`
								: `The export "${exportKey}" names "${target}" under the effected-built condition, but the build emits no JS file for that export.`,
					});
				}
			}

			return targetsPath;
		}),
	);
	// Whatever is still open ended with the build, finished or not.
	yield* tracker.doneAll();
	if (Exit.isSuccess(exit)) {
		yield* writeIssuesBestEffort();
		return { issuesPath, targetsPath: exit.value };
	}
	yield* writeIssuesBestEffort(Cause.squash(exit.cause));
	return yield* Effect.failCause(exit.cause);
});

/**
 * Builds one package: the JS and declaration passes for every publish group, the emitted manifest,
 * `dist/prod/targets.json`, the API model, an optional SEA binary, and `dist/prod/issues.json`.
 *
 * @public
 */
export class Bundler {
	/**
	 * Runs a build of the package at `options.cwd`, writing into its `dist/prod`.
	 *
	 * @remarks
	 * It writes nothing to stdout; rendering the report belongs to the caller. A structurally invalid config fails
	 * {@link BuildConfigError} before any build work, and anything thrown afterwards fails
	 * {@link BundlerError} naming the phase. Both paths write `issues.json` stamped `buildOk: false` first.
	 *
	 * The build's own reads and writes (`package.json`, the package's tsconfig, `targets.json`, `issues.json`, the
	 * emitted manifest's checks) go through the provided `FileSystem` and `Path`, while tsdown, API Extractor and the
	 * SEA compiler always work on the host disk. Provide the host's (`NodeServices.layer`) for a real build. A memory
	 * filesystem suits a build whose passes are all replaced through `seams`.
	 *
	 * A `BundlerError`'s message never quotes what a child process printed: manifest resolution runs a config
	 * dependency's hook replay, a subprocess, and its failure's output stays on the error's `cause`, rendered on request
	 * by `BundlerError.messageWithOutput()`. The `failure` stamped in `issues.json` is the thrown value's own message,
	 * which for a catalog assembly or resolution error or a command error names the failure without the output.
	 *
	 * The `effected.bundler.Bundler.build` span ends with stand-ins: an empty token for the result, and a
	 * `BundlerError` whose cause is `CatalogResolver.standIn` of the real one (a failure that holds no output passes as
	 * it is). The caller still receives the real result and the real error.
	 */
	static readonly build: (
		options: BundlerBuildOptions,
	) => Effect.Effect<BundlerBuildResult, BundlerError | BuildConfigError, FileSystem.FileSystem | Path.Path> =
		SpanVeil.unveiled(
			Effect.fn("effected.bundler.Bundler.build")(function* (options: BundlerBuildOptions) {
				const collector = new BuildCollector();
				const progress: BuildProgress = { phase: "validate", packageName: "unknown" };
				const snapshot = (): BuildReport =>
					collector.snapshot(progress.packageName)[0] ??
					BuildReport.make({ package: progress.packageName, targetGroups: [] });
				const tracker = new PassTracker(collector, options.onProgress);
				const { issuesPath, targetsPath } = yield* runBuild(options, collector, progress, tracker).pipe(
					// A typed failure and a thrown value alike end the build: the ported modules throw, the effectful ones fail.
					Effect.catchCause((cause) => {
						// An interrupt-only cause carries no failure, so it is re-raised as is.
						if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause as Cause.Cause<never>);
						const err = Cause.squash(cause);
						return Effect.fail(
							err instanceof BuildConfigError
								? err
								: BundlerError.make({
										phase: progress.phase,
										message: failureMessage(err),
										cause: err,
										report: snapshot(),
									}),
						);
					}),
				);
				return BundlerBuildResult.make({ report: snapshot(), issuesPath, targetsPath });
			}, SpanVeil.veil(withoutOutput)),
		);
}
