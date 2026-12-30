// The shared body of `effected package build` and the MCP's `package_build`: load the config and plugins, run the bundler,
// read its issues.json back, append to the workspace journals, and answer with a verdict. Exit codes and rendering
// stay with the front ends.

import type {
	BuildConfigError,
	BuildIssues,
	BuildReport,
	BundlerError,
	BundlerProgress,
	BundlerSeams,
	EffectedConfigError,
	GroupSize,
	PluginLoadError,
	ResolvedEffectedConfig,
} from "@effected/bundler";
import {
	BuildIssuesSchema,
	BuildJournal,
	Bundler,
	EffectedConfigError as EffectedConfigErrorClass,
	EffectedConfigFile,
	IssueJournal,
	flattenIssues,
	loadPlugins,
} from "@effected/bundler";
import type * as Journal from "@effected/jsonl/Journal";
import type * as JournalWatcher from "@effected/jsonl/JournalWatcher";
import { NodeJournalWatcher } from "@effected/jsonl/node";
import * as SpanVeil from "@effected/telemetry/SpanVeil";
import { WorkspaceDiscovery, WorkspaceRoot } from "@effected/workspaces";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as PlatformErrorModule from "effect/PlatformError";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { observeBuild } from "../internal/metrics.js";
import type { BuildLockHolder, BuildLockOptions, BuildLockTimeoutError } from "./BuildLock.js";
import { acquireBuildLock, buildLockPath } from "./BuildLock.js";
import { BuildRunResult } from "./BuildRunResult.js";

/**
 * The directory asked to build has no readable `package.json`.
 *
 * @public
 */
export class NotAPackageError extends Schema.TaggedError<NotAPackageError>()("NotAPackageError", {
	/** The directory. */
	cwd: Schema.String,
	/** What is wrong with its `package.json`. */
	reason: Schema.String,
}) {
	override get message(): string {
		return `${this.cwd} is not a package: ${this.reason}`;
	}
}

/**
 * What one build was asked to do, as the flags or tool parameters said it.
 *
 * @public
 */
export interface BuildRunInput {
	/** Skips the SEA compile. */
	readonly noExe: boolean;
	/** Turns on rolldown's plugin-timings check, for a profiling session. Off when omitted. */
	readonly pluginTimings?: boolean;
}

/**
 * Progress through one build, as it happens.
 *
 * @remarks
 * `Waiting` comes at most once, before the build starts, when another build of the same package holds its lock;
 * `holder` is absent when the lock file could not be read. `Started` follows, then the bundler's own events as each
 * happens: `Planned` once, naming the passes of each group, and one `PassStarted` and `PassDone` per group and pass.
 * A crashed build reports the passes it reached. `Done` is last. A failure or a defect in the callback is dropped.
 *
 * @public
 */
export type BuildProgress =
	| { readonly _tag: "Started"; readonly package: string; readonly config: ResolvedEffectedConfig }
	| {
			readonly _tag: "Waiting";
			readonly lockPath: string;
			readonly holder: Option.Option<BuildLockHolder>;
	  }
	| BundlerProgress
	| { readonly _tag: "Done"; readonly issues: BuildIssues };

/**
 * What the process boundary supplies, and the test seams.
 *
 * @public
 */
export interface BuildRunDeps {
	/** The package directory; a relative path resolves against the process's. */
	readonly cwd: string;
	/** Whether this build runs under CI. */
	readonly ci: boolean;
	/** The plugin module importer; omitted, `loadPlugins`' `jiti` default. */
	readonly importModule?: (path: string) => Promise<unknown>;
	/** Replaces the bundler's side effects, for tests. */
	readonly seams?: Partial<BundlerSeams>;
	/** The journals' watcher; omitted, `NodeJournalWatcher.layer`. */
	readonly journalWatcher?: Layer.Layer<JournalWatcher.JournalWatcher>;
	/** Told when the build starts, of each pass and when it is done, and when it waits for another build. */
	readonly onProgress?: (event: BuildProgress) => Effect.Effect<void>;
	/** How the build waits for another build of the same package; omitted, five minutes and the host's process. */
	readonly lock?: BuildLockOptions;
}

/** The name in the directory's `package.json`, or why it is not a package. */
export const readPackageName = Effect.fnUntraced(function* (cwd: string) {
	const fs = yield* FileSystem.FileSystem;
	const pathService = yield* Path.Path;
	const text = yield* fs
		.readFileString(pathService.join(cwd, "package.json"))
		.pipe(
			Effect.catchReason("PlatformError", "NotFound", () =>
				Effect.fail(new NotAPackageError({ cwd, reason: "it has no package.json" })),
			),
		);
	const manifest = yield* Effect.try({
		try: (): unknown => JSON.parse(text),
		catch: () => new NotAPackageError({ cwd, reason: "its package.json is not valid JSON" }),
	});
	return Predicate.hasProperty(manifest, "name") && Predicate.isString(manifest.name) ? manifest.name : "unknown";
});

