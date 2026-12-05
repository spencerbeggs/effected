import { assert, it } from "@effect/vitest";
import { Effect, Exit, Option, Tracer } from "effect";
import { SpanCapture } from "../src/SpanCapture.js";

it.effect("records a nested pair in end order with the parent's name", () =>
	Effect.gen(function* () {
		const { exit, spans } = yield* SpanCapture.run(
			Effect.succeed(1).pipe(Effect.withSpan("inner"), Effect.withSpan("outer")),
		);
		assert.isTrue(Exit.isSuccess(exit));
		assert.deepStrictEqual(
			spans.map((span) => span.name),
			["inner", "outer"],
		);
		assert.deepStrictEqual(spans[0]?.parent, Option.some("outer"));
		assert.deepStrictEqual(spans[1]?.parent, Option.none());
		assert.isFalse(spans[0]?.failed);
	}),
);

it.effect("records attributes annotated on the current span", () =>
	Effect.gen(function* () {
		const { spans } = yield* SpanCapture.run(Effect.annotateCurrentSpan("k", 1).pipe(Effect.withSpan("annotated")));
		assert.strictEqual(spans[0]?.attributes.get("k"), 1);
	}),
);

it.effect("marks a failing span as failed and returns the failure exit", () =>
	Effect.gen(function* () {
		const { exit, spans } = yield* SpanCapture.run(Effect.fail("boom").pipe(Effect.withSpan("failing")));
		assert.isTrue(Exit.isFailure(exit));
		assert.isTrue(spans[0]?.failed);
	}),
);

it.effect("reports sampled as core computed it for the minimum trace level", () =>
	Effect.gen(function* () {
		const program = Effect.void.pipe(Effect.withSpan("debug", { level: "Debug" }));
		const sampledByDefault = yield* SpanCapture.run(program);
		assert.isTrue(sampledByDefault.spans[0]?.sampled);
		const filtered = yield* SpanCapture.run(program.pipe(Effect.provideService(Tracer.MinimumTraceLevel, "Info")));
		assert.isFalse(filtered.spans[0]?.sampled);
	}),
);
