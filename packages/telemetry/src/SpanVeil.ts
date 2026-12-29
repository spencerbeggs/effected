import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";

// A span ends with the exit of the effect it wraps, and a tracer may inspect or serialize that exit object, not only
// render its message. So a veiled span never wraps the real result: `veil`, applied inside the span, swaps the success
// value for an empty token and each failure for a stand-in that carries nothing secret, and `unveil`, applied outside
// it, swaps them back. The real values wait in a module-private `WeakMap` keyed by the token or stand-in, which nothing
// reachable from the exit points to, so no inspection, serialization or walk of the exit can reach them.
//
// Both sides map the whole cause, not only its typed failures: a failure core elected to a defect (a finalizer died
// beside it) is a `Die` reason holding the very error, and a veil that mapped `Fail`s alone would hand it to the span
// whole. Each reason keeps its kind and its annotations (stack frames and span, which the runtime writes and the
// effect never does), so the caller's cause reads as it did.
//
// The veil maps in an uninterruptible region (`catchCauseAlways`), and the unveil does not. Core runs no recovery
// handler of an interruptible region once an interruption is pending: it pops every failure continuation, drops the
// `Fail` reasons, keeps the `Die` reasons and adds the interruption. So with a finalizer dying while the effect's scope
// closes and an interruption pending, a plain `catchCause` veil would be skipped and the span would end with the real
// defect. The veil always runs; the unveil is skipped under that coincidence, and then the caller receives the
// stand-in, never what it stands for. That is the safe direction: a skipped unveil withholds, a skipped veil leaks.

/** Real values by the token or stand-in that took their place in a span's exit. */
const held = new WeakMap<object, unknown>();

/** The success value a span ends with: no fields, so it renders as `Withheld {}` and serializes as `{}`. */
class Withheld {}

/** The real value `value` stands in for, or `value` itself. */
const reveal = (value: unknown): unknown =>
	Predicate.isObjectKeyword(value) && held.has(value) ? held.get(value) : value;

/**
 * `cause` with `f` applied to every `Fail`'s error and every `Die`'s defect, each reason keeping its kind and its
 * annotations; the same cause when `f` changed nothing.
 *
 * @remarks
 * A failure can arrive as a defect: when a finalizer dies while a scope closes, core elects every failure beside it to
 * one. So a mapping that must reach an error wherever it sits covers both. Interruptions pass as they are.
 *
 * @param cause - The cause to map.
 * @param f - Given each error or defect, and `true` for a defect; what it returns takes its place.
 *
 * @public
 */
export const mapCauseValues = <E, E2 = E>(
	cause: Cause.Cause<E>,
	f: (value: unknown, defect: boolean) => unknown,
): Cause.Cause<E2> => {
	let changed = false;
	const reasons = cause.reasons.map((reason): Cause.Reason<unknown> => {
		if (Cause.isFailReason(reason)) {
			const next = f(reason.error, false);
			if (next === reason.error) return reason;
			changed = true;
			return Cause.makeFailReason(next).annotate(Cause.reasonAnnotations(reason));
		}
		if (Cause.isDieReason(reason)) {
			const next = f(reason.defect, true);
			if (next === reason.defect) return reason;
			changed = true;
			return Cause.makeDieReason(next).annotate(Cause.reasonAnnotations(reason));
		}
		return reason;
	});
	return (changed ? Cause.fromReasons(reasons) : cause) as Cause.Cause<E2>;
};

/**
 * `Effect.catchCause` whose handler runs even when an interruption of the fiber is pending.
 *
 * @remarks
 * `self` runs interruptible, as it would unwrapped; only `f` runs in the uninterruptible region. Core pops the failure
 * continuations of an interruptible region once an interruption is pending, and stops at the edge of an
 * uninterruptible one, so the handler here is always reached: it sees the cause with the interruption added, and the
 * fiber still ends interrupted whatever it returns. Nothing can interrupt `f`, so it must be quick.
 *
 * @param self - The effect whose failures `f` handles.
 * @param f - The handler, given the whole cause; what it returns takes the place of the failure.
 *
 * @public
 */
