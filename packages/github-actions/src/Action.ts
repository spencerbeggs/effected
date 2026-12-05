import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { WorkflowCommand } from "@effected/github-commands";
import { Cause, Effect, Exit, Layer, LogLevel, Option, References, Result, Scope } from "effect";
import type { Digest, Mac, SecureRandom, Signature } from "effect/crypto";
import type { HttpClient } from "effect/http";
import { FetchHttpClient } from "effect/http";
import { ActionEnvironment } from "./ActionEnvironment.js";
import { ActionInput } from "./ActionInput.js";
import { ActionLogger } from "./ActionLogger.js";
import { ActionOutputs } from "./ActionOutputs.js";
import { ActionState } from "./ActionState.js";

/**
 * Everything {@link ActionRuntime.layer} provides.
 *
 * @remarks
 * Spelled out rather than inferred so a caller can name it — a program written
 * against `ActionServices` is a program `Action.run` can run, and the compiler
 * says so before the runner does.
 *
 * @public
 */
export type ActionServices =
	| ActionEnvironment
	| ActionLogger
	| ActionOutputs
	| ActionState
	| NodeServices.NodeServices
	| Digest.Digest
	| Mac.Mac
	| SecureRandom.SecureRandom
	| Signature.Signature
	| HttpClient.HttpClient;

/**
 * The default runtime an action executes inside.
 *
 * @remarks
 * The one place in the kit where `@effect/platform-node` is composed rather
 * than left to the consumer, and the reason is that there is no second answer:
 * a GitHub Action is a Node process on a GitHub-provided runner.
 *
 * **The cache, artifact and blob services are deliberately NOT in here.** They
 * carry the Twirp results protocols and the blob transport, and folding them
 * into the default runtime would put both in the bundle of every action that
 * merely sets an output. Their requirements are all satisfied by
 * this layer, so taking one costs a caller exactly one line:
 * `Action.run(program, { layer: ActionCache.layer })`.
 *
 * @public
 */
export class ActionRuntime {
	private constructor() {}

	/**
	 * The composed default: the runner services, the platform, an HTTP client
	 * and the workflow-command `Logger`.
	 *
	 * @remarks
	 * The platform is `NodeServices.layer` plus Node's `Digest`, `Mac`,
	 * `SecureRandom` and `Signature` crypto layers (`NodeCrypto.layerDigest`,
	 * `NodeCrypto.layerMac`, `NodeCrypto.layerSecureRandom` and
	 * `NodeCrypto.layerSignature`), which `NodeServices.layer` does not carry;
	 * `S3BlobStore.layer` takes its digests and HMACs from them, and
	 * `GitHubApp.layer` signs its app JWT with `Signature`.
	 *
	 * A bound constant rather than a factory. A layer-returning function mints a
	 * fresh layer per call, and layers memoize by reference — a factory here
	 * would rebuild the environment snapshot for every composition site.
	 */
	static readonly layer: Layer.Layer<ActionServices> = Layer.mergeAll(
		ActionLogger.layer,
		// The named constant, not a second spelling of it: two `Logger.layer([...])`
		// values with the same contents are different layers and memoize separately.
		ActionLogger.layerLogger,
		ActionState.layer,
		// The inputs-first config provider, NOT the record-backed test double
		// (`ActionInput.layer()`, which replaces the environment lookup wholesale
		// and stays exported for resolving inputs from an explicit record in a
		// test). This one changes bare `Config` reads only: a flat name tries the
		// runner's INPUT_ derivation first and then falls back to the ambient
		// lookup unchanged. It is needed because the runner publishes
		// INPUT_<MANGLED>, so a plain-named lookup finds nothing and every bare
		// read would silently fall back to its `withDefault`. A caller-supplied provider in the `layer` option still wins:
		// the extra layer's context merges last in `Action.run`'s composition.
		ActionInput.layerDefault,
	).pipe(
		// `provideMerge` rather than a flat `mergeAll`, and the difference is the
		// whole wiring: `ActionState` needs `ActionOutputs` (it masks before it
		// persists) and `ActionOutputs` needs `ActionEnvironment`. Merged as
		// siblings they would not see each other, and the layer would not build.
		Layer.provideMerge(ActionOutputs.layer),
		Layer.provideMerge(ActionEnvironment.layer),
		Layer.provideMerge(
			Layer.mergeAll(
				NodeServices.layer,
				NodeCrypto.layerDigest,
				NodeCrypto.layerMac,
				NodeCrypto.layerSecureRandom,
				NodeCrypto.layerSignature,
				FetchHttpClient.layer,
			),
		),
	);
}

/**
 * How to run an action.
 *
 * @public
 */
