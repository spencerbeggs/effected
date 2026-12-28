import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Tracer from "effect/Tracer";
import { walkAncestors } from "./internal/ancestors.js";

/**
 * How a captured span ended, or `"unended"` while it is still open.
 *
 * @remarks
 * `"failure"` is a typed failure, `"defect"` an unexpected error, and `"interrupt"` an interruption with neither. An
 * exit that holds more than one reason reads as the first of failure, defect and interrupt it holds.
 *
 * @public
 */
export type SpanOutcome = "success" | "failure" | "defect" | "interrupt" | "unended";

/**
 * One span a {@link SpanCapture} tracer was asked for, as it stood when it was read.
 *
 * @public
 */
export interface CapturedSpan {
	/** The span's name. */
	readonly name: string;
	/** The span's own id, which tells apart two spans of one name. */
	readonly spanId: string;
	/** The parent span's name, and `Option.none()` for a root span or an external parent. */
	readonly parent: Option.Option<string>;
	/**
	 * The parent span's id, and `Option.none()` for a root span. An external parent, such as one propagated from
	 * another process, has its id here and no name in {@link CapturedSpan.parent}, and no captured span carries it.
	 */
	readonly parentSpanId: Option.Option<string>;
	/**
	 * The span's kind: `"internal"` unless it was started with another, such as `"server"` for a span that answers a
	 * request or `"client"` for one that makes it.
	 */
	readonly kind: Tracer.SpanKind;
	/**
	 * Whether the span is sampled: the decision core made before it asked the tracer for the span, so it reflects
	 * `Tracer.MinimumTraceLevel`, a span's own `level` and an unsampled parent.
	 */
	readonly sampled: boolean;
	/** The span's attributes at the time of the read. */
	readonly attributes: ReadonlyMap<string, unknown>;
	/** How the span ended, or `"unended"` when it has not. A span ended more than once has its first outcome. */
	readonly outcome: SpanOutcome;
	/**
	 * The exit the span ended with, the same object an exporter is given, and `Option.none()` while it is open. A span
	 * ended more than once has its first exit.
	 *
	 * @remarks
	 * It holds the value the span's effect succeeded with or the whole cause it failed with, so a test can prove that a
	 * secret is in neither. Search the whole object, as `util.inspect` with `depth: null` and `showHidden: true` prints
	 * it, since a failure's message can leave out what its fields hold.
	 */
	readonly exit: Option.Option<Exit.Exit<unknown, unknown>>;
	/**
	 * How many times the span was ended. A higher count than `1` is code that ends a span by hand more than it should:
	 * core's own span ignores every end after the first, and another tracer's may export the span again.
	 */
	readonly timesEnded: number;
}

/**
 * What a {@link SpanCapture} answers.
 *
 * @public
 */
export interface SpanCaptureShape {
	/**
	 * Every span started so far, in start order, so a parent comes before its children. Each read is a fresh
	 * snapshot: a span still open reads `"unended"` now and its real outcome on a later read.
	 */
	readonly spans: Effect.Effect<ReadonlyArray<CapturedSpan>>;
	/** The first span started with this name, or `Option.none()` when none was. */
	readonly find: (name: string) => Effect.Effect<Option.Option<CapturedSpan>>;
}

/**
 * Where {@link SpanCapture.ancestors} stops.
 *
 * @public
 */
export interface SpanAncestorsOptions {
	/** Stop at the first ancestor with this name, which is the last span answered. With none, the walk ends at the root. */
	readonly until?: string;
}

/**
 * How a {@link SpanCapture} capture is made.
 *
 * @public
 */
export interface SpanCaptureOptions {
	/**
	 * Runs inside every captured span's `end`, before the capture records that end, so a test can land something, such
	 * as an interruption, at the instant a span ends.
	 *
	 * @remarks
	 * It is given the span as it stood just before this end: `timesEnded` is the count before it, so `0` on a first
	 * end, and there `outcome` is `"unended"` and `exit` is none. It runs on every call to `end`, a second one
	 * included, which then sees `timesEnded` `1` and the first end's outcome. It runs synchronously in the fiber that
	 * ends the span. When it throws, the end is recorded all the same, the count and the outcome as if it had
	 * returned, and the error is thrown on from `end`; under core's own span ending, the program whose span it was
	 * then dies with it.
	 */
	readonly onEnd?: (span: CapturedSpan) => void;
}

