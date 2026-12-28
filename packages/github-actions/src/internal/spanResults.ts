import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Tracer from "effect/Tracer";

/**
 * `layer` with the tracer it installs, if any, handed no live value in the exit a span ends with. A success holds
 * nothing, and a failure holds each error's name, message, stack trace and `reason` tag in place of the error itself. A
 * span ends with its effect's exit, so a tracer that records exits would keep a token, a file's text, or the live
 * request of core's HTTP client span, whose `authorization` header is the credential, on a success and a failure alike.
 *
 * `@effected/kit`'s `TelemetryRedaction.withoutValues` is the same rule for the other carriers. It is written again
 * here because this package takes no edge to `@effected/kit`, and the root `__test__/span-results-copies.test.ts` runs
 * both over the same exits and fails when they differ.
 */
export const withoutSpanValues = <ROut, E, RIn>(layer: Layer.Layer<ROut, E, RIn>): Layer.Layer<ROut, E, RIn> =>
	Layer.flatMap(layer, (context) =>
		Layer.succeedContext(
			context.mapUnsafe.has(Tracer.Tracer.key)
				? Context.add(context, Tracer.Tracer, withoutValues(Context.get(context, Tracer.Tracer)))
				: context,
		),
	);

/** Set by `@effected/kit`'s `TelemetryRedaction` on a tracer that already redacts, which must read the live error. */
const REDACTS = Symbol.for("@effected/kit/TelemetryRedaction/redacts");

const withoutValues = (inner: Tracer.Tracer): Tracer.Tracer =>
	REDACTS in inner
		? inner
		: Tracer.make({
				span(options) {
					const span = inner.span(options);
					// Only `end` is replaced, on the inner tracer's own span: a wrapper would be a second identity for its ids,
					// attributes and children.
					const end = span.end;
					span.end = (endTime, exit) => end.call(span, endTime, textExit(exit));
					return span;
				},
				...(inner.context === undefined
					? {}
					: {
							context: (primitive, fiber) => (inner.context as NonNullable<Tracer.Tracer["context"]>)(primitive, fiber),
						}),
			});

const textExit = (exit: Exit.Exit<unknown, unknown>): Exit.Exit<unknown, unknown> => {
	if (Exit.isSuccess(exit)) return Exit.void;
	if (!exit.cause.reasons.some((reason) => !Cause.isInterruptReason(reason))) return exit;
	// The call core's OTLP tracer makes: one error per `Fail` or `Die` reason, in order.
	const errors = prettyErrors(exit.cause);
	let next = 0;
	return Exit.failCause(
		Cause.fromReasons(
			exit.cause.reasons.map((reason) => {
				if (Cause.isInterruptReason(reason)) return reason;
				const value = standIn(errors[next++]);
				return Cause.isFailReason(reason) ? Cause.makeFailReason(value) : Cause.makeDieReason(value);
			}),
		),
	);
};

const prettyErrors = (cause: Cause.Cause<unknown>): ReadonlyArray<Error> => {
	try {
		return Cause.prettyErrors(cause, { includeCauseInStack: true });
	} catch {
		// Reading an error ran a getter that threw.
		return [];
	}
};

/** The text of an error and the tag of its `reason`, which core's exporters send as `effect.error.reason`. */
const standIn = (error: Error | undefined) => {
	const name = error?.name ?? "Error";
	const message = error?.message ?? "";
	const reason = reasonTag(error);
	return {
		name,
		message,
		stack: error?.stack ?? `${name}: ${message}`,
		...(reason === undefined ? {} : { reason: { _tag: reason } }),
	};
};

const reasonTag = (error: Error | undefined): string | undefined => {
	try {
		const tag = (error as { readonly reason?: { readonly _tag?: unknown } } | undefined)?.reason?._tag;
		return typeof tag === "string" ? tag : undefined;
	} catch {
		return undefined;
	}
};
