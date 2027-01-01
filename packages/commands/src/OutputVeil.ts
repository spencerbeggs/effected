import * as SpanVeil from "@effected/telemetry/SpanVeil";
import type * as Cause from "effect/Cause";
import type * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import { commandStandIn } from "./internal/commandError.js";

/**
 * Keeps what a child printed out of a span that encloses a {@link Run} call, while the caller still receives it.
 *
 * @remarks
 * A span ends with the exit of the effect it wraps, and a tracer may render, serialize or walk that exit object. Every
 * `effected.commands.*` span already ends with a stand-in, but a span of your own that encloses a `Run` call ends with
 * whatever your code made of the run: a value holding its `stdout`, or an error carrying the
 * {@link CommandFailedError} as its `cause`, an `output` field, or a message built with `messageWithOutput()`.
 *
 * Apply {@link OutputVeil.veil} inside the span and {@link OutputVeil.unveil} outside it. Inside, the success value
 * becomes an empty token and each failure becomes what `standIn` returns for it; outside, both are swapped back, so the
 * caller's value and error are the very objects the code produced, stack frames included. The real values wait in a
 * module-private `WeakMap` keyed by the token or stand-in, which nothing reachable from the span's exit points to. The
 * span still covers the whole run and still ends as a failure when the run fails.
 *
 * `standIn` returns the error a tracer may see: the same class and tag with every output-bearing field dropped, or the
 * error itself when it holds no output. {@link OutputVeil.commandStandIn} is that for the two command errors, and the
 * piece to reuse on your own error's `cause`.
 *
 * The veil is total over the cause: `standIn` is applied to every typed failure and every defect, and each reason keeps
 * its kind and annotations. That matters because a failure can arrive as a defect. When a finalizer dies while a scope
 * closes, core elects every failure beside it to a defect, so a command error your code meant to catch reaches the span
 * as a `Die` holding the very error, output and all. An `Effect.catch`, `Effect.catchTag` or `Effect.mapError` between
 * that failure and the veil never sees it, so your own error is never built and its stand-in never applies. Make
 * `standIn` recognise the raw value as well as your own error (fall back to {@link OutputVeil.commandStandIn} rather
 * than returning the value), or, where you hold a whole cause, swap every command error in it at once with
 * {@link OutputVeil.commandStandInCause}. A defect `standIn` does not recognise passes as it is: the veil cannot know
 * what an arbitrary defect holds, and a foreign defect is the platform's or your own. An interruption carries no value
 * and passes as it is.
 *
 * The veil maps in an uninterruptible region, so it runs even when an interruption of the fiber is pending; the unveil
 * does not. Core runs no recovery handler of an interruptible region once an interruption is pending: it skips every
 * `Effect.catch`, `Effect.catchCause` and `Effect.mapError` there, drops the `Fail` reasons, keeps the `Die` reasons and
 * adds the interruption. So when a finalizer dies as the run's scope closes and the caller is interrupted at that
 * moment, the span ends with `Die(stand-in), Die(finalizer defect), Interrupt`, and the unveil is skipped, so the caller
 * receives the same stand-ins: the output is withheld from both.
 *
 * A `catchCause` of your own is skipped by the same mechanism, so a mapping of the cause that must run whatever happens
 * is {@link OutputVeil.catchCauseAlways}, the only form that replaces the cause. `Effect.onExit` and `Effect.onError`
 * always run too, but they observe: the effect keeps its own cause, and a cause the finalizer fails with is added
 * beside it, so the real error stays. They suit a log line or a record, given the cause through
 * {@link OutputVeil.commandStandInCause} first.
 *
 * When a plain `catchCause` of yours can be skipped depends on what sits between it and the un-veiling. Applied
 * directly to the un-veiled effect, with nothing between them, no interruption is known to skip it while the cause
 * holds the real error: one already pending when the run fails skips the un-veiling too, so the cause holds
 * stand-ins, and one that arrives while the fiber is interruptible replaces the failure in flight with the
 * interruption alone. That is a reading of core and a sweep of interruption points, not a guarantee, so check it
 * against the `effect` you install. With an uninterruptible region between the two (an `Effect.ensuring` or
 * `Effect.onExit` finalizer, a scope closing, a release), an interruption that arrives in that region is pending when
 * the failure leaves it: the handler is skipped and the cause holds the real error, captured streams included.
 *
 * An `Interrupt` reason in the cause you receive therefore does not mean the errors beside it are stand-ins. An
 * interruption that arrives after the un-veiling, while the fiber is finishing, leaves a command error that arrived
 * as a defect in place, with its streams, beside the interruption. Map every cause you record, whether or not it
 * holds an interruption.
 *
 * @example
 * ```ts
 * import { OutputVeil, Run } from "@effected/commands";
 * import { Effect, Schema } from "effect";
 * import { ChildProcess } from "effect/process";
 *
 * class LintError extends Schema.TaggedError<LintError>()("LintError", {
 *   report: Schema.optionalKey(Schema.String),
 *   cause: Schema.optionalKey(Schema.Defect()),
 * }) {}
 *
 * // The tracer sees a LintError with no report and a command error with no output, whether it
 * // arrives inside a LintError or, elected to a defect, on its own.
 * const withoutOutput = (error: unknown): unknown =>
 *   error instanceof LintError
 *     ? LintError.make(error.cause === undefined ? {} : { cause: OutputVeil.commandStandIn(error.cause) })
 *     : OutputVeil.commandStandIn(error);
 *
 * const lint = OutputVeil.unveiled(
 *   Effect.fn("Lint.run")(function* (directory: string) {
 *     const output = yield* Run.collect(ChildProcess.make("biome", ["check", directory])).pipe(
 *       Effect.mapError((cause) => LintError.make({ cause })),
 *     );
 *     if (!output.succeeded) return yield* LintError.make({ report: output.stdout });
 *     return output.stdout;
 *   }, OutputVeil.veil(withoutOutput)),
 * );
 * ```
 *
 * @public
 */
