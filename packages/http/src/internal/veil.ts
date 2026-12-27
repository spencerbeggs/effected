import { Cause, Effect } from "effect";

/**
 * Keeps what a child printed out of the spans this package opens.
 *
 * @remarks
 * A span ends with the exit of the effect it wraps, and a tracer may inspect or serialize that exit object, not only
 * render its message. So a span here never wraps a member's real result: {@link veil}, applied inside the span, swaps
 * the success value for an empty {@link Withheld} token and each failure for a stand-in that carries no output, and
 * {@link unveil}, applied outside it, swaps them back. The real values wait in a module-private `WeakMap` keyed by the
 * token or stand-in, which nothing reachable from the exit points to, so no inspection, serialization or walk of the
 * exit can reach them. The span still covers the whole run and still ends as a failure when the run fails.
 *
 * Both sides map the whole cause, not only its typed failures: a failure core elected to a defect (a finalizer died
 * beside it) is a `Die` reason holding the very error, and a veil that mapped `Fail`s alone would hand it to the span
 * whole. So every `Fail`'s error and every `Die`'s defect goes through the stand-in, and each reason keeps its kind
 * and its annotations (stack frames and span, which the runtime writes and the run never does), so the caller's cause
 * reads as it did. A defect the stand-in does not recognise passes as it is, and an interruption carries no value.
 *
 * The veil maps in an uninterruptible region ({@link catchCauseAlways}), and the unveil does not. Core runs no recovery
 * handler of an interruptible region once an interruption is pending: it pops every failure continuation, drops the
 * `Fail` reasons, keeps the `Die` reasons and adds the interruption. So with a finalizer dying while the run's scope
 * closes and an interruption pending, a plain `catchCause` veil would be skipped and the span would end with the real
 * defect. The veil always runs; the unveil is skipped under that coincidence, and then the caller receives the
 * stand-in, never the output. That is the safe direction: a skipped unveil withholds, a skipped veil would leak.
 */

/** Real values by the token or stand-in that took their place in a span's exit. */
const held = new WeakMap<object, unknown>();

/** The success value a span ends with: no fields, so it renders as `Withheld {}` and serializes as `{}`. */
class Withheld {}

const isObject = (value: unknown): value is object =>
	(typeof value === "object" && value !== null) || typeof value === "function";

/** The real value `value` stands in for, or `value` itself. */
const reveal = (value: unknown): unknown => (isObject(value) && held.has(value) ? held.get(value) : value);

/**
 * `cause` with `f` applied to every `Fail`'s error and every `Die`'s defect (`defect` says which), each reason keeping
 * its kind and its annotations; the same cause when `f` changed nothing. Interruptions pass as they are.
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
 * `Effect.catchCause` whose handler runs even when an interruption of the fiber is pending. The public form is
 * `OutputVeil.catchCauseAlways`.
 *
 * @remarks
 * `self` runs interruptible, as it would unwrapped; only `f` runs in the uninterruptible region. Core pops the failure
 * continuations of an interruptible region once an interruption is pending, and stops at the edge of an
 * uninterruptible one, so the handler here is always reached: it sees the cause with the interruption added, and the
 * fiber still ends interrupted whatever it returns. Nothing can interrupt `f`, so it must be quick.
 */
export const catchCauseAlways = <A, E, R, B, E2, R2>(
	self: Effect.Effect<A, E, R>,
	f: (cause: Cause.Cause<E>) => Effect.Effect<B, E2, R2>,
): Effect.Effect<A | B, E2, R | R2> => Effect.uninterruptibleMask((restore) => Effect.catchCause(restore(self), f));

/**
 * Inside a span: the success value becomes a {@link Withheld} token, and each failure and defect `standIn` returns a
 * different object for becomes that object.
 *
 * @remarks
 * `standIn` returns its argument unchanged for a value that holds no output. The types are kept: the values are
 * swapped back by {@link unveil} before anything outside the span sees them.
 */
export const veil = (standIn: (error: unknown) => unknown) => {
	const hide = (value: unknown): unknown => {
		const replacement = standIn(value);
		if (replacement === value || !isObject(replacement)) return value;
		held.set(replacement, value);
		return replacement;
	};
	return <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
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
 * Outside the span: the real success value, failures and defects back in place of the {@link veil}ed ones.
 *
 * @remarks
 * An ordinary `catchCause` on purpose: under a pending interruption it is skipped and the caller keeps the stand-ins.
 */
export const unveil = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
	Effect.catchCause(
		Effect.map(self, (value) => reveal(value) as A),
		(cause) => Effect.failCause(mapCauseValues<E>(cause, reveal)),
	);

/** `f` with {@link unveil} applied to every effect it returns: the outside of a span whose inside {@link veil}s. */
export const unveiled =
	<Args extends ReadonlyArray<unknown>, A, E, R>(
		f: (...args: Args) => Effect.Effect<A, E, R>,
	): ((...args: Args) => Effect.Effect<A, E, R>) =>
	(...args) =>
		unveil(f(...args));