/**
 * The workspace root above `cwd`, which is `cwd` itself when there is none.
 *
 * @remarks
 * Discovery wraps a failed read as a `WorkspaceDiscoveryError`. That is the disk's fault rather than the config's, so
 * its `PlatformError` is unwrapped; a workspace file with the wrong content stays a config fault.
 */
export const workspaceRootOf = (
	cwd: string,
): Effect.Effect<string, EffectedConfigError | PlatformError.PlatformError, WorkspaceDiscovery> =>
	WorkspaceDiscovery.use((discovery) => discovery.infoIn(cwd)).pipe(
		Effect.map((info) => info.root),
		Effect.catchTags({
			WorkspaceRootNotFoundError: () => Effect.succeed(cwd),
			WorkspaceDiscoveryError: (error) =>
				Effect.fail(
					error.cause instanceof PlatformErrorModule.PlatformError
						? error.cause
						: new EffectedConfigErrorClass({ path: error.path, reason: error.message }),
				),
			WorkspacePatternError: (error) => Effect.fail(new EffectedConfigErrorClass({ path: cwd, reason: error.message })),
		}),
	);

/** How a build ended, success or crash alike: what it recorded, and where its artifact should be. */
interface BuildOutcome {
	readonly report: BuildReport;
	readonly issuesPath: string;
	readonly crash: Option.Option<{ readonly name: string; readonly message: string }>;
	/** The tail of a child's output the crash's error keeps off its message, for the answer alone. */
	readonly crashOutput: Option.Option<string>;
}

/**
 * What `error`'s `messageWithOutput()` adds after its message: the tail of a child's output, or none when it adds
 * nothing.
 */
const outputOf = (error: BundlerError): Option.Option<string> => {
	const rendered = error.messageWithOutput();
	const prefix = `${error.message}:\n`;
	return rendered.startsWith(prefix) ? Option.some(rendered.slice(prefix.length)) : Option.none();
};

/**
 * The `effected.engine.BuildRun.run` span ends with a stand-in for the answer, never the answer itself: a crashed
 * build's {@link BuildRunResult.failureOutput} is what a child printed, and a tracer may render or serialize the exit
 * it ends with. Nothing in the error channel holds output, so a failure passes as it is.
 */
const veiled = SpanVeil.veil((error) => error);

const decodeIssues = Schema.decodeUnknownEffect(Schema.fromJsonString(BuildIssuesSchema));

/**
 * The build's `issues.json`, or the same document rebuilt from the report when it cannot stand for this build.
 *
 * @remarks
 * The bundler swallows a failed artifact write, so the file on disk may be a previous build's. One stamped before this
 * build started is therefore never read as its answer, and after a crash neither is a `buildOk: true`. A finished build
 * with no artifact of its own has no gate a reader could trust, so that is a failure too.
 */
const readIssues = Effect.fnUntraced(function* (outcome: BuildOutcome, packageName: string, startedAt: number) {
	const fs = yield* FileSystem.FileSystem;
	const artifact = yield* fs.readFileString(outcome.issuesPath).pipe(Effect.flatMap(decodeIssues), Effect.option);
	// `>=` rather than `<` on the negative, so a stamp that does not parse is not this build's either.
	const fresh = Option.isSome(artifact) && Date.parse(artifact.value.generatedAt) >= startedAt;
	if (fresh && (Option.isNone(outcome.crash) || !artifact.value.buildOk)) {
		return artifact.value;
	}
	const issues = flattenIssues([outcome.report], {
		target: "prod",
		generatedAt: DateTime.formatIso(yield* DateTime.now),
		buildOk: false,
		failure: Option.getOrElse(outcome.crash, () => ({
			name: "BuildRunError",
			message: `the build finished but ${outcome.issuesPath} ${Option.isSome(artifact) ? "is older than this build" : "could not be read"}`,
		})),
	});
	return { ...issues, package: packageName } satisfies BuildIssues;
});

/**
 * Runs one package build.
 *
 * @remarks
 * A build that crashes or records an error is a `failed` verdict rather than a failure, so a front end can always
 * show the report and the journals always get an envelope. The error channel holds a run that could not start or
 * record: no `package.json`, a config or plugin that will not load, a config the bundler rejects before any build
 * work, a journal that cannot be written, and another build of the same package that held its lock for the whole
 * wait ({@link BuildLockTimeoutError}).
 *
 * From before the bundler cleans `dist` until the journals have the answer, the build holds the package's lock,
 * `<root>/.cache/effected/locks/<name>.lock`, so two builds of one package in one tree run one after the other rather
 * than writing the same `dist/prod`.
 *
 * @public
 */
