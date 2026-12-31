import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as WorkflowCommand from "@effected/github-commands/WorkflowCommand";
import * as Cause from "effect/Cause";
import type { Digest, Mac, SecureRandom, Signature } from "effect/crypto";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type { HttpClient } from "effect/http";
import { FetchHttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as LogLevel from "effect/LogLevel";
import * as Option from "effect/Option";
import * as References from "effect/References";
import * as Result from "effect/Result";
import * as Scope from "effect/Scope";
import { ActionEnvironment } from "./ActionEnvironment.js";
import { ActionInput } from "./ActionInput.js";
import { ActionLogger } from "./ActionLogger.js";
import { ActionOutputs } from "./ActionOutputs.js";
import { ActionState } from "./ActionState.js";
import { withoutSpanValues } from "./internal/spanResults.js";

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
	 *
	 * A tracer the layer installs is handed no live value in the exit a span ends
	 * with, whichever library opened the span: a success is empty, and a failure
	 * holds each error's name, message, stack trace and `reason` tag in place of the
	 * error, whose request headers a failed HTTP call would otherwise carry.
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
	/**
	 * Whether `SIGINT` and `SIGTERM` interrupt the program, so its scopes close
	 * and its finalizers run before the process exits.
	 *
	 * @remarks
	 * Defaults to `true`. While the program runs, `Action.run` holds a listener
	 * for both signals. The first one interrupts the program: every scope it
	 * opened closes, so a child process spawned through core's
	 * `ChildProcessSpawner` is terminated and a credential cleanup held in a
	 * scope runs, and then the run layer is released. A later signal does not
	 * restart or abandon that interruption; it only logs that the finalizers are
	 * still running. Both listeners are removed when the run ends, on every
	 * path, so a signal that arrives after the program has finished meets
	 * Node's default disposition again.
	 *
	 * A run interrupted by a signal sets `process.exitCode` to `128` plus the
	 * signal's number: `130` for `SIGINT`, `143` for `SIGTERM`, keyed on the
	 * first signal received. An interruption and nothing else is logged as one
	 * plain line, not an `::error::` annotation, because the runner reports the
	 * cancellation itself; a signalled run that also failed for another reason
	 * gets the usual `::error::` line and still exits with the signal's code. A
	 * signal that arrives inside an uninterruptible region takes effect when the
	 * region ends; one that arrives after the program has succeeded, while the
	 * run layer is being released, leaves the success alone. A pre, main and
	 * post entry are treated alike: `Action.run` does not know which one it is
	 * running.
	 *
	 * When a job is cancelled the runner sends `SIGINT`, then `SIGTERM` about
	 * 7.5 seconds later, then kills the process tree about 2.5 seconds after
	 * that. A finalizer has that window and no more, so keep cleanup short.
	 *
	 * Pass `false` to leave both signals to Node's default disposition, which
	 * ends the process at once with no finalizer run.
	 */
	readonly interruptOnSignal?: boolean | undefined;
}

/** The signals `Action.run` interrupts the program on, each with the `128 + n` exit code it leaves. */
const SIGNAL_EXIT_CODES = { SIGINT: 130, SIGTERM: 143 } as const;

/** One of the signals in {@link SIGNAL_EXIT_CODES}. */
type HandledSignal = keyof typeof SIGNAL_EXIT_CODES;

/** The exit code of a run that did not succeed: `1`, or the signal's code when a signal interrupted it. */
const exitCodeFor = (received: HandledSignal | undefined): number =>
	received === undefined ? 1 : SIGNAL_EXIT_CODES[received];

/**
 * Listen for `SIGINT` and `SIGTERM`, handing each one to `onSignal`, and return the function that removes both
 * listeners.
 */
const listenForSignals = (onSignal: (signal: HandledSignal) => void): (() => void) => {
	const listener = (signal: NodeJS.Signals): void => {
		onSignal(signal === "SIGTERM" ? "SIGTERM" : "SIGINT");
	};
	process.on("SIGINT", listener);
	process.on("SIGTERM", listener);
	return () => {
		process.removeListener("SIGINT", listener);
		process.removeListener("SIGTERM", listener);
	};
};