const outcomeOf = (span: Tracer.NativeSpan): SpanOutcome => {
	if (span.status._tag !== "Ended") return "unended";
	const exit = span.status.exit;
	if (Exit.isSuccess(exit)) return "success";
	if (Exit.hasFails(exit)) return "failure";
	if (Exit.hasDies(exit)) return "defect";
	return "interrupt";
};

/** Core's span, counting how often it is ended, and running `onEnd` before each end is recorded. */
class CountedSpan extends Tracer.NativeSpan {
	timesEnded = 0;
	onEnd: ((span: CapturedSpan) => void) | undefined;
	override end(endTime: bigint, exit: Exit.Exit<unknown, unknown>): void {
		try {
			this.onEnd?.(snapshot(this));
		} finally {
			this.timesEnded++;
			super.end(endTime, exit);
		}
	}
}

const snapshot = (span: CountedSpan): CapturedSpan => ({
	name: span.name,
	spanId: span.spanId,
	parent: Option.flatMap(span.parent, (parent) => (parent._tag === "Span" ? Option.some(parent.name) : Option.none())),
	parentSpanId: Option.map(span.parent, (parent) => parent.spanId),
	kind: span.kind,
	sampled: span.sampled,
	attributes: new Map(span.attributes),
	outcome: outcomeOf(span),
	exit: span.status._tag === "Ended" ? Option.some(span.status.exit) : Option.none(),
	timesEnded: span.timesEnded,
});

/** One capture: a tracer that keeps every span it is asked for, and the service that reads them. */
const makeCapture = (
	options: SpanCaptureOptions | undefined,
): { readonly tracer: Tracer.Tracer; readonly shape: SpanCaptureShape } => {
	const started: Array<CountedSpan> = [];
	const onEnd = options?.onEnd;
	const tracer = Tracer.make({
		span: (spanOptions) => {
			// `sampled` arrives already decided by core, and the native span carries it through.
			const span = new CountedSpan(spanOptions);
			span.onEnd = onEnd;
			started.push(span);
			return span;
		},
	});
	const spans = Effect.sync(() => started.map(snapshot));
	return {
		tracer,
		shape: {
			spans,
			find: (name) =>
				Effect.sync(() => Option.map(Option.fromUndefinedOr(started.find((span) => span.name === name)), snapshot)),
		},
	};
};

/**
 * Captures the spans a program emits, so a test can assert on their names, kinds, attributes, parents, outcomes and
 * exits. Imported from `@effected/plugin/testing`.
 *
 * @remarks
 * Two forms over one capturing tracer:
 *
 * - {@link SpanCapture.run} wraps one effect and answers its exit with the spans it started.
 * - {@link SpanCapture.layer} installs the tracer for everything it is provided to, and the program reads the spans
 *   through the `SpanCapture` service.
 *
 * A span is recorded when it starts, so one that never ends is still there, with the outcome `"unended"`. A span
 * below `Tracer.MinimumTraceLevel` is recorded too, with `sampled` false: that is the span an exporter would leave
 * out.
 *
 * Both forms replace the tracer for the program under test, so nothing is exported while a capture is installed.
 * This is test tooling: an application installs its tracer at its entry point. It runs on the `effect` the test
 * itself imports, so the spans it sees are the ones that copy of `effect` starts.
 *
 * @example
 * ```ts
 * import { assert, it } from "@effect/vitest";
 * import { SpanCapture } from "@effected/plugin/testing";
 * import { Effect, Option } from "effect";
 *
 * const runJob = Effect.fn("Jobs.run")(function* () {
 *   yield* Effect.annotateCurrentSpan("jobs.count", 2);
 *   yield* Effect.fail("boom").pipe(Effect.withSpan("Jobs.step"));
 * });
 *
 * it.effect("records the job's spans", () =>
 *   Effect.gen(function* () {
 *     const { spans } = yield* SpanCapture.run(runJob());
 *     assert.deepStrictEqual(
 *       spans.map((span) => [span.name, span.outcome]),
 *       [["Jobs.run", "failure"], ["Jobs.step", "failure"]],
 *     );
 *     assert.deepStrictEqual(spans[1]?.parent, Option.some("Jobs.run"));
 *     assert.strictEqual(spans[0]?.attributes.get("jobs.count"), 2);
 *   }),
 * );
 * ```
 *
 * @public
 */