export interface ActionRunOptions<R> {
	/**
	 * Services the program needs beyond {@link ActionServices}.
	 *
	 * @remarks
	 * It may require anything {@link ActionRuntime.layer} provides — which is
	 * what makes `{ layer: ActionCache.layer }` compile with no further wiring.
	 *
	 * This is also where an action injects telemetry: a layer that installs a
	 * tracer, and an exporter whose finalizer flushes it, is the application's own
	 * value and goes here. It is built before the program runs and released only
	 * after the program's spans have ended and a failure has been reported (the
	 * `::error::` line and the exit code), so the flush sees every span, and
	 * always before the returned promise resolves. Its finalizers are handed
	 * the run's exit. A failure to build it is reported like any action
	 * failure. A finalizer that fails is reported as one `::warning::` and leaves
	 * the exit code unchanged. A layer that adds
	 * a `Logger` must merge with the existing loggers (`Logger.layer` with
	 * `mergeWithExisting: true`) rather than replace them, or the workflow-command
	 * rendering is lost. Set the trace level with core's `Tracer.MinimumTraceLevel`
	 * in the same layer; `Action.run` leaves it alone.
	 */
	readonly layer?: Layer.Layer<R, never, ActionServices> | undefined;
	/**
	 * Whether step debugging lowers the minimum log level to `Debug`.
	 *
	 * @remarks
	 * Defaults to `true`. With step debugging on (`RUNNER_DEBUG=1`, read through
	 * {@link ActionEnvironmentShape.isDebug}), `Action.run` lowers core's
	 * `References.MinimumLogLevel` — `Info` by default — to `Debug` for the whole
	 * program, so `Effect.logDebug` calls reach the runner as `::debug::` lines
	 * instead of being filtered before any logger sees them. It only ever
	 * **lowers**: a level already at `Debug` or below, from the `layer` option,
	 * is left alone.
	 *
	 * Pass `false` to keep the ambient level regardless of step debugging — an
	 * action whose debug output is too heavy to show even to someone who asked
	 * for it. A program can still provide its own `MinimumLogLevel` either way;
	 * the innermost provision wins.
	 */
	readonly stepDebugLogLevel?: boolean | undefined;
}

/**
 * Lower the minimum log level to `Debug` for the program when the runner has
 * step debugging on — and never raise it.
 */
