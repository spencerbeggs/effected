import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Tracer from "effect/Tracer";
import { Attr } from "./internal/telemetry.js";

/** The spans already sealed, so a span sealed again keeps one replacement of its `end`. */
const sealed = new WeakSet<Tracer.Span>();

/** The kinds of span already reported as refusing a new `end`, by prototype: one warning each, not one a span. */
const reported = new WeakSet<object>();

/**
 * Replaces the span's `end`, and answers whether the span is sealed. Apart from `seal`, so a span a tracer keeps
 * does not keep the effect with it.
 */
const replaceEnd = (span: Tracer.Span): boolean => {
	if (span.status._tag === "Ended" || sealed.has(span)) return true;
	const end = span.end;
	const replacement = (endTime: bigint, exit: Exit.Exit<unknown, unknown>): void =>
		end.call(span, endTime, Exit.isSuccess(exit) ? Exit.void : exit);
	// On the tracer's own span: a wrapper would be a second identity for its ids, attributes and children.
	// `Reflect.set` answers false for an object that refuses it, where an assignment throws; an accessor can accept
	// the write and keep the old method, so the result is read back.
	if (!Reflect.set(span, "end", replacement) || span.end !== replacement) return false;
	sealed.add(span);
	return true;
};

/** Whether this is the first span of its kind to refuse the seal. */
const firstRefusal = (span: Tracer.Span): boolean => {
	const kind: object = Object.getPrototypeOf(span) ?? span;
	if (reported.has(kind)) return false;
	reported.add(kind);
	return true;
};

/**
 * Keeps the success value out of the span an effect runs in: the span ends with an empty success, and the caller still
 * receives the real value.
 *
 * @remarks
 * A span ends with the exit of the effect it wraps, so a tracer that inspects or serializes exits is handed whatever
 * the effect succeeded with. Apply this inside the span, last by convention: as the last argument of `Effect.fn`, or
 * piped before `Effect.withSpan`. A failure, a defect and an interruption reach the span as they are. To hide an error
 * too, use {@link SpanVeil.veil}.
 *
 * It never ends a span. When the effect starts, it replaces the `end` of the current span with one that passes
 * `Exit.void` in place of a success, and whoever opened the span ends it when they would have. The span's timing,
 * status, attributes, events and links do not change, nor do the effect's value, error, requirements or
 * interruptibility.
 *
 * Nothing inside a span can tell whether its own site opened that span. Applied where no span was opened, such as
 * after a bare `Effect.fn(body)` or in the body of `Effect.useSpan`, it seals the span that encloses the site, which
 * then ends on time without its own success value. With no current span, a parent from another process, tracing
 * disabled or a span that has already ended, it does nothing.
 *
 * As a pipeable of `Effect.fn` it accepts and ignores the traced function's arguments, so a function whose parameters
 * are all optional keeps them.
 *
 * It covers the one span: a span that encloses this one ends with a value of its own, and needs its own seal. A span
 * object that refuses a new `end`, such as a frozen one, is left as it is, and its success value reaches the tracer:
 * the first span of each such kind logs one warning naming the span, so the gap is seen. Veil such a site, or strip
 * the value in the tracer.
 *
 * @example
 * ```ts
 * import * as SpanSeal from "@effected/telemetry/SpanSeal";
 * import { Effect } from "effect";
 *
 * const mintToken = Effect.fn("Tokens.mint")(function* (subject: string) {
 *   yield* Effect.annotateCurrentSpan("tokens.kind", "session");
 *   return { subject, token: "a value no tracer should see" };
 * }, SpanSeal.seal);
 *
 * const readToken = Effect.succeed("another one").pipe(SpanSeal.seal, Effect.withSpan("Tokens.read"));
 * ```
 *
 * @public
 */
export const seal = <A, E, R>(
	self: Effect.Effect<A, E, R>,
	// `Effect.fn` hands each pipeable the function's arguments after the effect. Declaring them keeps the traced
	// function's parameters: against a pipeable of one parameter, a body whose parameters are all optional is
	// inferred as taking none.
	..._args: ReadonlyArray<unknown>
): Effect.Effect<A, E, R> =>
	Effect.withFiber((fiber) => {
		const span = Context.getOrUndefined(fiber.context, Tracer.ParentSpan);
		if (span?._tag !== "Span" || replaceEnd(span) || !firstRefusal(span)) return self;
		return Effect.andThen(
			Effect.logWarning(
				"A span could not be sealed: this tracer's spans refuse a replaced end, so success values reach it",
			).pipe(Effect.annotateLogs(Attr.span, span.name)),
			self,
		);
	});
