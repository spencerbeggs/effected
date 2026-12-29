import * as BundleManifest from "@effected/manifest/BundleManifest";
import type * as ManifestSource from "@effected/manifest/ManifestSource";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type { EntryExports } from "../dts/export-graph.js";
import { exportPathOfEntry, makeExportGraph, ownSpecifiersOf } from "../dts/export-graph.js";
import { BundleManifestEmitError, MetaGenerationError } from "../errors.js";
import type { DiagnosticInput } from "../report/collector.js";
import { UNRESOLVED_LINK, forgottenName, runApiExtractor } from "./api-extractor.js";
import type { BundleMetaOptions } from "./bundle-config.js";
import type { ManifestRepository, ManifestTarget } from "./bundle-manifest.js";
import { composeBundleManifest, ogImageInfoOf } from "./bundle-manifest.js";
import { RETIRED_MANIFEST_FILENAME } from "./bundle-source.js";
import type { NamespaceHome } from "./check-links.js";
import { checkLinks } from "./check-links.js";
import type { NormalizedMeta } from "./config.js";
import { INFERRED_ANY_EXPORT, findInferredAnyExports, inferredAnyText } from "./inferred-any.js";
import { mergeApiModels } from "./merge-models.js";
import { createMessageSuppressor } from "./message-suppressor.js";
import { readNestedComments } from "./nested-comments.js";
import { resolveOgCacheSalt, writeGeneratedOgImage } from "./og-image.js";
import { scrubDeclarationMapsUnder } from "./scrub-declaration-maps.js";
import type { EntryScope } from "./shared-declarations.js";
import { collectShared, makeEntryScope, rehomeShared, sharedByName } from "./shared-declarations.js";
import { resolvePortableTsconfig } from "./tsconfig-resolver.js";
import { writeTsdocConfig } from "./tsdoc-config.js";

/** NUL, built at run time: a bundler may print a `\0` escape as a raw byte, which makes git read a bundle as binary. */
const NUL = String.fromCodePoint(0);

function unscopedName(name: string): string {
	const slash = name.lastIndexOf("/");
	return slash >= 0 ? name.slice(slash + 1) : name;
}

/** Normalize the manifest's `repository` (string shorthand or object) to the composer's shape. */
function manifestRepositoryOf(value: unknown): ManifestRepository | undefined {
	if (typeof value === "string") return value.length > 0 ? { url: value } : undefined;
	if (typeof value === "object" && value !== null && "url" in value && typeof value.url === "string") {
		const directory = "directory" in value && typeof value.directory === "string" ? value.directory : undefined;
		return { url: value.url, ...(directory !== undefined ? { directory } : {}) };
	}
	return undefined;
}

/** @public */
export interface GenerateMetaOptions {
	readonly cwd: string;
	readonly packageName: string;
	/** Resolved tsconfig (from writeResolvedTsconfig) for the api-extractor compiler. */
	readonly tsconfigPath: string;
	/** Directory holding the tsdown-emitted per-file .d.ts (e.g. dist/prod/npm/pkg). */
	readonly dtsDir: string;
	/**
	 * Per-module declarations dir used ONLY for a second, diagnostics-only API Extractor run that
	 * resolves accurate per-file source locations. The shipped api-model is still produced from
	 * `dtsDir` (the bundled dts), so it is unchanged. When omitted or equal to `dtsDir`, a single
	 * run over `dtsDir` produces both model and diagnostics (legacy behavior).
	 */
	readonly aeInputDir?: string | undefined;
	/**
	 * The directory holding an entry's per-module declarations, for each entry whose own is not `aeInputDir`: one that an
	 * `overrides` partition built. Each lies under `aeInputDir`.
	 */
	readonly aeEntryDirs?: Readonly<Record<string, string>> | undefined;
	/** Map of entry name to the .d.ts basename (without extension) inside dtsDir. */
	readonly entries: Record<string, string>;
	/**
	 * The entries to run API Extractor over, in order, when `dtsDir` holds one declaration file per source module
	 * (`declarations = "modules"`). The entries left out are reached through a namespace of one that is listed. Omitted
	 * means `dtsDir` holds one rolled-up declaration file per entry, and every entry is run.
	 *
	 * With it, the one run per entry gives both the model and the diagnostics, so `aeInputDir` is `dtsDir`. A failed run
	 * is raised once every entry has recorded its diagnostics, and the links of the finished model are checked before it
	 * is. They go unchecked only when API Extractor stopped before it had written some entry's model.
	 */
	readonly modelEntries?: ReadonlyArray<string> | undefined;
	/**
	 * The declaration file each of the package's own export specifiers (`pkg`, `pkg/sub`) names, for a declaration that
	 * imports the package by its own name. Omitted means the per-module file of every entry in `entries`.
	 */
	readonly ownSpecifiers?: Readonly<Record<string, string>> | undefined;
	/** Map of entry name to its export path (".", "./sub"). */
	readonly exportPaths: Record<string, string>;
	/** Where to write the meta bundle (.api.json + package.json + tsconfig.json). */
	readonly outMetaDir: string;
	/** Directories (relative to cwd) to copy the meta bundle into. */
	readonly localPaths: ReadonlyArray<string>;
	readonly tsdoc: NormalizedMeta["tsdoc"];
	/**
	 * Optional transform applied to the bundle `package.json` (read from `dtsDir`) before it is
	 * written to `outMetaDir` and copied into `localPaths`. Used for the optimistic next-version
	 * rewrite. When omitted, the package.json is copied verbatim.
	 */
	readonly manifestTransform?: ((pkg: Record<string, unknown>) => Record<string, unknown>) | undefined;
	/** When set, API Extractor warnings/errors are routed here (and suppressed from console). */
	readonly onMessage?: ((entry: import("../report/collector.js").DiagnosticInput) => void) | undefined;
	/** When true (CI), forgotten exports become a hard build error. */
	readonly ci?: boolean | undefined;
	/** When set, messages matched by `suppressWarnings` are routed here for accounting. */
	readonly onSuppressed?: ((entry: import("../report/collector.js").DiagnosticInput) => void) | undefined;
	/**
	 * The `bundle.json` sidecar inputs: the config tier, the two source tiers, and the targets bound
	 * to this group (registries derive from them). Omitted means no sidecar and no Open Graph image.
	 */
	readonly bundle?:
		| {
				readonly config: BundleMetaOptions | undefined;
				readonly leaf: ManifestSource.ManifestSource | undefined;
				readonly project: ManifestSource.ManifestSource | undefined;
				readonly targets: ReadonlyArray<ManifestTarget>;
		  }
		| undefined;
}