export class OutputVeil {
	private constructor() {}

	/**
	 * Applied inside a span: the success value becomes an empty token and each failure becomes what `standIn` returns
	 * for it, so the span's exit holds neither. Pass it as the last argument of `Effect.fn`, or pipe it before
	 * `Effect.withSpan`, and always pair it with {@link OutputVeil.unveil} outside the span.
	 *
	 * @remarks
	 * The types are kept: the values are swapped back before anything outside the span sees them. `standIn` is applied
	 * to every typed failure and every defect of the cause. A `standIn` that returns its argument, or a value that is
	 * not an object, leaves that failure or defect as it is, and an interruption passes untouched.
	 *
	 * @param standIn - The failure the span may see in place of each error; defaults to
	 * {@link OutputVeil.commandStandIn}.
	 */
	static readonly veil = (
		standIn: (error: unknown) => unknown = commandStandIn,
	): (<A, E, R>(self: Effect.Effect<A, E, R>, ...args: ReadonlyArray<unknown>) => Effect.Effect<A, E, R>) =>
		SpanVeil.veil(standIn);

	/**
	 * Applied outside a span: the real success value, failures and defects back in place of the
	 * {@link OutputVeil.veil}ed ones.
	 */
	static readonly unveil: <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R> = SpanVeil.unveil;

	/**
	 * `f` with {@link OutputVeil.unveil} applied to every effect it returns: the outside of an `Effect.fn` whose inside
	 * {@link OutputVeil.veil}s.
	 */
	static readonly unveiled: <Args extends ReadonlyArray<unknown>, A, E, R>(
		f: (...args: Args) => Effect.Effect<A, E, R>,
	) => (...args: Args) => Effect.Effect<A, E, R> = SpanVeil.unveiled;

	/**
	 * The failure a span may see in place of `error`: for a `CommandFailedError` or `CommandOutputError`, an error of
	 * the same `_tag`, `kind`, command, redacted arguments, exit code and signal, with no captured stream and no `cause`
	 * that could quote one; any other value as it is.
	 *
	 * @remarks
	 * A spawn's `cause` (the platform failure) and an overflow's (the byte limit) hold nothing the child wrote and stay.
	 * Its `message` reads as the original's, which never held output.
	 */
	static readonly commandStandIn: (error: unknown) => unknown = commandStandIn;

