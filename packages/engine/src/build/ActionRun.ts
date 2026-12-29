// The shared body of `effected action build` and the MCP's `action_build`: load the config, run the action builder, and
// answer with a verdict. Exit codes and rendering stay with the front ends.

import type {
	ActionBuilderError,
	ActionProgress,
	ActionYmlPathError,
	BundleFailed,
	CheckUnavailable,
	CleanError,
	EffectedConfigError,
	GroupSize,
	ManifestPathError,
	NoOutput,
	PersistLocalError,
	PersistPathError,
	WriteError,
} from "@effected/bundler";
import { ActionBuildResult, ActionBuilder, BuildJournal, BuildResult, EffectedConfigFile } from "@effected/bundler";
import { NodeJournalWatcher } from "@effected/jsonl/node";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import { WorkspaceDiscovery, WorkspaceRoot } from "@effected/workspaces";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import { ActionRunResult } from "./ActionRunResult.js";
import type { BuildRunDeps, NotAPackageError } from "./BuildRun.js";
import { readPackageName, workspaceRootOf } from "./BuildRun.js";

/**
 * The directory asked to build as an action has no `[action]` table in its config, so it is a library.
 *
 * @public
 */
export class NotAnActionError extends Schema.TaggedError<NotAnActionError>()("NotAnActionError", {
	/** The directory. */
	cwd: Schema.String,
}) {
	override get message(): string {
		return `${this.cwd} is not an action: its effected.toml has no [action] table`;
	}
}

/**
 * What one action build was asked to do, as the flags or tool parameters said it.
 *
 * @public
 */
export interface ActionRunInput {
	/** Whether to validate before bundling, and check the bundles' sizes and raw control bytes after it. */
	readonly validate: boolean;
	/** Whether to copy the build locally. `persistLocal.enabled = false` turns that off too. */
	readonly persist: boolean;
	/** Whether to compare the build with the committed one instead of persisting it. */
	readonly check: boolean;
}

/**
 * What the process boundary supplies for an action build: the parts of {@link BuildRunDeps} it uses.
 *
 * @public
 */
export interface ActionRunDeps extends Pick<BuildRunDeps, "cwd" | "ci" | "journalWatcher"> {
	/** Told of each step and entry as it happens, then of the verdict. A failure or a defect in it is dropped. */
	readonly onProgress?: (event: ActionRunProgress) => Effect.Effect<void>;
}

/**
 * Progress through one action build: the builder's own events as each happens, then `Done` with the verdict.
 *
 * @public
 */
export type ActionRunProgress = ActionProgress | { readonly _tag: "Done"; readonly verdict: "ok" | "failed" };

/** The partial result a builder failure stops with. No bundling happened when `build` is absent. */
const failedResult = (
	error: Extract<ActionBuilderError, { readonly _tag: "ValidationFailed" | "BuildFailed" | "CheckFailed" }>,
) =>
	ActionBuildResult.make({
		validation: error.validation,
		build: error.build ?? BuildResult.make({ success: false, entries: [], duration: 0 }),
		persisted: false,
		...(error._tag === "CheckFailed" ? { drift: error.drift } : {}),
	});

/**
 * Runs one GitHub Action build.
 *
 * @remarks
 * Validation stopping the build and an entry failing to bundle or load are a `failed` verdict rather than a failure,
 * with what happened so far in the result, so a front end can always render it. The error channel holds a run that could
 * not start or finish: no `package.json`, a config that will not load, no `[action]` table, an entry that is missing
 * with validation off, and a file that cannot be cleaned, written or persisted.
 *
 * With `check`, it writes nothing and a check that finds drift is the verdict `failed` with `result.drift`; the error
 * channel adds `CheckUnavailable` (nothing persisted to compare), `NoOutput` (`dist = false` with persisting off) and
 * `PersistPathError` (a persist path the bundler refuses). An `[action] manifest` that leaves the workspace root fails
 * `ManifestPathError` before anything runs.
 *
 * A build that is not a check appends one `action` line to the workspace's build journal, with each entry's size,
 * and the result's `previous` holds the sizes of the package's last successful action build. A check appends nothing
 * and creates neither the journal nor its directory, so in a tree that never built it has no `previous`.
 * A journal that cannot be read or written is a warning and never fails the build: it only feeds a size comparison.
 *
 * @public
 */