export const catchCauseAlways = <A, E, R, B, E2, R2>(
	self: Effect.Effect<A, E, R>,
	f: (cause: Cause.Cause<E>) => Effect.Effect<B, E2, R2>,
): Effect.Effect<A | B, E2, R | R2> => Effect.uninterruptibleMask((restore) => Effect.catchCause(restore(self), f));

/**
 * Applied inside a span: the success value becomes an empty token, and each failure and defect becomes what `standIn`
 * returns for it, so the span's exit holds neither.
 *
 * @remarks
 * A span ends with the exit of the effect it wraps, and a tracer may render, serialize or walk that exit. Pass this as
 * the last argument of `Effect.fn`, or pipe it before `Effect.withSpan`, and always pair it with {@link unveil} or
 * {@link unveiled} outside the span, from the same copy of this package. The span still covers the whole run and still
 * ends as a failure when the run fails. To drop the success alone, use {@link SpanSeal.seal}, which needs no pair.
 *
 * `standIn` returns the error a tracer may see: the same class and tag without the fields that hold a secret. It is
 * given every typed failure and every defect, so make it recognise a raw error as well as your own. Return the
 * argument unchanged for a value that holds nothing secret; a value that is not an object also stays. An interruption
 * passes untouched. The types are kept, because the values are swapped back before anything outside the span sees
 * them.
 *
 * It runs even when an interruption of the fiber is pending.
 *
 * @example
 * ```ts
 * import * as SpanVeil from "@effected/telemetry/SpanVeil";
 * import { Effect, Schema } from "effect";
 *
 * class ReplyError extends Schema.TaggedError<ReplyError>()("ReplyError", {
 *   status: Schema.Number,
 *   body: Schema.optionalKey(Schema.String),
 * }) {}
 *
 * const withoutBody = (error: unknown): unknown =>
 *   error instanceof ReplyError ? ReplyError.make({ status: error.status }) : error;
 *
 * // The tracer sees an empty success, or a ReplyError with no body. The caller sees the real one.
 * const exchange = SpanVeil.unveiled(
 *   Effect.fn("Session.exchange")(function* (code: string) {
 *     if (code === "") return yield* ReplyError.make({ status: 400, body: "the code was empty" });
 *     return { token: `token for ${code}` };
 *   }, SpanVeil.veil(withoutBody)),
 * );
 * ```
 *
 * @param standIn - What the span may see in place of each error and defect.
 *
 * @public
 */
export const veil = (
	standIn: (error: unknown) => unknown,
): (<A, E, R>(self: Effect.Effect<A, E, R>, ...args: ReadonlyArray<unknown>) => Effect.Effect<A, E, R>) => {
	const hide = (value: unknown): unknown => {
		const replacement = standIn(value);
		if (replacement === value || !Predicate.isObjectKeyword(replacement)) return value;
		held.set(replacement, value);
		return replacement;
	};
	// The rest parameter is `Effect.fn`'s: it hands each pipeable the function's arguments, and declaring them keeps
	// the parameters of a traced function whose parameters are all optional.
	return <A, E, R>(self: Effect.Effect<A, E, R>, ..._args: ReadonlyArray<unknown>): Effect.Effect<A, E, R> =>
		catchCauseAlways(
			Effect.map(self, (value) => {
				const token = new Withheld();
				held.set(token, value);
				return token as A;
			}),
			(cause) => Effect.failCause(mapCauseValues<E>(cause, hide)),
		);
};

/**
 * Applied outside a span: the real success value, failures and defects back in place of the {@link veil}ed ones.
 *
 * @remarks
 * When a failure surfaces while an interruption of the fiber is pending, the swap is skipped and the caller keeps the
 * stand-ins, so what the veil withholds stays withheld.
 *
 * @public
 */
export const unveil = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
	Effect.catchCause(
		Effect.map(self, (value) => reveal(value) as A),
		(cause) => Effect.failCause(mapCauseValues<E>(cause, reveal)),
	);

/**
 * `f` with {@link unveil} applied to every effect it returns: the outside of an `Effect.fn` whose inside
 * {@link veil}s.
 *
 * @public
 */
export const unveiled =
	<Args extends ReadonlyArray<unknown>, A, E, R>(
		f: (...args: Args) => Effect.Effect<A, E, R>,
	): ((...args: Args) => Effect.Effect<A, E, R>) =>
	(...args) =>
		unveil(f(...args));