	/**
	 * `cause` with every `Fail`'s error and every `Die`'s defect passed through {@link OutputVeil.commandStandIn}: each
	 * command error becomes its output-free stand-in, each reason keeps its kind and its annotations (stack frame and
	 * span), interruptions and every other value pass as they are. The same cause comes back when nothing in it is a
	 * command error.
	 *
	 * @remarks
	 * For a caller that holds a whole cause, in an `Effect.catchCause`, an `Effect.onExit` or an `Exit`, and must hand it
	 * on without the output: a log line, a record of defects, a span of its own that {@link OutputVeil.veil} does not
	 * cover. A command error can arrive as a defect (a finalizer died while the run's scope closed, and core elected it),
	 * so mapping the typed failures alone is not enough, and an `Interrupt` reason in the cause does not mean the errors
	 * beside it are stand-ins already: map it regardless. `Effect.onExit` and `Effect.onError` observe a cause and
	 * cannot replace it, so there the mapped cause goes to the log line or the record while the effect keeps its own.
	 * To replace the cause, map in {@link OutputVeil.catchCauseAlways}, which also runs under a pending interruption,
	 * where a plain `Effect.catchCause` is skipped.
	 *
	 * @example
	 * ```ts
	 * import { OutputVeil, Run } from "@effected/commands";
	 * import { Effect } from "effect";
	 * import { ChildProcess } from "effect/process";
	 *
	 * // The caller keeps the real errors; the log line gets their stand-ins.
	 * const version = Run.collect(ChildProcess.make("tool", ["--version"])).pipe(
	 *   Effect.onError((cause) => Effect.logWarning("tool --version failed", OutputVeil.commandStandInCause(cause))),
	 * );
	 * ```
	 */
	static readonly commandStandInCause: <E>(cause: Cause.Cause<E>) => Cause.Cause<E> = (cause) =>
		SpanVeil.mapCauseValues(cause, commandStandIn);

	/**
	 * `Effect.catchCause` whose handler cannot be skipped: `f` runs with the cause of every failure of `self`, even when
	 * an interruption of the fiber is pending, and what `f` returns replaces that cause.
	 *
	 * @remarks
	 * Core runs no recovery handler of an interruptible region once an interruption of the fiber is pending. When the
	 * failure surfaces it pops every handler up to the edge of the nearest uninterruptible region, drops the `Fail`
	 * reasons, keeps the `Die` reasons and adds the interruption. So a plain `Effect.catchCause` on an interruptible
	 * fiber never sees a failure that surfaces with an interruption pending, such as one raised in a finalizer or as a
	 * scope closes, and the cause it was written to map goes on unmapped. This form installs the handler in an
	 * uninterruptible region, where core stops popping, so the handler is always reached.
	 *
	 * Only the handler is uninterruptible. `self` runs with the interruptibility the caller had, so an interruption
	 * still stops the work as it would without the wrapper. Under an interruption the handler receives the cause with
	 * the interruption in it, or the interruption alone when nothing else failed, and the fiber still ends interrupted
	 * whatever the handler returns: a cause it fails with keeps the `Interrupt` reason beside it, and a value it
	 * succeeds with is discarded. With no interruption it recovers as `Effect.catchCause` does. Nothing can interrupt
	 * `f`, so keep it to a quick mapping.
	 *
	 * `Effect.onExit` and `Effect.onError` are not substitutes: they always run, but the effect keeps its own cause.
	 *
	 * @param self - The effect whose failures `f` handles.
	 * @param f - The handler, given the whole cause; what it returns takes the place of the failure.
	 *
	 * @example
	 * ```ts
	 * import { OutputVeil, Run } from "@effected/commands";
	 * import { Effect } from "effect";
	 * import { ChildProcess } from "effect/process";
	 *
	 * // Whatever fails, and whether or not the caller is being interrupted, the cause that leaves
	 * // holds stand-ins: no command error in it carries what the child printed.
	 * const version = Run.text(ChildProcess.make("tool", ["--version"])).pipe(
	 *   OutputVeil.catchCauseAlways((cause) => Effect.failCause(OutputVeil.commandStandInCause(cause))),
	 * );
	 * ```
	 */
	static readonly catchCauseAlways: {
		<E, B, E2, R2>(
			f: (cause: Cause.Cause<E>) => Effect.Effect<B, E2, R2>,
		): <A, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A | B, E2, R | R2>;
		<A, E, R, B, E2, R2>(
			self: Effect.Effect<A, E, R>,
			f: (cause: Cause.Cause<E>) => Effect.Effect<B, E2, R2>,
		): Effect.Effect<A | B, E2, R | R2>;
	} = dual(2, SpanVeil.catchCauseAlways);
}
