// The body of `package build`: ask the engine, report, and turn the verdict into the exit-code contract. What the engine
// leaves to a front end lives here: the annotations, the step summary and every exit code. Process globals arrive
// through `PackageCommandDeps`, so nothing here reads them.

import { CliRuntime } from "@effected/cli-kit";
import type { BuildProgress, BuildRunDeps } from "@effected/engine/build";
import type * as Journal from "@effected/jsonl/Journal";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import { fromPackage, initialPackage, reducePackage } from "../../render/from/package.js";
import { directoryName } from "../../render/paths.js";
import { runLive } from "../live.js";
import type { CommandServices, ConflictingLevelError, Output } from "../output.js";
import { emit, resolveOutput } from "../output.js";
import type { WatchUnderCiError } from "../watch.js";
import { refuseUnderCi, reportAndContinue, triggerLine } from "../watch.js";
import { BuildFailedError, PackageConfigError, PackageRunError } from "./errors.js";

/**
 * What `effected package` is given by the process boundary, and the test seams: the engine's dependencies, less the
 * progress callback. `main` reads `cwd` and `ci`, and nothing else reads the process.
 *
 * @public
 */
export type PackageCommandDeps = Omit<BuildRunDeps, "onProgress">;

/**
 * What `effected package` fails with: the three exit codes of a build and the two usage refusals. A build journal that
 * refused a line is exit `3`.
 *
 * @public
 */
export type PackageCommandError =
	BuildFailedError | PackageConfigError | PackageRunError | ConflictingLevelError | WatchUnderCiError;

/** The parsed flags of `package build`. */
export interface ExecuteInput {
	readonly format: Option.Option<"human" | "json">;
	readonly noExe: boolean;
	readonly quiet: boolean;
	readonly verbose: boolean;
	readonly watch: boolean;
}

const refused = (error: { readonly message: string }) =>
	Effect.fail(CliRuntime.reported(new PackageConfigError({ message: error.message }), 2));
const infrastructure = (error: { readonly message: string }) =>
	Effect.fail(CliRuntime.reported(new PackageRunError({ message: error.message }), 3));

/** A build journal that refused a line, by every tag but `PlatformError`, which other files raise too. */
export const journalFailures = {
	JournalClosedError: infrastructure,
	JournalNotFoundError: infrastructure,
	TerminalViolationError: infrastructure,
	InvalidDataError: infrastructure,
	UnserializableDataError: infrastructure,
	// Holds the table to the tags of a journal append, so a missing or misspelled one is reported here.
} satisfies Record<Exclude<Journal.AppendError, PlatformError.PlatformError>["_tag"], typeof infrastructure>;

// A run with no live frame says it is waiting on stderr, so that stdout stays one document under --format json.
const announceWait = (event: BuildProgress): Effect.Effect<void> =>
	event._tag === "Waiting"
		? Console.error(
				Option.match(event.holder, {
					onNone: () => `waiting for another build of this package (${event.lockPath})`,
					onSome: (holder) =>
						`waiting for another build of this package: process ${holder.pid}, building ${holder.cwd} since ${holder.startedAt} (${event.lockPath})`,
				}),
			)
		: Effect.void;

/**
 * Run one build and report it.
 *
 * @remarks
 * The report is emitted first and the failure follows, so a run that fails has still said why. `rebuild` is a watch's
 * build after its first, which prints one line per group on a terminal too. Under `--watch` no step summary is
 * written: CI refuses `--watch`.
 */
const runOnce = Effect.fn("effected.cli.PackageExecute.runOnce", { level: "Debug" })(function* (
	input: ExecuteInput,
	deps: PackageCommandDeps,
	output: Output,
	rebuild = false,
) {
	const { BuildRun, BuildRunResult } = yield* Effect.promise(() => import("@effected/engine/build"));
	// A rebuild prints one line per group, so it has no frame to settle.
	const live = output.live && !rebuild;
	const viewOf = (answer: typeof BuildRunResult.Type) => fromPackage(answer, { cwd: deps.cwd });
	const result = yield* runLive(live, {
		initial: initialPackage(directoryName(deps.cwd)),
		reduce: reducePackage,
		walk: (onProgress: (event: BuildProgress) => Effect.Effect<void>) =>
			BuildRun.run({ noExe: input.noExe }, { ...deps, onProgress }),
		settle: viewOf,
		unwatched: announceWait,
	}).pipe(
		Effect.catchTags({
			EffectedConfigError: refused,
			PluginLoadError: refused,
			NotAPackageError: refused,
			BuildConfigError: refused,
			BuildLockTimeoutError: infrastructure,
			PlatformError: infrastructure,
			...journalFailures,
		}),
	);
	const { issues } = result;

	// The summary is written by `emit`, here and not in the engine: a `package_build` over MCP inside an Actions step
	// must not write it.
	yield* emit(viewOf(result), output, {
		...(output.format === "json" ? { json: JSON.stringify(Schema.encodeSync(BuildRunResult)(result)) } : {}),
		compact: rebuild,
		rows: !live,
		summary: !input.watch,
	});

	if (result.verdict === "failed") {
		return yield* Effect.fail(
			CliRuntime.reported(
				new BuildFailedError({
					errors: issues.errors.length,
					...(issues.failure !== undefined ? { failure: issues.failure.message } : {}),
				}),
				1,
			),
		);
	}
}, SpanSeal.seal);

/**
 * Run one `package build`, or under `--watch` one per change until interrupted.
 *
 * @remarks
 * The engine's build entry is imported here rather than at the top of the module: it loads the bundler and its
 * toolchain, which `effected --version` and every `effected schema` run have no use for.
 *
 * Under `--watch`, a directory that is not a package, or a workspace root that cannot be discovered, exits before any
 * watch exists, as the one-shot run would. After that a run's failure is rendered on stderr and the watch goes on; only
 * a watcher failure ends it, with exit `3`.
 */
export const execute = Effect.fn("effected.cli.PackageExecute.execute")(function* (
	input: ExecuteInput,
	deps: PackageCommandDeps,
): Effect.fn.Return<void, PackageCommandError, CommandServices> {
	const output = yield* resolveOutput(input);
	if (!input.watch) return yield* runOnce(input, deps, output);

	yield* refuseUnderCi;
	const { BuildWatch } = yield* Effect.promise(() => import("@effected/engine/build"));
	const target = yield* BuildWatch.target(deps.cwd, "package").pipe(
		Effect.catchTags({ NotAPackageError: refused, EffectedConfigError: refused, PlatformError: infrastructure }),
	);
	return yield* BuildWatch.run({
		...target,
		exclude: BuildWatch.packageExcludes(target),
		build: (trigger) =>
			Effect.gen(function* () {
				const line = triggerLine(trigger);
				if (line !== undefined) yield* Console.error(line);
				yield* reportAndContinue(runOnce(input, { ...deps, cwd: target.cwd }, output, trigger._tag !== "Initial"));
			}),
	}).pipe(Effect.catchTag("PlatformError", infrastructure));
}, SpanSeal.seal);