export class SpanCapture extends Context.Service<SpanCapture, SpanCaptureShape>()("@effected/testing/SpanCapture") {
	/**
	 * Runs `effect` under a fresh capturing tracer and answers its exit with every span it started, in start order.
	 *
	 * @remarks
	 * Never fails: the effect's own failure, defect or interruption is the `exit`. The spans are read once the effect
	 * has finished, so a span reads `"unended"` only when nothing ended it, such as one made with `Effect.makeSpan`
	 * and never closed. Each call captures on its own, so two runs in one test never see each other's spans.
	 *
	 * `options.onEnd` runs inside each span's `end`, before the end is recorded ({@link SpanCaptureOptions}). To
	 * interrupt the effect as one of its spans ends, use {@link SpanCapture.runForked}.
	 */
	static readonly run = <A, E, R>(
		effect: Effect.Effect<A, E, R>,
		options?: SpanCaptureOptions,
	): Effect.Effect<{ readonly exit: Exit.Exit<A, E>; readonly spans: ReadonlyArray<CapturedSpan> }, never, R> =>
		Effect.suspend(() => {
			const { tracer, shape } = makeCapture(options);
			return Effect.exit(effect).pipe(
				Effect.withTracer(tracer),
				Effect.flatMap((exit) => Effect.map(shape.spans, (spans) => ({ exit, spans }))),
			);
		});

	/**
	 * {@link SpanCapture.run} with the effect on a fiber of its own, which `onEnd` can interrupt: for a test that lands
	 * an interruption at the instant a span ends.
	 *
	 * @remarks
	 * `onEnd` is {@link SpanCaptureOptions.onEnd} with a second argument, `interrupt`, which asks the forked fiber to
	 * stop and returns at once. The `end` in progress completes and is recorded, and the fiber stops at its next
	 * interruptible step, so an effect with no such step left can still succeed: assert on the `exit` to know the
	 * interruption landed. Calling it after the fiber is done does nothing.
	 *
	 * The answer is `run`'s: `exit` is the forked fiber's own, and it is read once that fiber is done, its finalizers
	 * included. Interrupting the caller interrupts the forked fiber too.
	 *
	 * @example
	 * ```ts
	 * import { assert, it } from "@effect/vitest";
	 * import { SpanCapture } from "@effected/plugin/testing";
	 * import { Effect, Exit } from "effect";
	 *
	 * it.effect("ends the step once when the job is interrupted while it ends", () =>
	 *   Effect.gen(function* () {
	 *     const { exit, spans } = yield* SpanCapture.runForked(
	 *       Effect.void.pipe(Effect.withSpan("Jobs.step"), Effect.withSpan("Jobs.run")),
	 *       { onEnd: (span, interrupt) => (span.name === "Jobs.step" ? interrupt() : undefined) },
	 *     );
	 *     assert.isTrue(Exit.hasInterrupts(exit));
	 *     assert.strictEqual(spans.find((span) => span.name === "Jobs.step")?.timesEnded, 1);
	 *   }),
	 * );
	 * ```
	 *
	 * @param effect - The effect to fork and capture.
	 * @param options - `onEnd`, given each span as it ends and the `interrupt` of the forked fiber.
	 */
	static readonly runForked = <A, E, R>(
		effect: Effect.Effect<A, E, R>,
		options: { readonly onEnd: (span: CapturedSpan, interrupt: () => void) => void },
	): Effect.Effect<{ readonly exit: Exit.Exit<A, E>; readonly spans: ReadonlyArray<CapturedSpan> }, never, R> =>
		Effect.suspend(() => {
			let interrupt = (): void => undefined;
			// The fiber hands itself over before the effect's first span can start.
			const forked = Effect.withFiber<A, E, R>((fiber) => {
				interrupt = () => fiber.interruptUnsafe();
				return effect;
			});
			return SpanCapture.run(
				// A child fiber, so it ends with its caller.
				Effect.flatMap(Effect.forkChild(forked), Fiber.join),
				{ onEnd: (span) => options.onEnd(span, () => interrupt()) },
			);
		});