/** @public */
export interface MetaResult {
	readonly apiJsonPath: string;
	readonly apiJsonFilename: string;
}

/**
 * Generate the api-model meta bundle from already-emitted .d.ts. Writes tsdoc.json (idempotent),
 * runs the extractor per entry, merges if needed, and writes the "virtual TS env" trio to
 * outMetaDir (`<unscoped>.api.json` + the final `package.json` + a portable `tsconfig.json`),
 * copying that trio into each localPaths dir. The api-extractor `tsdoc-metadata.json` is a
 * published-package artifact and is written into `dtsDir` (the built pkg/), not the meta bundle.
 *
 * Its own reads and writes go through `FileSystem` and `Path`; API Extractor reads the host disk. It fails with
 * whatever failed: an API Extractor throw, a {@link BundleManifestEmitError}, an {@link OgGenerateError} or a
 * `PlatformError`.
 * @public
 */
export const generateMeta: (
	options: GenerateMetaOptions,
) => Effect.Effect<MetaResult, unknown, FileSystem.FileSystem | Path.Path> = Effect.fnUntraced(function* (
	options: GenerateMetaOptions,
) {
	const fs = yield* FileSystem.FileSystem;
	const { join, resolve } = yield* Path.Path;
	/** `rmSync(path, { force: true })`: a missing path is not a failure. */
	const removeForce = (path: string, recursive = false) =>
		fs.remove(path, { recursive, force: true }).pipe(
			Effect.catchIf(
				(e) => e.reason._tag === "NotFound",
				() => Effect.void,
			),
		);
	/** The failure an effect ended with, as a thrown value: a typed failure or a defect alike. */
	const attempt = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
		Effect.map(Effect.exit(effect), (exit) =>
			Exit.isSuccess(exit) ? undefined : { error: Cause.squash(exit.cause) as unknown },
		);
	const {
		cwd,
		packageName,
		tsconfigPath,
		dtsDir,
		entries,
		exportPaths,
		outMetaDir,
		localPaths,
		tsdoc,
		manifestTransform,
		onMessage,
		ci,
		onSuppressed,
	} = options;
	const aeInputDir = options.aeInputDir ?? dtsDir;
	const splitDiagnostics = aeInputDir !== dtsDir;
	/** Whether `aeInputDir` holds per-module declarations: a tree of its own, or the published one. */
	const perModule = splitDiagnostics || options.modelEntries !== undefined;
	/** The per-module declarations file of one entry. */
	const aeEntryDts = (name: string): string => join(options.aeEntryDirs?.[name] ?? aeInputDir, `${entries[name]}.d.ts`);
	const tsdocConfigPath = yield* writeTsdocConfig(cwd, tsdoc);
	const packageJsonPath = join(cwd, "package.json");

	yield* fs.makeDirectory(outMetaDir, { recursive: true });
	const apiJsonFilename = `${unscopedName(packageName)}.api.json`;
	// tsdoc-metadata.json is a published-package artifact (TSDoc tooling reads it from the package
	// root), so emit it into the built pkg dir rather than the shiki/Twoslash meta bundle.
	const tsdocMetadataPath = join(dtsDir, "tsdoc-metadata.json");

	const entryNames = Object.keys(entries);
	const perEntryModels = new Map<string, Record<string, unknown>>();
	// Intermediate per-entry models are working files; they must not leak into the meta bundle (outMetaDir ships for the npm target).
	const intermediateApiJsons: string[] = [];
	let mainEntryDidTsdocMetadata = false;
	// The first entry whose model run failed (per-module declarations only); raised after the loop (#1317).
	let firstFailure: { readonly error: unknown } | undefined;
	// Identity key for the rollup-only-fatal dedup: code + text. Keyed on both so a same-text but
	// different-category message cannot collide, and only CI-fatal Run B entries are recorded (see below).
	const diagnosticKey = (e: import("../report/collector.js").DiagnosticInput): string =>
		`${e.code ?? ""}${NUL}${e.text}`;
	// A copy with the unreliable rollup `file`/`line`/`column` dropped — the bundled-rollup run's positions
	// point into the rolled-up .d.ts, not the source, so they are worse than no location.
	const stripLocation = (
		e: import("../report/collector.js").DiagnosticInput,
	): import("../report/collector.js").DiagnosticInput => ({
		source: e.source,
		level: e.level,
		text: e.text,
		...(e.code !== undefined ? { code: e.code } : {}),
		...(e.ciFatal !== undefined ? { ciFatal: e.ciFatal } : {}),
	});
	// An entry's package-relative export path (".", "./sub"); the fallback matches how entries are named.
	const exportPathFor = (entryName: string): string => exportPathOfEntry(exportPaths, entryName);
	// Per-module declarations only (#771): map every own export specifier to its per-module declarations file so a
	// self-name import in an emitted .d.ts resolves to the BUILT declarations, not the source manifest's `exports`.
	// Every entry is mapped, the ones that get no model run included.
	const selfReferences = !perModule
		? {}
		: (options.ownSpecifiers ??
			ownSpecifiersOf(
				packageName,
				Object.fromEntries(entryNames.map((name) => [name, aeEntryDts(name)])),
				exportPaths,
			));
	const selfReferencePaths = Object.fromEntries(Object.entries(selfReferences).map(([key, file]) => [key, [file]]));
	// API Extractor reads the `.d.ts.map` beside every input it analyzes and crashes (EISDIR) on a
	// source-less mapping segment (#817). Scrub both inputs once, before any run: the bundled dts
	// Run A models and the per-module declarations Run B reads.
	yield* scrubDeclarationMapsUnder(dtsDir);
	if (splitDiagnostics) yield* scrubDeclarationMapsUnder(aeInputDir);
	// A published per-module tree declares a name once, in its own file, so an entry reaches another entry's names by
	// import. What each entry exports and can name decides which of its messages and model items are another entry's.
	const entryExports = new Map<string, EntryExports>();
	const scopes = new Map<string, EntryScope>();
	/** The source each declaration file was emitted from, for the ones emitted from one. */
	const sourceOf = new Map<string, string>();
	/** Every declaration file a modelled entry reaches. */
	const declarationFiles = new Set<string>();
	/** The declaration file of each entry that gets no model run, by its export path. */
	const unmodelled = new Map<string, string>();
	if (options.modelEntries !== undefined) {
		const graph = yield* makeExportGraph(selfReferences);
		for (const name of entryNames) {
			if (options.modelEntries.includes(name)) continue;
			unmodelled.set(exportPathFor(name), yield* graph.entryModule(join(dtsDir, `${entries[name]}.d.ts`)));
		}
		for (const name of options.modelEntries) {
			const entryDts = join(dtsDir, `${entries[name]}.d.ts`);
			// API Extractor reports an entry with no declaration file.
			if (!(yield* fs.exists(entryDts))) continue;
			const exports = yield* graph.entryExports(entryDts);
			entryExports.set(name, exports);
			const modules = yield* graph.scopes(entryDts);
			scopes.set(name, makeEntryScope(modules, exports));
			for (const { file, sources } of modules) {
				declarationFiles.add(file);
				const [source, ...others] = sources;
				if (source !== undefined && others.length === 0) sourceOf.set(file, source);
			}
		}
	}
	// A lone model is not merged, so its entry keeps the root's place in it whatever its export path.
	const [onlyEntry, ...otherEntries] = options.modelEntries ?? [];
	const modelPaths = onlyEntry !== undefined && otherEntries.length === 0 ? { [onlyEntry]: "." } : exportPaths;
	const sharedDeclarations = collectShared(entryExports, modelPaths);
	const scopeAt = new Map([...scopes].map(([name, scope]) => [modelPaths[name] ?? exportPathFor(name), scope]));
	/** The names each entry exports, by its export path, each with the name it is declared under. */
	const exportedNames = new Map(
		[...entryExports].map(([name, { locals }]) => [modelPaths[name] ?? exportPathFor(name), locals]),
	);
	/** The namespaces that export something each declaration file declares. */
	const namespacesOf = new Map<string, NamespaceHome[]>();
	for (const [entryName, { names }] of entryExports) {
		const exportPath = modelPaths[entryName] ?? exportPathFor(entryName);
		for (const { file, path } of names) {
			const [name, member] = path;
			if (name === undefined || member === undefined) continue;
			const homes = namespacesOf.get(file) ?? [];
			namespacesOf.set(file, homes);
			if (!homes.some((home) => home.exportPath === exportPath && home.name === name)) homes.push({ exportPath, name });
		}
	}
	/** The first namespace, so the root's, that holds the module of an entry with no model run, by the entry's path. */
	const namespaceOfEntry = new Map<string, NamespaceHome>();
	for (const [entryPath, module] of unmodelled) {
		for (const [entryName, { namespaces }] of entryExports) {
			const [name] = [...namespaces].find(([, file]) => file === module) ?? [];
			if (name === undefined || namespaceOfEntry.has(entryPath)) continue;
			namespaceOfEntry.set(entryPath, { exportPath: modelPaths[entryName] ?? exportPathFor(entryName), name });
		}
	}
	/** The answers {@link runApiExtractor} classifies an entry's messages by. None over rolled-up declarations. */
	const classificationFor = (scope: EntryScope | undefined) =>
		scope === undefined
			? {}
			: {
					isSharedDeclaration: (file: string | undefined, local: string): boolean => {
						if (file === undefined) return sharedByName(sharedDeclarations, local) !== undefined;
						const candidates = scope.candidates(file, local);
						return candidates.length > 0 && candidates.every((key) => sharedDeclarations.has(key));
					},
					isBaseConstant: scope.isBase,
					isUnexportedDeclaration: scope.isUnexported,
				};
	// Every entry that reaches a forgotten declaration reports it. The first report stands, and the root's comes first.
	const forgottenReported = new Set<string>();
	const onEntryMessage = (scope: EntryScope | undefined, sink: (entry: DiagnosticInput) => void) =>
		scope === undefined
			? sink
			: (entry: DiagnosticInput): void => {
					const name = forgottenName(entry.code, entry.text);
					const candidates =
						name === undefined || entry.file === undefined ? [] : scope.candidates(resolve(cwd, entry.file), name);
					const key = candidates.length === 1 ? candidates[0] : undefined;
					if (key !== undefined && forgottenReported.has(key)) {
						onSuppressed?.(entry);
						return;
					}
					if (key !== undefined) forgottenReported.add(key);
					sink(entry);
				};
	for (const entryName of options.modelEntries ?? entryNames) {
		const modelEntryDts = join(dtsDir, `${entries[entryName]}.d.ts`);
		// Entry names can contain path separators (e.g. "foo/index", "bin/cli"); flatten so the
		// intermediate working file stays directly under outMetaDir rather than a missing subdir.
		const safeEntry = entryName.replace(/[\\/]/g, "__");
		const perEntryApiJson = join(outMetaDir, `${safeEntry}.entry.api.json`);
		intermediateApiJsons.push(perEntryApiJson);
		// Its presence after the run is what tells a model was written.
		if (options.modelEntries !== undefined) yield* removeForce(perEntryApiJson);
		const isMain = exportPathFor(entryName) === ".";
		// Run A — the model. Reads the bundled dts so the shipped .api.json is unchanged. When we will
		// re-run for diagnostics, this run's (wrong-location) diagnostics are normally silenced, since
		// Run B re-derives accurate locations. CI-fatal escalation stays here: a forgotten export corrupts
		// THIS run's model, so it must fail the build on CI.
		//
		// The rollup-only nudge: a CI-fatal message (ae-forgotten-export) can exist ONLY in the bundled
		// rollup — an external type inlined into the bundled .d.ts can drag in symbols the entry point does
		// not export, while the per-module dts (Run B's input) keeps that package an external import and
		// never sees it. That makes a local build look clean while CI fails hard. Locally (ci !== true)
		// capture Run A's CI-fatal messages and, after Run B, surface the ones Run B did not also report —
		// location stripped, since the rollup line is wrong — so the local build nudges instead of passing.
		//
		// Under CI the same capture runs (#1317), keyed on level instead: the escalation makes the CI-fatal message an
		// error, so Run A THROWS. The throw is held, not raised: Run B still runs and reports every warning and error
		// with its source location (its CI-fatal entries promoted to error, the level CI gives them), the rollup-only
		// errors are flushed after it, and only after the entry loop is Run A's failure re-raised. A CI build's issues.json therefore
		// records what a local build of the same tree records, and the build still fails on the same error.
		const captureRollupOnlyFatal = splitDiagnostics && onMessage !== undefined;
		const isCapturedFatal = (entry: import("../report/collector.js").DiagnosticInput): boolean =>
			ci === true ? entry.level === "error" : entry.ciFatal === true;
		const rollupFatal: import("../report/collector.js").DiagnosticInput[] = [];
		const runBReported = new Set<string>();
		// The same blind spot exists for SUPPRESSED messages (#772): the suppressor absorbs a rollup-only
		// message in Run A, so unless Run A's suppressed entries are captured, one Run B never sees is missing
		// from the report's `suppressed` bucket. Independent of `ci` (a suppressed message is set to None and
		// never makes Run A throw); only needed when a sink exists. Flushed after Run B, location stripped,
		// for entries Run B did not also report as suppressed.
		const captureRollupSuppressed = splitDiagnostics && onSuppressed !== undefined;
		const rollupSuppressed: import("../report/collector.js").DiagnosticInput[] = [];
		const runBSuppressed = new Set<string>();
		// Run A's split-mode message sink: buffer the captured fatal entries (ciFatal locally, error-level under CI)
		// for the post-Run-B dedup and flush, and silence the rest (a no-op also marks the message handled, so API
		// Extractor prints nothing). Run B re-derives every other diagnostic with an accurate location.
		//
		// Under CI an error-level entry must reach the collector even though Run A throws: dropped, the build would
		// fail with only an opaque "API Extractor reported N error(s)" and no symbol. It does, through the flush after
		// Run B, which the held throw below always reaches.
		const runAOnMessage: (entry: import("../report/collector.js").DiagnosticInput) => void = captureRollupOnlyFatal
			? (entry): void => {
					if (isCapturedFatal(entry)) rollupFatal.push(entry);
				}
			: (): void => {};
		// Run A's failure, held until Run B and the flushes below have recorded its evidence, and raised after the
		// entry loop (#1317). A single run over rolled-up declarations raises its failure at once. A single run over
		// per-module ones reports its own diagnostics, with their source locations, and its failure is held too.
		const runAFailure: { readonly error: unknown } | undefined = yield* attempt(
			runApiExtractor({
				cwd,
				packageJsonPath,
				entryDtsPath: modelEntryDts,
				tsconfigPath,
				tsdocConfigPath,
				apiJsonPath: perEntryApiJson,
				// Only the main entry emits tsdoc-metadata.json.
				...(isMain && !mainEntryDidTsdocMetadata ? { tsdocMetadataPath } : {}),
				suppressWarnings: tsdoc.suppressWarnings,
				...(ci !== undefined ? { ci } : {}),
				...(splitDiagnostics
					? {
							onMessage: runAOnMessage,
							...(captureRollupSuppressed
								? {
										onSuppressed: (entry: import("../report/collector.js").DiagnosticInput): void => {
											rollupSuppressed.push(entry);
										},
									}
								: {}),
						}
					: {
							...(perModule
								? { selfReferencePaths, linksCheckedLater: true, ...classificationFor(scopes.get(entryName)) }
								: {}),
							...(onMessage !== undefined ? { onMessage: onEntryMessage(scopes.get(entryName), onMessage) } : {}),
							...(onSuppressed !== undefined ? { onSuppressed } : {}),
						}),
			}),
		);
		if (runAFailure !== undefined && !perModule) return yield* Effect.fail(runAFailure.error);
		// Run B — diagnostics only. Reads the per-module declarations so locations resolve to the true
		// source declaration. No model emitted (emitDocModel:false). Not a CI gate (Run A is); wrapped so
		// a diagnostics-run failure never breaks a build whose model already succeeded.
		if (splitDiagnostics) {
			// When harvesting rollup-only fatals, observe which messages Run B reports so a fatal present in
			// BOTH runs is reported once (with Run B's accurate location), not duplicated by the flush below.
			//
			// Run B never takes `ci` (it is not a gate, and an escalated Run B would throw into the harvest-failure
			// path), so it tags a CI-fatal message `ciFatal` at warn level. Under CI that entry is promoted to the
			// error level CI gives it and loses the local-only tag: a CI build records it as Run A's escalation does.
			const runBOnMessage =
				captureRollupOnlyFatal && onMessage !== undefined
					? (entry: import("../report/collector.js").DiagnosticInput): void => {
							// Record only CI-fatal Run B diagnostics for the dedup, so a non-fatal Run B message
							// that happens to share a text cannot suppress a captured Run A CI-fatal.
							// Under CI Run A's captured errors are matched too, so one Run B also reports is not flushed twice.
							if (isCapturedFatal(entry) || entry.ciFatal === true) runBReported.add(diagnosticKey(entry));
							if (entry.ciFatal !== true || ci !== true) {
								onMessage(entry);
								return;
							}
							const { ciFatal: _ciFatal, ...escalated } = entry;
							onMessage({ ...escalated, level: "error" });
						}
					: onMessage;
			const runBFailure = yield* attempt(
				runApiExtractor({
					cwd,
					packageJsonPath,
					entryDtsPath: aeEntryDts(entryName),
					tsconfigPath,
					tsdocConfigPath,
					apiJsonPath: perEntryApiJson,
					emitDocModel: false,
					selfReferencePaths,
					suppressWarnings: tsdoc.suppressWarnings,
					...(runBOnMessage !== undefined ? { onMessage: runBOnMessage } : {}),
					...(onSuppressed !== undefined
						? {
								onSuppressed: (entry: import("../report/collector.js").DiagnosticInput): void => {
									runBSuppressed.add(diagnosticKey(entry));
									onSuppressed(entry);
								},
							}
						: {}),
				}),
			);
			if (runBFailure !== undefined && onMessage !== undefined) {
				onMessage({
					source: "api-extractor",
					level: "warn",
					code: "diagnostics-harvest-failed",
					text: `Could not harvest per-module source locations for "${entryName}": ${String(runBFailure.error)}`,
				});
			}
			// Surface CI-fatal messages that exist ONLY in the bundled rollup (Run B never saw them), so a
			// local build nudges about an issue that would fail CI, and a CI build names the symbol it failed on.
			// Strip the unreliable rollup location.
			if (captureRollupOnlyFatal && onMessage !== undefined) {
				for (const entry of rollupFatal) {
					if (runBReported.has(diagnosticKey(entry))) continue;
					onMessage(stripLocation(entry));
				}
			}
			// Likewise for suppressed messages that exist ONLY in the bundled rollup: record them (location
			// stripped) unless Run B already recorded the same message, with its accurate location.
			if (onSuppressed !== undefined) {
				for (const entry of rollupSuppressed) {
					if (runBSuppressed.has(diagnosticKey(entry))) continue;
					onSuppressed(stripLocation(entry));
				}
			}
		}
		// A failed Run A's model is not published. Its failure is raised once every entry has recorded its
		// diagnostics, so a CI build of a multi-entry package reports the entries after the failing one too.
		// Over per-module declarations a run that only reported errors has written its model, which the link check reads.
		if (runAFailure !== undefined) {
			firstFailure ??= runAFailure;
			if (options.modelEntries === undefined || !(yield* fs.exists(perEntryApiJson))) continue;
		}
		if (isMain) mainEntryDidTsdocMetadata = true;
		perEntryModels.set(entryName, JSON.parse(yield* fs.readFileString(perEntryApiJson)) as Record<string, unknown>);
	}

	// An export the declaration pass typed `any` where the source wrote none (#1593): tsgo writes `any` for an inferred
	// type it cannot name and reports nothing, and API Extractor sees only a well-formed `any`. Judged from the
	// per-module declarations, whose maps lead back to the source that decides whether the `any` was written. Under CI
	// it is an error and fails the build after every entry has recorded its diagnostics, as `ae-forgotten-export` does;
	// locally it warns, tagged `ciFatal`. A `suppressWarnings` rule on its code suppresses it, as for any message.
	//
	// The published tree also holds declaration files the package wrote by hand, which are no failure of the pass.
	if (perModule) {
		const suppressor = createMessageSuppressor(tsdoc.suppressWarnings);
		const scan = yield* Effect.exit(findInferredAnyExports(aeInputDir, { mappedOnly: !splitDiagnostics }));
		if (Exit.isFailure(scan)) {
			onMessage?.({
				source: "meta",
				level: "warn",
				code: "inferred-any-check-failed",
				text: `Could not check the declarations for exports typed any: ${String(Cause.squash(scan.cause))}`,
			});
		} else {
			let fatal = 0;
			for (const found of scan.value) {
				const entry: DiagnosticInput = {
					source: "meta",
					level: ci === true ? "error" : "warn",
					code: INFERRED_ANY_EXPORT,
					text: inferredAnyText(found.name),
					file: found.file,
					line: found.line,
					column: found.column,
					...(ci === true ? {} : { ciFatal: true }),
				};
				if (suppressor.matches(INFERRED_ANY_EXPORT, entry.text)) {
					onSuppressed?.(entry);
					continue;
				}
				onMessage?.(entry);
				if (ci === true) fatal += 1;
			}
			if (fatal > 0) {
				firstFailure ??= {
					error: new MetaGenerationError({
						entry: aeInputDir,
						reason: `the declaration pass typed ${fatal} export(s) as any (${INFERRED_ANY_EXPORT})`,
					}),
				};
			}
		}
	}

	/** Merges the entries' models, or takes the single one. */
	const finishModel = (): Record<string, unknown> => {
		const mergedModel =
			perEntryModels.size === 1
				? (perEntryModels.values().next().value as Record<string, unknown>)
				: mergeApiModels({ perEntryModels, packageName, exportPaths });
		return options.modelEntries === undefined
			? mergedModel
			: rehomeShared(mergedModel, sharedDeclarations, packageName, (exportPath, file, name) =>
					scopeAt.get(exportPath)?.declaration(resolve(cwd, file), name),
				);
	};

	// API Extractor reports a link through a module exported as a namespace as unresolved, whatever it names, so over
	// per-module declarations its own verdict is dropped and every link is looked up in the finished model instead. It
	// also reads comments the model has no item for, which come from the declarations.
	const checkFinishedLinks = Effect.fnUntraced(function* (finished: Record<string, unknown>) {
		const checkedModelPath = join(outMetaDir, "finished.links.api.json");
		intermediateApiJsons.push(checkedModelPath);
		yield* fs.writeFileString(checkedModelPath, JSON.stringify(finished));
		const nested = yield* readNestedComments(declarationFiles);
		const dead = yield* Effect.try({
			try: () =>
				checkLinks({
					modelPath: checkedModelPath,
					packageName,
					namespaceOfEntry: (exportPath) => namespaceOfEntry.get(exportPath),
					namespacesOf: (exportPath, file) =>
						namespacesOf.get(scopeAt.get(exportPath)?.module(resolve(cwd, file)) ?? "") ?? [],
					exportedNames: (exportPath) => exportedNames.get(exportPath),
					nestedComments: (exportPath, file, name) =>
						nested.get(scopeAt.get(exportPath)?.declaration(resolve(cwd, file), name) ?? "") ?? [],
				}),
			catch: (cause) =>
				new MetaGenerationError({
					entry: checkedModelPath,
					reason: `the finished model could not be read to check its links: ${String(cause)}`,
				}),
		});
		const suppressor = createMessageSuppressor(tsdoc.suppressWarnings);
		for (const { item, target, file, line, column } of dead) {
			const declaring = file === undefined ? undefined : resolve(cwd, file);
			const entry: DiagnosticInput = {
				source: "api-extractor",
				level: "warn",
				code: UNRESOLVED_LINK,
				text: `The @link reference could not be resolved: "${target}", in the comment of "${item}"`,
				...(declaring === undefined ? {} : { file: sourceOf.get(declaring) ?? declaring }),
				...(line === undefined ? {} : { line }),
				...(column === undefined ? {} : { column }),
			};
			if (suppressor.matches(UNRESOLVED_LINK, entry.text)) onSuppressed?.(entry);
			else onMessage?.(entry);
		}
	});
	const removeIntermediates = Effect.gen(function* () {
		for (const intermediate of intermediateApiJsons) yield* removeForce(intermediate);
	});

	// The first failure fails the build, unchanged; the intermediates are removed as a passing build removes them. Its
	// dead links are recorded beside it when every entry still wrote a model, and a check that fails is a warning, since
	// the build already has its reason to fail.
	if (firstFailure !== undefined) {
		if (options.modelEntries !== undefined && perEntryModels.size === options.modelEntries.length) {
			const checked = yield* Effect.exit(Effect.suspend(() => checkFinishedLinks(finishModel())));
			if (Exit.isFailure(checked)) {
				onMessage?.({
					source: "meta",
					level: "warn",
					code: "link-check-failed",
					text: `Could not check the links of the finished model: ${String(Cause.squash(checked.cause))}`,
				});
			}
		}
		yield* removeIntermediates;
		return yield* Effect.fail(firstFailure.error);
	}

	const finalModel = finishModel();
	if (options.modelEntries !== undefined) {
		yield* checkFinishedLinks(finalModel).pipe(Effect.onError(() => Effect.ignore(removeIntermediates)));
	}

	const apiJsonPath = join(outMetaDir, apiJsonFilename);
	yield* fs.writeFileString(apiJsonPath, `${JSON.stringify(finalModel, null, 2)}\n`);

	// Remove the per-entry working files now that the final merged model is written.
	yield* removeIntermediates;

	// The meta bundle is a self-contained virtual TS env for shiki/Twoslash. It carries a portable,
	// derived tsconfig (compilerOptions-only, no absolute paths or emit settings). The portable config
	// is derived from the package's own tsconfig; `tsconfigPath` (the build's resolved api-extractor
	// compile config) is the fallback when there is no own tsconfig.
	// The meta bundle carries the FINAL transformed package.json (from the built pkg dir, not the
	// source manifest). When a manifestTransform is supplied (optimistic next-version rewrite), apply
	// it here so both the bundle and the localPaths copies below see the rewritten manifest.
	const bundlePackageJson = join(outMetaDir, "package.json");
	const builtPkg = JSON.parse(yield* fs.readFileString(join(dtsDir, "package.json"))) as Record<string, unknown>;
	const finalPkg = manifestTransform ? manifestTransform(builtPkg) : builtPkg;
	yield* fs.writeFileString(bundlePackageJson, `${JSON.stringify(finalPkg, null, 2)}\n`);

	const bundleTsconfig = join(outMetaDir, "tsconfig.json");
	const portableTsconfig = yield* resolvePortableTsconfig(cwd, tsconfigPath);
	yield* fs.writeFileString(bundleTsconfig, `${JSON.stringify(portableTsconfig, null, 2)}\n`);

	// Layer 3: the bundle.json sidecar. Written only when there is something to say, through the
	// manifest package's encoder so the file is by construction what a reader decodes. The generated
	// Open Graph image (when configured) is rendered first so the manifest can list it.
	// The sidecar and its image are the bundle's only CONDITIONAL members, so a previous build's copies
	// are removed first: a package that drops its bundle.json or its generator must stop advertising
	// the identity and og:image it no longer produces, in the meta dir and in every localPaths copy.
	yield* removeForce(join(outMetaDir, BundleManifest.FILENAME));
	yield* removeForce(join(outMetaDir, RETIRED_MANIFEST_FILENAME));
	yield* removeForce(join(outMetaDir, "og"), true);
	let manifestPath: string | undefined;
	let generatedImageRelative: string | undefined;
	if (options.bundle !== undefined) {
		const composeInput = {
			config: options.bundle.config,
			leaf: options.bundle.leaf,
			project: options.bundle.project,
			packageName,
			isPrivate: finalPkg.private === true,
			targets: options.bundle.targets,
			generatedImage: undefined as BundleManifest.OpenGraphImage | undefined,
			repository: manifestRepositoryOf(finalPkg.repository),
		};
		const generate = options.bundle.config?.openGraph?.generate;
		if (generate !== undefined) {
			// The cache lives outside the meta dir, so the rmSync above clears only the output copy.
			const cacheSalt = resolveOgCacheSalt(generate, options.bundle.config?.openGraph?.cacheSalt);
			const generated = yield* writeGeneratedOgImage({
				generate,
				info: ogImageInfoOf({ ...composeInput, version: String(finalPkg.version ?? "0.0.0") }),
				outMetaDir,
				unscopedName: unscopedName(packageName),
				...(cacheSalt === undefined
					? {}
					: { cache: { directory: join(cwd, "node_modules", ".cache", "effected", "og"), salt: cacheSalt } }),
			});
			composeInput.generatedImage = generated;
			generatedImageRelative = generated.path;
		}
		const manifest = composeBundleManifest(composeInput);
		if (manifest !== undefined) {
			const path = join(outMetaDir, BundleManifest.FILENAME);
			yield* BundleManifest.encode(manifest).pipe(
				Effect.flatMap((encoded) => fs.writeFileString(path, `${JSON.stringify(encoded, null, 2)}\n`)),
				// Same contract as the image: an encode or disk failure is named in issues.json, not raw.
				Effect.mapError((cause) => new BundleManifestEmitError({ packageName, path, cause })),
			);
			manifestPath = path;
		}
	}

	// Copy the trio into each localPaths dir (api.json + package.json + tsconfig.json), plus the
	// sidecar and its generated image when they exist.
	for (const localPath of localPaths) {
		const dest = resolve(cwd, localPath);
		yield* fs.makeDirectory(dest, { recursive: true });
		yield* fs.copyFile(apiJsonPath, join(dest, apiJsonFilename));
		yield* fs.copyFile(bundlePackageJson, join(dest, "package.json"));
		yield* fs.copyFile(bundleTsconfig, join(dest, "tsconfig.json"));
		if (manifestPath !== undefined) yield* fs.copyFile(manifestPath, join(dest, BundleManifest.FILENAME));
		else yield* removeForce(join(dest, BundleManifest.FILENAME));
		yield* removeForce(join(dest, RETIRED_MANIFEST_FILENAME));
		yield* removeForce(join(dest, "og"), true);
		if (generatedImageRelative !== undefined) {
			yield* fs.makeDirectory(join(dest, "og"), { recursive: true });
			yield* fs.copyFile(join(outMetaDir, generatedImageRelative), join(dest, generatedImageRelative));
		}
	}

	return { apiJsonPath, apiJsonFilename } satisfies MetaResult;
});