export class ActionRun {
	private constructor() {}

	static readonly run: (
		input: ActionRunInput,
		deps: ActionRunDeps,
	) => Effect.Effect<
		ActionRunResult,
		| EffectedConfigError
		| NotAPackageError
		| NotAnActionError
		| BundleFailed
		| CleanError
		| WriteError
		| PersistLocalError
		| PersistPathError
		| ManifestPathError
		| CheckUnavailable
		| NoOutput
		| ActionYmlPathError
		| PlatformError.PlatformError,
		FileSystem.FileSystem | Path.Path
	> = Effect.fn("effected.engine.ActionRun.run")(function* (input: ActionRunInput, deps: ActionRunDeps) {
		const pathService = yield* Path.Path;
		const cwd = pathService.resolve(deps.cwd);

		const packageName = yield* readPackageName(cwd);
		const discovery = WorkspaceDiscovery.layer({ cwd }).pipe(Layer.provide(WorkspaceRoot.layer));
		const root = yield* workspaceRootOf(cwd).pipe(Effect.provide(discovery));
		const { config } = yield* EffectedConfigFile.load({ cwd, root }).pipe(Effect.provide(discovery));
		if (config.action === undefined) return yield* new NotAnActionError({ cwd });

		// A front end's drawing must never end a build.
		const emit = (event: ActionRunProgress): Effect.Effect<void> =>
			deps.onProgress === undefined
				? Effect.void
				: Effect.asVoid(Effect.exit(Effect.suspend(() => deps.onProgress?.(event) ?? Effect.void)));
		// A check must write nothing, and opening the journal to write creates it: a check opens it as it is.
		const journal = (input.check ? BuildJournal.layerReadAt(root) : BuildJournal.layerAt(root)).pipe(
			Layer.provide(deps.journalWatcher ?? NodeJournalWatcher.layer),
		);
		const started = yield* DateTime.now;
		const at = DateTime.formatIso(started);

		const answer = yield* ActionBuilder.build({
			cwd,
			root,
			config: config.action,
			validate: input.validate,
			persist: input.persist,
			ci: deps.ci,
			check: input.check,
			onProgress: emit,
		}).pipe(
			Effect.map((result) => ({ verdict: "ok" as const, result })),
			Effect.catchTags({
				ValidationFailed: (error) => Effect.succeed({ verdict: "failed" as const, result: failedResult(error) }),
				BuildFailed: (error) => Effect.succeed({ verdict: "failed" as const, result: failedResult(error) }),
				CheckFailed: (error) => Effect.succeed({ verdict: "failed" as const, result: failedResult(error) }),
			}),
		);

		const sizes: ReadonlyArray<GroupSize> = answer.result.build.entries.flatMap((entry) =>
			entry.stats !== undefined
				? [{ group: entry.stats.entry, bytes: entry.stats.size, gzip: entry.stats.gzip ?? 0 }]
				: [],
		);
		// Read before this build's own line is appended. The journal only feeds a size comparison, so it never fails a build.
		const previous = yield* Effect.scoped(
			Effect.gen(function* () {
				const before = yield* BuildJournal.previous(packageName, "action");
				if (!input.check) {
					yield* BuildJournal.recordAction({ package: packageName, cwd, at, verdict: answer.verdict, sizes });
				}
				return before;
			}).pipe(Effect.provide(journal)),
		).pipe(
			Effect.catchCause((cause) =>
				Effect.as(
					// The failure, which names the absolute path, goes in the entry's cause, which an application's redactor
					// rewrites, never in its message.
					Effect.logWarning(
						"The build journal .cache/effected/build.jsonl could not be used, so this build's size change is unknown and it may not be recorded",
						cause,
					),
					Option.none<ReadonlyArray<GroupSize>>(),
				),
			),
		);
		const wallMs = DateTime.toEpochMillis(yield* DateTime.now) - DateTime.toEpochMillis(started);
		yield* emit({ _tag: "Done", verdict: answer.verdict });
		return ActionRunResult.make({
			...answer,
			package: packageName,
			at,
			wallMs,
			...(Option.isSome(previous) ? { previous: previous.value } : {}),
		});
	}, SpanSeal.seal);
}