/** The level step debugging runs a program at: `Action.layerStepDebug`, and what `Action.run` provides. */
const layerStepDebug: Layer.Layer<never> = Layer.succeed(References.MinimumLogLevel, "Debug");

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
			? Effect.provide(program, layerStepDebug)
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
 * It handles **cancellation**: while the program runs, the first `SIGINT` or
 * `SIGTERM` interrupts it, so its scopes close and its finalizers run, and the
 * run then exits with `130` or `143`. A second signal does not restart the
 * interruption. The listeners are removed when the run ends, and
 * `{ interruptOnSignal: false }` ({@link ActionRunOptions}) leaves both signals
 * to Node's default, which kills the process with no finalizer run.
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
	 * The minimum log level {@link Action.run} provides under step debugging,
	 * as a layer: core's `References.MinimumLogLevel` at `Debug`.
	 *
	 * @remarks
	 * The very value `Action.run` provides when the runner sets
	 * `RUNNER_DEBUG=1`, so a suite that drives a program directly rather than
	 * through `Action.run` runs it "as under step debugging" with the kit's own
	 * wiring instead of a second spelling of it. It sets the level and nothing
	 * else: it does not read `RUNNER_DEBUG`, and it lowers or raises whatever
	 * level it is provided over. `Action.run`'s own provision is conditional on
	 * top of it: only with step debugging on, only when the ambient level is
	 * above `Debug`, and not at all under `{ stepDebugLogLevel: false }`
	 * ({@link ActionRunOptions}).
	 *
	 * @example
	 * ```ts
	 * import { it } from "@effect/vitest";
	 * import { Action } from "@effected/github-actions";
	 * import { Effect } from "effect";
	 *
	 * declare const program: Effect.Effect<void>;
	 *
	 * // Its `Effect.logDebug` lines reach the loggers, as on a runner with step debugging on.
	 * it.effect("runs under step debugging", () => program.pipe(Effect.provide(Action.layerStepDebug)));
	 * ```
	 */
	// Annotated: `layerStepDebug` stays module-level so `withStepDebugLogLevel`, which `run` calls, provides this value.
	static readonly layerStepDebug: Layer.Layer<never> = layerStepDebug;

	/**
	 * Run an action program to completion.
	 *
	 * @remarks
	 * Never rejects: the promise resolves whether the program succeeded or not,
	 * so read `process.exitCode` for the verdict: unset on success, `1` on a
	 * failure, and `130` or `143` when `SIGINT` or `SIGTERM` interrupted the
	 * program. Requirements beyond {@link ActionServices} come from
	 * `options.layer`.
	 *
	 * **A program whose child processes inherit this process's stdout** (a
	 * command spawned with stdout inherited) cannot rule out a child printing
	 * `::stop-commands::` and never resuming, after which every `::add-mask::`
	 * line prints its secret in clear. Such an action takes its OIDC tokens
	 * from `OidcTokenIssuer.layerUnmasked` rather than `OidcTokenIssuer.layer`,
	 * in the `layer` option here. A child run through `ActionLogger.command`
	 * does not share stdout: its output is piped and every line neutralized, so
	 * it cannot stop the runner parsing.
	 */
	static readonly run = <E, R = never>(
		program: Effect.Effect<void, E, ActionServices | R>,
		options: ActionRunOptions<R> = {},
	): Promise<void> => {
		// A tracer it installs is handed no live value or error in the exit a span ends with.
		const extra = options.layer === undefined ? undefined : withoutSpanValues(options.layer);
		const composed =
			extra === undefined
				? ActionRuntime.layer
				: // Both halves name the same layer value, so the build memoizes it and
					// the environment snapshot is taken once rather than twice.
					Layer.mergeAll(ActionRuntime.layer, Layer.provide(extra, ActionRuntime.layer));

		// Inside the provided context, so the level read is the one the composed
		// runtime — including a caller's `layer` — actually installed.
		const leveled = options.stepDebugLogLevel === false ? program : withStepDebugLogLevel(program);

		// The first signal received, if any: what turns an interruption into a
		// cancellation, and what picks the exit code.
		let received: HandledSignal | undefined;

		// The layer's scope is held open by hand rather than closed by
		// `Effect.provide`, because a caller's `layer` is where telemetry is
		// injected and its finalizer is an exporter's flush. That flush must run
		// after the program's spans have ended AND after the failure is reported
		// (the `::error::` line and the exit code), so the report is written inside
		// the scope and the scope closes last, handed the exit of the build and the
		// program so a finalizer that branches on it still sees the failure. A
		// finalizer that fails is reported as one `::warning::` and nothing more:
		// it must not turn a successful action into a failed one.
		//
		// Only the build and the program are interruptible. A signal interrupts the
		// root fiber, and the report and the release after `restore` must still run
		// once the program has been interrupted, so they run masked.
		const runnable = Effect.uninterruptibleMask((restore) =>
			Effect.gen(function* () {
				const scope = yield* Scope.make();
				const exit = yield* Effect.exit(
					restore(
						Layer.buildWithScope(composed as Layer.Layer<ActionServices | R>, scope).pipe(
							Effect.flatMap((context) => Effect.provideContext(leveled, context)),
						),
					),
				);
				if (Exit.isFailure(exit)) {
					const cause = exit.cause;
					yield* Effect.sync(() => {
						// Written with the workflow-command renderer rather than through
						// the `Logger`, because this runs after the program — and after
						// whatever went wrong with it.
						const detail = Cause.pretty(cause);
						if (detail.trim() !== "") {
							console.log(WorkflowCommand.render("debug", {}, detail));
						}
						if (received !== undefined && Cause.hasInterruptsOnly(cause)) {
							// A cancellation, not a failure: the runner reports the
							// cancellation itself, so this is a plain line, not an annotation.
							console.log(`Action interrupted by ${received}; its finalizers have run.`);
						} else {
							console.log(WorkflowCommand.render("error", {}, `Action failed: ${describeCause(cause)}`));
						}
						process.exitCode = exitCodeFor(received);
					});
				}
				const closed = yield* Effect.exit(Scope.close(scope, exit));
				if (Exit.isFailure(closed) && !Cause.hasInterruptsOnly(closed.cause)) {
					const cause = closed.cause;
					yield* Effect.sync(() => {
						console.log(WorkflowCommand.render("warning", {}, releaseFailure(cause)));
					});
				}
			}),
		);

		// The listeners go in as the root fiber starts, before the first instruction
		// of the program, and come out when it ends, on every path.
		const listening =
			options.interruptOnSignal === false
				? runnable
				: Effect.withFiber((fiber) => {
						const stopListening = listenForSignals((signal) => {
							if (received !== undefined) {
								// The interruption is already under way. Interrupting again adds
								// nothing, and the finalizers it started must be left to finish.
								console.log(`Received ${signal} while the action is still interrupting; waiting for its finalizers.`);
								return;
							}
							received = signal;
							console.log(`Received ${signal}; interrupting the action so its finalizers run.`);
							fiber.interruptUnsafe();
						});
						fiber.addObserver(stopListening);
						return runnable;
					});

		return new Promise<void>((resolve) => {
			Effect.runFork(listening).addObserver((exit) => {
				// Everything in `runnable` but the build and the program is masked, so an
				// interruption here is a signal that arrived after the verdict was
				// written, and it leaves that verdict alone.
				if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
					// The last resort. If rendering the failure itself failed, the step
					// must still fail: a green step for a crashed action is the worst
					// outcome available here.
					process.exitCode = exitCodeFor(received);
				}
				resolve();
			});
		});
	};
}
