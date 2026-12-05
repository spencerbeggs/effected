import { assert, describe, it } from "@effect/vitest";
import { Effect, Exit, Fiber, Latch, Option, Tracer } from "effect";
import { SpanCapture } from "../src/SpanCapture.js";

describe("SpanCapture.run", () => {
	it.effect("records a nested pair in start order with the parent's name", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.run(
				Effect.succeed(1).pipe(Effect.withSpan("inner"), Effect.withSpan("outer")),
			);
			assert.deepStrictEqual(exit, Exit.succeed(1));
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.parent, span.outcome]),
				[
					["outer", Option.none(), "success"],
					["inner", Option.some("outer"), "success"],
				],
			);
		}),
	);

	it.effect("reads an external parent as no parent", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.void.pipe(Effect.withSpan("child", { parent: Tracer.externalSpan({ spanId: "s", traceId: "t" }) })),
			);
			assert.deepStrictEqual(spans[0]?.parent, Option.none());
		}),
	);

	it.effect("records attributes from the span's options and from an annotation", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.annotateCurrentSpan("late", 1).pipe(Effect.withSpan("annotated", { attributes: { early: "yes" } })),
			);
			assert.deepStrictEqual(
				[...(spans[0]?.attributes ?? [])],
				[
					["early", "yes"],
					["late", 1],
				],
			);
		}),
	);

	it.effect("tells a failure, a defect and an interrupt apart", () =>
		Effect.gen(function* () {
			const outcomeOf = (effect: Effect.Effect<unknown, unknown>) =>
				SpanCapture.run(effect.pipe(Effect.withSpan("s"))).pipe(Effect.map(({ spans }) => spans[0]?.outcome));
			assert.strictEqual(yield* outcomeOf(Effect.void), "success");
			assert.strictEqual(yield* outcomeOf(Effect.fail("boom")), "failure");
			assert.strictEqual(yield* outcomeOf(Effect.die("boom")), "defect");
			assert.strictEqual(yield* outcomeOf(Effect.interrupt), "interrupt");
		}),
	);

	it.effect("returns the effect's own exit and never fails", () =>
		Effect.gen(function* () {
			const failed = yield* SpanCapture.run(Effect.fail("boom"));
			assert.deepStrictEqual(failed.exit, Exit.fail("boom"));
			const died = yield* SpanCapture.run(Effect.die("defect"));
			assert.deepStrictEqual(died.exit, Exit.die("defect"));
		}),
	);

	it.effect("records a span nothing ended as unended", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(Effect.makeSpan("left-open"));
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.outcome]),
				[["left-open", "unended"]],
			);
		}),
	);

	it.effect("reports sampled as core decided it for the minimum trace level", () =>
		Effect.gen(function* () {
			const program = Effect.void.pipe(Effect.withSpan("debug", { level: "Debug" }));
			const byDefault = yield* SpanCapture.run(program);
			assert.isTrue(byDefault.spans[0]?.sampled);
			const filtered = yield* SpanCapture.run(program.pipe(Effect.provideService(Tracer.MinimumTraceLevel, "Info")));
			assert.isFalse(filtered.spans[0]?.sampled);
			assert.strictEqual(filtered.spans[0]?.outcome, "success", "an unsampled span is still captured");
		}),
	);

	it.effect("two runs in one test capture separately", () =>
		Effect.gen(function* () {
			const first = yield* SpanCapture.run(Effect.void.pipe(Effect.withSpan("first")));
			const second = yield* SpanCapture.run(Effect.void.pipe(Effect.withSpan("second")));
			assert.deepStrictEqual(
				first.spans.map((span) => span.name),
				["first"],
			);
			assert.deepStrictEqual(
				second.spans.map((span) => span.name),
				["second"],
			);
		}),
	);
});

describe("SpanCapture.layer", () => {
	it.effect("installs the tracer and reads the spans through the service", () =>
		Effect.gen(function* () {
			const capture = yield* SpanCapture;
			assert.deepStrictEqual(yield* capture.spans, []);
			yield* Effect.fail("boom").pipe(Effect.withSpan("inner"), Effect.withSpan("outer"), Effect.exit);
			assert.deepStrictEqual(
				(yield* capture.spans).map((span) => [span.name, span.parent, span.outcome]),
				[
					["outer", Option.none(), "failure"],
					["inner", Option.some("outer"), "failure"],
				],
			);
		}).pipe(Effect.provide(SpanCapture.layer)),
	);

	it.effect("find answers the first span of a name, and none for a name never started", () =>
		Effect.gen(function* () {
			const capture = yield* SpanCapture;
			yield* Effect.void.pipe(Effect.withSpan("twice", { attributes: { n: 1 } }));
			yield* Effect.void.pipe(Effect.withSpan("twice", { attributes: { n: 2 } }));
			const found = yield* capture.find("twice");
			assert.deepStrictEqual(
				Option.map(found, (span) => span.attributes.get("n")),
				Option.some(1),
			);
			assert.deepStrictEqual(yield* capture.find("absent"), Option.none());
		}).pipe(Effect.provide(SpanCapture.layer)),
	);

	it.effect("a span still open reads unended, with its attributes so far, then its outcome once it ends", () =>
		Effect.gen(function* () {
			const capture = yield* SpanCapture;
			const entered = yield* Latch.make();
			const release = yield* Latch.make();
			const fiber = yield* Effect.annotateCurrentSpan("k", "v").pipe(
				Effect.andThen(entered.open),
				Effect.andThen(release.await),
				Effect.withSpan("open"),
				Effect.forkChild,
			);
			yield* entered.await;
			const during = yield* capture.find("open");
			assert.deepStrictEqual(
				Option.map(during, (span) => [span.outcome, span.attributes.get("k")]),
				Option.some(["unended", "v"]),
			);
			yield* Fiber.interrupt(fiber);
			const after = yield* capture.find("open");
			assert.deepStrictEqual(
				Option.map(after, (span) => span.outcome),
				Option.some("interrupt"),
			);
		}).pipe(Effect.provide(SpanCapture.layer)),
	);

	it.effect("each provide captures on its own", () =>
		Effect.gen(function* () {
			const names = Effect.gen(function* () {
				const capture = yield* SpanCapture;
				return (yield* capture.spans).map((span) => span.name);
			});
			const first = yield* Effect.void.pipe(
				Effect.withSpan("first"),
				Effect.andThen(names),
				Effect.provide(SpanCapture.layer),
			);
			const second = yield* Effect.void.pipe(
				Effect.withSpan("second"),
				Effect.andThen(names),
				Effect.provide(SpanCapture.layer),
			);
			assert.deepStrictEqual(first, ["first"]);
			assert.deepStrictEqual(second, ["second"]);
		}),
	);
});
