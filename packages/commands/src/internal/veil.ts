import { Effect } from "effect";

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
 * `Effect.mapError` keeps each failure's annotations (its stack frames), so the caller's cause reads as it did.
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
 * Inside a span: the success value becomes a {@link Withheld} token, and each failure `standIn` returns a different
 * object for becomes that object.
 *
 * @remarks
 * `standIn` returns its argument unchanged for a failure that holds no output. The types are kept: the values are
 * swapped back by {@link unveil} before anything outside the span sees them.
 */
export const veil =
	(standIn: (error: unknown) => unknown) =>
	<A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		self.pipe(
			Effect.map((value) => {
				const token = new Withheld();
				held.set(token, value);
				return token as A;
			}),
			Effect.mapError((error) => {
				const replacement = standIn(error);
				if (replacement === error || !isObject(replacement)) return error;
				held.set(replacement, error);
				return replacement as E;
			}),
		);

/** Outside the span: the real success value and failures back in place of the {@link veil}ed ones. */
export const unveil = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
	self.pipe(
		Effect.map((value) => reveal(value) as A),
		Effect.mapError((error) => reveal(error) as E),
	);

/** `f` with {@link unveil} applied to every effect it returns: the outside of a span whose inside {@link veil}s. */
export const unveiled =
	<Args extends ReadonlyArray<unknown>, A, E, R>(
		f: (...args: Args) => Effect.Effect<A, E, R>,
	): ((...args: Args) => Effect.Effect<A, E, R>) =>
	(...args) =>
		unveil(f(...args));
