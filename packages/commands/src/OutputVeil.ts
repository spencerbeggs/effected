import type { Cause, Effect } from "effect";
import { mapCauseValues, unveil, unveiled, veil } from "./internal/veil.js";
import { commandStandIn } from "./Run.js";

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
 * receives the same stand-ins: the output is withheld from both. A `catchCause` of your own around the call is skipped
 * the same way, so a mapping of the cause that must run whatever happens belongs in `Effect.onExit`, or in the
 * uninterruptible half of `Effect.uninterruptibleMask` with the call restored.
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
	): (<A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>) => veil(standIn);

	/**
	 * Applied outside a span: the real success value, failures and defects back in place of the
	 * {@link OutputVeil.veil}ed ones.
	 */
	static readonly unveil: <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R> = unveil;

	/**
	 * `f` with {@link OutputVeil.unveil} applied to every effect it returns: the outside of an `Effect.fn` whose inside
	 * {@link OutputVeil.veil}s.
	 */
	static readonly unveiled: <Args extends ReadonlyArray<unknown>, A, E, R>(
		f: (...args: Args) => Effect.Effect<A, E, R>,
	) => (...args: Args) => Effect.Effect<A, E, R> = unveiled;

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
	 * so mapping the typed failures alone is not enough. Under a pending interruption a plain `Effect.catchCause` is
	 * skipped; map in `Effect.onExit` when the mapping must run regardless.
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
		mapCauseValues(cause, commandStandIn);
}