export class BuildRun {
	private constructor() {}

	static readonly run: (
		input: BuildRunInput,
		deps: BuildRunDeps,
	) => Effect.Effect<
		BuildRunResult,
		| EffectedConfigError
		| PluginLoadError
		| NotAPackageError
		| BuildConfigError
		| Journal.AppendError
		| BuildLockTimeoutError
		| PlatformError.PlatformError,
		FileSystem.FileSystem | Path.Path
	> = SpanVeil.unveiled(
		Effect.fn("effected.engine.BuildRun.run")(
			function* (input: BuildRunInput, deps: BuildRunDeps) {
				const pathService = yield* Path.Path;
				const cwd = pathService.resolve(deps.cwd);
				// A front end's drawing must never end a build.
				const emit = (event: BuildProgress): Effect.Effect<void> =>
					deps.onProgress === undefined
						? Effect.void
						: Effect.asVoid(Effect.exit(Effect.suspend(() => deps.onProgress?.(event) ?? Effect.void)));

				const packageName = yield* readPackageName(cwd);
				const discovery = WorkspaceDiscovery.layer({ cwd }).pipe(Layer.provide(WorkspaceRoot.layer));
				const root = yield* workspaceRootOf(cwd).pipe(Effect.provide(discovery));
				const resolved = yield* EffectedConfigFile.load({ cwd, root }).pipe(Effect.provide(discovery));
				const { build, bundle } = resolved.config.package;
				const plugins = yield* loadPlugins({
					cwd,
					modules: build.plugins,
					...(deps.importModule !== undefined ? { importModule: deps.importModule } : {}),
				});
				const lockPath = buildLockPath(pathService, root, packageName);
				const { outcome, issues, previous, wallMs } = yield* Effect.scoped(
					Effect.gen(function* () {
						yield* acquireBuildLock(lockPath, cwd, deps.lock, (holder) => emit({ _tag: "Waiting", lockPath, holder }));
						yield* emit({ _tag: "Started", package: packageName, config: resolved });
						const startedAt = DateTime.toEpochMillis(yield* DateTime.now);
						const outcome: BuildOutcome = yield* Bundler.build({
							cwd,
							config: build,
							bundle,
							noExe: input.noExe,
							...(input.pluginTimings === true ? { pluginTimings: true } : {}),
							onProgress: emit,
							plugins,
							ci: deps.ci,
							...(deps.seams !== undefined ? { seams: deps.seams } : {}),
						}).pipe(
							Effect.map(
								(result): BuildOutcome => ({
									report: result.report,
									issuesPath: result.issuesPath,
									crash: Option.none(),
									crashOutput: Option.none(),
								}),
							),
							Effect.catchTag("BundlerError", (error) =>
								Effect.succeed<BuildOutcome>({
									report: error.report,
									issuesPath: pathService.join(cwd, "dist", "prod", "issues.json"),
									crash: Option.some({ name: error.name, message: error.message }),
									crashOutput: outputOf(error),
								}),
							),
						);

						const issues = yield* readIssues(outcome, packageName, startedAt);
						const journals = Layer.mergeAll(BuildJournal.layerAt(root), IssueJournal.layerAt(root)).pipe(
							Layer.provide(deps.journalWatcher ?? NodeJournalWatcher.layer),
						);
						// Each group's output, the meta pass left out: what the next build compares its own against.
						const sizes: ReadonlyArray<GroupSize> = outcome.report.targetGroups.map((group) => {
							const files = group.passes.flatMap((pass) => pass.files);
							return {
								group: group.id,
								bytes: files.reduce((sum, file) => sum + file.bytes, 0),
								gzip: files.reduce((sum, file) => sum + (file.gzip ?? 0), 0),
							};
						});
						// Read before this build's own line is appended.
						const previous = yield* BuildJournal.previous(packageName, "build").pipe(Effect.provide(journals));
						yield* BuildJournal.record(issues, cwd, sizes).pipe(Effect.provide(journals));
						const wallMs = DateTime.toEpochMillis(yield* DateTime.now) - startedAt;
						yield* emit({ _tag: "Done", issues });
						return { outcome, issues, previous, wallMs };
					}),
				);

				return BuildRunResult.make({
					package: packageName,
					verdict: !issues.buildOk || issues.errors.length > 0 ? "failed" : "ok",
					issues,
					report: outcome.report,
					config: {
						sources: resolved.sources,
						formats: build.format,
						bundled: build.bundle,
						external: build.externals,
					},
					wallMs,
					...(Option.isSome(previous) ? { previous: previous.value } : {}),
					...(Option.isSome(outcome.crashOutput) ? { failureOutput: outcome.crashOutput.value } : {}),
				});
			},
			observeBuild,
			veiled,
		),
	);
}