	/**
	 * The ancestors of `span` among `spans`, nearest first and root last, found by span id.
	 *
	 * @remarks
	 * `spans` is one read of a capture, such as the `spans` of {@link SpanCapture.run}. The walk follows each span's
	 * `parentSpanId` to the span in `spans` that has it, and ends at a span with no parent, at a parent that is not in
	 * `spans` (an external parent, or one from another capture), at the first ancestor named `options.until`, or at a
	 * span it has already passed. It never fails and never includes `span` itself. Spans are matched by id, so two
	 * spans of one name are never confused.
	 *
	 * @example
	 * ```ts
	 * import { assert, it } from "@effect/vitest";
	 * import { SpanCapture } from "@effected/plugin/testing";
	 * import { Effect } from "effect";
	 *
	 * it.effect("runs the step under the call, not the build", () =>
	 *   Effect.gen(function* () {
	 *     const { spans } = yield* SpanCapture.run(
	 *       Effect.void.pipe(Effect.withSpan("Jobs.step"), Effect.withSpan("Jobs.run"), Effect.withSpan("Cli.main")),
	 *     );
	 *     const step = spans.find((span) => span.name === "Jobs.step");
	 *     if (step === undefined) return assert.fail("no Jobs.step span");
	 *     assert.deepStrictEqual(SpanCapture.ancestorNames(spans, step), ["Jobs.run", "Cli.main"]);
	 *     assert.strictEqual(SpanCapture.ancestors(spans, step, { until: "Jobs.run" }).at(-1)?.name, "Jobs.run");
	 *   }),
	 * );
	 * ```
	 */
	static readonly ancestors = (
		spans: ReadonlyArray<CapturedSpan>,
		span: CapturedSpan,
		options?: SpanAncestorsOptions,
	): ReadonlyArray<CapturedSpan> =>
		walkAncestors(spans, span, (candidate) => Option.getOrUndefined(candidate.parentSpanId), options?.until);

	/**
	 * The names of {@link SpanCapture.ancestors}, nearest first and root last, so "this span sits under that one" is
	 * one `assert.include` and "nothing it opened descends from that one" is one `assert.notInclude`.
	 */
	static readonly ancestorNames = (
		spans: ReadonlyArray<CapturedSpan>,
		span: CapturedSpan,
		options?: SpanAncestorsOptions,
	): ReadonlyArray<string> => SpanCapture.ancestors(spans, span, options).map((ancestor) => ancestor.name);

	/**
	 * {@link SpanCapture.layer} with options: `onEnd` runs inside each captured span's `end`, before the end is
	 * recorded ({@link SpanCaptureOptions}).
	 *
	 * @remarks
	 * Each call makes a new layer, and layers are shared by reference, so bind the result to a `const` when more than
	 * one provide must see one capture.
	 */
	static readonly layerWith = (options: SpanCaptureOptions): Layer.Layer<SpanCapture> =>
		Layer.effectContext(
			Effect.sync(() => {
				const { tracer, shape } = makeCapture(options);
				return Context.make(SpanCapture, shape).pipe(Context.add(Tracer.Tracer, tracer));
			}),
		);

	/**
	 * Installs a capturing tracer and provides the `SpanCapture` service that reads it.
	 *
	 * @remarks
	 * The capture lasts as long as the layer: provided to one test with `Effect.provide`, it holds that test's spans;
	 * shared by a suite, it accumulates every test's spans. Read the spans inside the provide, since the service is
	 * out of reach after it.
	 *
	 * @example
	 * ```ts
	 * import { assert, it } from "@effect/vitest";
	 * import { SpanCapture } from "@effected/plugin/testing";
	 * import { Effect, Option } from "effect";
	 *
	 * it.effect("sees a span that is still open", () =>
	 *   Effect.gen(function* () {
	 *     const capture = yield* SpanCapture;
	 *     yield* Effect.gen(function* () {
	 *       const open = yield* capture.find("Jobs.run");
	 *       assert.deepStrictEqual(Option.map(open, (span) => span.outcome), Option.some("unended"));
	 *     }).pipe(Effect.withSpan("Jobs.run"));
	 *     const ended = yield* capture.find("Jobs.run");
	 *     assert.deepStrictEqual(Option.map(ended, (span) => span.outcome), Option.some("success"));
	 *   }).pipe(Effect.provide(SpanCapture.layer)),
	 * );
	 * ```
	 */
	static readonly layer: Layer.Layer<SpanCapture> = SpanCapture.layerWith({});
}