const withStepDebugLogLevel = <A, E, R>(program: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | ActionEnvironment> =>
	Effect.gen(function* () {
		const env = yield* ActionEnvironment;
		const stepDebug = yield* env.isDebug;
		const minimum = yield* References.MinimumLogLevel;
		return yield* stepDebug && LogLevel.isGreaterThan(minimum, "Debug")
			? Effect.provideService(program, References.MinimumLogLevel, "Debug")
			: program;
	});

/**
 * A readable one-line summary of why an action failed.
 *
 * @remarks
 * `[Tag]: message` because a workflow log is read by a human scanning for the
 * first red line, and every error in this kit carries both. The `_tag` is what
 * makes two failures with the same wording distinguishable, and the `message`
 * getter is what makes the line worth reading.
 *
 * An interruption has neither, and `Cause.pretty` is the honest answer for it.
 *
 * @public
 */
export const describeCause = (cause: Cause.Cause<unknown>): string => {
	const failure = Cause.findErrorOption(cause);
	if (Option.isSome(failure)) {
		return describeError(failure.value);
	}
	const defect = Cause.findDefect(cause);
	if (Result.isSuccess(defect)) {
		return `[defect] ${describeError(defect.success)}`;
	}
	const pretty = Cause.pretty(cause);
	return pretty.trim() === "" ? "the action failed with no diagnostic information" : pretty;
};

/** The `[Tag]: message` half, over anything a failure or a defect can be. */
const describeError = (error: unknown): string => {
	if (typeof error === "object" && error !== null && "_tag" in error) {
		const tagged = error as { readonly _tag: unknown; readonly message?: unknown };
		const detail = typeof tagged.message === "string" && tagged.message !== "" ? `: ${tagged.message}` : "";
		return `[${String(tagged._tag)}]${detail}`;
	}
	return error instanceof Error ? `[${error.name}]: ${error.message}` : `[unknown]: ${String(error)}`;
};

/**
 * The warning text for a run layer whose release failed. Describing the cause runs the failure's own `toString` or
 * `message`, which can throw; a throw falls back to a fixed text, so the warning can never fail the run.
 */
const releaseFailure = (cause: Cause.Cause<unknown>): string => {
	try {
		return `Releasing the run layer failed: ${describeCause(cause)}`;
	} catch {
		return "Releasing the run layer failed, and its cause could not be described";
	}
};

/**
 * The entry point an action's `main`, `pre` and `post` scripts call.
 *
 * @remarks
 * Everything an action entry point does that is not the action: compose the
 * runtime, run the program, render a failure as a `::error::` annotation, and
 * **set the exit code** — which is the piece
 * `ActionOutputs.setFailed` deliberately leaves alone, so an action that
 * reports a failure and then recovers is not doomed by a side effect it cannot
 * undo.
 *
 * It also honours **step debugging**: when the runner sets `RUNNER_DEBUG=1`, it
 * lowers core's `References.MinimumLogLevel` from its `Info` default to
 * `Debug`, so `Effect.logDebug` anywhere in the program — or in any
 * `@effected` library it calls — reaches the runner as a `::debug::` line
 * rather than being filtered before a logger sees it. It only ever lowers the
 * level, and `{ stepDebugLogLevel: false }` ({@link ActionRunOptions}) opts
 * out.
 *
 * Two things it deliberately does **not** do:
 *
 * - **It does not wrap the program in a log buffer.** A buffer that swallowed
 *   the transcript on an unhandled defect would leave a run that failed and
 *   printed nothing. `ActionLogger.step` is opt-in and writes its result line on
 *   every exit path including a defect, so the holding is where the caller can
 *   see it.
 * - **It does not throw.** The returned promise always resolves; the failure is
 *   in `process.exitCode`, which is what the runner reads. An action entry
 *   point that rejected would produce an unhandled rejection *and* a failed
 *   step, and only the first would be legible.
 *
 * The rendering depth is deliberate too: one `::error::` line carrying
 * `[Tag]: message`, and the fiddly diagnostics — the full `Cause.pretty` render
 * with its span trace and stack — behind `::debug::`, which the runner shows
 * only when someone turns step debugging on. No JS stack is spliced into the
 * visible error, because in a bundled action it points at one line of
 * `dist/main.js`.
 *
 * @example
 * ```ts
 * import { Action, ActionCache } from "@effected/github-actions";
 *
 * await Action.run(program, { layer: ActionCache.layer });
 * ```
 *
 * @public
 */
export class Action {
	private constructor() {}

	/** {@link describeCause}, so an action can render its own failures the same way. */
	// Annotated: `describeCause` stays module-level (exported from the entry point and used by `Action.run`).
	static readonly describeCause: (cause: Cause.Cause<unknown>) => string = describeCause;

	/**
	 * Run an action program to completion.
	 *
	 * @remarks
	 * Never rejects: the promise resolves whether the program succeeded or not,
	 * so read `process.exitCode` for the verdict. Requirements beyond
	 * {@link ActionServices} come from `options.layer`.
	 */
	static readonly run = <E, R = never>(
		program: Effect.Effect<void, E, ActionServices | R>,
		options: ActionRunOptions<R> = {},
	): Promise<void> => {
		const extra = options.layer;
		const composed =
			extra === undefined
				? ActionRuntime.layer
				: // Both halves name the same layer value, so the build memoizes it and
					// the environment snapshot is taken once rather than twice.
					Layer.mergeAll(ActionRuntime.layer, Layer.provide(extra, ActionRuntime.layer));

		// Inside the provided context, so the level read is the one the composed
		// runtime — including a caller's `layer` — actually installed.
		const leveled = options.stepDebugLogLevel === false ? program : withStepDebugLogLevel(program);

		// The layer's scope is held open by hand rather than closed by
		// `Effect.provide`, because a caller's `layer` is where telemetry is
		// injected and its finalizer is an exporter's flush. That flush must run
		// after the program's spans have ended AND after the failure is reported
		// (the `::error::` line and the exit code), so the report is written inside
		// the scope and the scope closes last, handed the exit of the build and the
		// program so a finalizer that branches on it still sees the failure. A
		// finalizer that fails is reported as one `::warning::` and nothing more:
		// it must not turn a successful action into a failed one.
		const runnable = Effect.acquireUseRelease(
			Scope.make(),
			(scope) =>
				Layer.buildWithScope(composed as Layer.Layer<ActionServices | R>, scope).pipe(
					Effect.flatMap((context) => Effect.provideContext(leveled, context)),
					Effect.exit,
					Effect.flatMap((exit) =>
						(Exit.isSuccess(exit)
							? Effect.void
							: Effect.sync(() => {
									// Written with the workflow-command renderer rather than through
									// the `Logger`, because this runs after the program — and after
									// whatever went wrong with it.
									const detail = Cause.pretty(exit.cause);
									if (detail.trim() !== "") {
										console.log(WorkflowCommand.render("debug", {}, detail));
									}
									console.log(WorkflowCommand.render("error", {}, `Action failed: ${describeCause(exit.cause)}`));
									process.exitCode = 1;
								})
						).pipe(Effect.as(exit)),
					),
				),
			(scope, ran) =>
				Scope.close(scope, Exit.isSuccess(ran) ? ran.value : ran).pipe(
					Effect.exit,
					Effect.flatMap((closed) =>
						Exit.isFailure(closed) && !Cause.hasInterruptsOnly(closed.cause)
							? Effect.sync(() => {
									console.log(WorkflowCommand.render("warning", {}, releaseFailure(closed.cause)));
								})
							: Effect.void,
					),
				),
		);

		return Effect.runPromise(Effect.asVoid(runnable)).catch(() => {
			// The last resort. If rendering the failure itself failed, the step must
			// still fail: a green step for a crashed action is the worst outcome
			// available here.
			process.exitCode = 1;
		});
	};
}
