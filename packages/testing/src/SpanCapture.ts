import type { Exit } from "effect";
import { Effect, Option, Tracer } from "effect";

/**
 * One span that ended under {@link SpanCapture.run}.
 *
 * @remarks
 * `parent` is the parent span's name, and `Option.none()` for a root span or an external parent. `sampled` is the
 * decision core computed before the tracer was asked for the span, so it reflects `Tracer.MinimumTraceLevel`. `failed`
 * is true when the span's exit is a failure of any kind: a typed failure, a defect and an interrupt alike. A span that
 * never ends is not captured.
 */
export interface CapturedSpan {
	readonly name: string;
	readonly parent: Option.Option<string>;
	readonly sampled: boolean;
	readonly attributes: ReadonlyMap<string, unknown>;
	readonly failed: boolean;
}

/** Captures the spans an effect emits, so a test can assert on them. */
export class SpanCapture {
	/** Runs `effect` under a capturing tracer and returns its exit with every span that ended, in end order. */
	static readonly run = <A, E, R>(
		effect: Effect.Effect<A, E, R>,
	): Effect.Effect<{ readonly exit: Exit.Exit<A, E>; readonly spans: ReadonlyArray<CapturedSpan> }, never, R> =>
		Effect.suspend(() => {
			const spans: Array<CapturedSpan> = [];
			const tracer = Tracer.make({
				span: (options) => {
					// `sampled` arrives already computed by core, and the native span carries it through.
					const span = new Tracer.NativeSpan(options);
					const end = span.end.bind(span);
					span.end = (endTime, exit) => {
						end(endTime, exit);
						spans.push({
							name: span.name,
							parent: Option.flatMap(span.parent, (parent) =>
								parent._tag === "Span" ? Option.some(parent.name) : Option.none(),
							),
							sampled: span.sampled,
							attributes: new Map(span.attributes),
							failed: exit._tag === "Failure",
						});
					};
					return span;
				},
			});
			return Effect.exit(effect).pipe(
				Effect.withTracer(tracer),
				Effect.map((exit) => ({ exit, spans })),
			);
		});
}
