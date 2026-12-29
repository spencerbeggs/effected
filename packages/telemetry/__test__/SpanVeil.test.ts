import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import type { CapturedSpan } from "@effected/testing";
import { SpanCapture } from "@effected/testing";
import { Cause, Effect, Exit, Option } from "effect";
import * as SpanVeil from "../src/SpanVeil.js";

const SECRET = "s3cret-output";

class Leaky extends Error {
	constructor(readonly output: string) {
		super("the run failed");
	}
}

const withoutOutput = (error: unknown): unknown => (error instanceof Leaky ? new Leaky("") : error);

const only = (spans: ReadonlyArray<CapturedSpan>): CapturedSpan => {
	const [span] = spans;
	if (span === undefined || spans.length !== 1) return assert.fail(`expected one span, got ${spans.length}`);
	return span;
};

const visible = (exit: Option.Option<Exit.Exit<unknown, unknown>>): string =>
	inspect(exit, { depth: null, showHidden: true });

const failure = (exit: Exit.Exit<unknown, unknown>): unknown =>
	Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;

describe("veil and unveil", () => {
	it.effect("control: with no veil the span holds the value and the error", () =>
		Effect.gen(function* () {
			for (const body of [Effect.succeed({ output: SECRET }), Effect.fail(new Leaky(SECRET))]) {
				const { spans } = yield* SpanCapture.run(body.pipe(Effect.withSpan("Site")));
				assert.include(visible(only(spans).exit), SECRET);
			}
		}),
	);

	it.effect("the span ends with neither, and the caller receives the very objects", () =>
		Effect.gen(function* () {
			const value = { output: SECRET };
			const error = new Leaky(SECRET);
			const site = SpanVeil.unveiled(
				Effect.fn("Site")(function* (fails: boolean) {
					return fails ? yield* Effect.fail(error) : value;
				}, SpanVeil.veil(withoutOutput)),
			);
			const succeeded = yield* SpanCapture.run(site(false));
			assert.strictEqual(only(succeeded.spans).outcome, "success");
			assert.notInclude(visible(only(succeeded.spans).exit), SECRET);
			assert.strictEqual(Exit.isSuccess(succeeded.exit) && succeeded.exit.value, value);

			const failed = yield* SpanCapture.run(site(true));
			assert.strictEqual(only(failed.spans).outcome, "failure");
			assert.notInclude(visible(only(failed.spans).exit), SECRET);
			assert.instanceOf(failure(Option.getOrThrow(only(failed.spans).exit)), Leaky);
			assert.strictEqual(failure(failed.exit), error);
		}),
	);

	it.effect("covers an error core elected to a defect, and restores it", () =>
		Effect.gen(function* () {
			const error = new Leaky(SECRET);
			const { exit, spans } = yield* SpanCapture.run(
				Effect.die(error).pipe(SpanVeil.veil(withoutOutput), Effect.withSpan("Site"), SpanVeil.unveil),
			);
			assert.strictEqual(only(spans).outcome, "defect");
			assert.notInclude(visible(only(spans).exit), SECRET);
			assert.strictEqual(Exit.isFailure(exit) && Cause.squash(exit.cause), error);
		}),
	);

	it.effect("still veils when an interruption is pending as the error surfaces", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.runForked(
				Effect.die(new Leaky(SECRET)).pipe(
					// The interruption is asked for here, in a finalizer, and is pending when the defect leaves it.
					Effect.ensuring(Effect.void.pipe(Effect.withSpan("Finalizer"))),
					SpanVeil.veil(withoutOutput),
					Effect.withSpan("Site"),
					SpanVeil.unveil,
				),
				{ onEnd: (span, interrupt) => (span.name === "Finalizer" ? interrupt() : undefined) },
			);
			assert.isTrue(Exit.hasInterrupts(exit));
			const site = spans.find((span) => span.name === "Site");
			if (site === undefined) return assert.fail("no Site span");
			const held = visible(site.exit);
			assert.include(held, "Leaky", "control: the stand-in reached the span");
			assert.notInclude(held, SECRET);
		}),
	);

	it.effect("a value the stand-in returns unchanged, and one that is not an object, stay", () =>
		Effect.gen(function* () {
			const plain = new Error("nothing secret");
			const kept = yield* SpanCapture.run(
				Effect.fail(plain).pipe(SpanVeil.veil(withoutOutput), Effect.withSpan("Site"), SpanVeil.unveil),
			);
			assert.strictEqual(failure(Option.getOrThrow(only(kept.spans).exit)), plain);
			assert.strictEqual(
				yield* Effect.flip(
					Effect.fail("text").pipe(
						SpanVeil.veil(() => "other"),
						SpanVeil.unveil,
					),
				),
				"text",
			);
		}),
	);
});

describe("veil keeps the traced function's parameters", () => {
	it.effect("a body whose parameters are all optional still takes them", () =>
		Effect.gen(function* () {
			// The calls are the test: against a pipeable of one parameter, `Effect.fn` infers this function as taking none.
			const optional = SpanVeil.unveiled(
				Effect.fn("Probe.optional")(
					(n?: number, ...rest: ReadonlyArray<number>) => Effect.succeed((n ?? 1) + rest.length),
					SpanVeil.veil(withoutOutput),
				),
			);
			assert.strictEqual(yield* optional(), 1);
			assert.strictEqual(yield* optional(2), 2);
			assert.strictEqual(yield* optional(2, 3, 4), 4);
		}),
	);
});

describe("mapCauseValues", () => {
	it("maps failures and defects, says which, and leaves an interruption", () => {
		const cause = Cause.fromReasons([
			Cause.makeFailReason("f"),
			Cause.makeDieReason("d"),
			Cause.makeInterruptReason(3),
		]);
		const mapped = SpanVeil.mapCauseValues(cause, (value, defect) => `${value}:${defect}`);
		assert.deepStrictEqual(
			mapped.reasons.map((reason) =>
				Cause.isFailReason(reason) ? reason.error : Cause.isDieReason(reason) ? reason.defect : reason.fiberId,
			),
			["f:false", "d:true", 3],
		);
	});

	it("answers the same cause when nothing changed", () => {
		const cause = Cause.fail("f");
		assert.strictEqual(
			SpanVeil.mapCauseValues(cause, (value) => value),
			cause,
		);
	});
});

describe("catchCauseAlways", () => {
	it.effect("recovers as catchCause does, and leaves a success alone", () =>
		Effect.gen(function* () {
			assert.strictEqual(
				yield* SpanVeil.catchCauseAlways(Effect.fail("f"), () => Effect.succeed("recovered")),
				"recovered",
			);
			assert.strictEqual(
				yield* SpanVeil.catchCauseAlways(Effect.succeed("fine"), () => Effect.succeed("recovered")),
				"fine",
			);
		}),
	);

	it.effect("keeps the wrapped effect interruptible", () =>
		Effect.gen(function* () {
			const { exit } = yield* SpanCapture.runForked(
				SpanVeil.catchCauseAlways(
					Effect.void.pipe(Effect.withSpan("Start"), Effect.andThen(Effect.never)),
					Effect.failCause,
				),
				{ onEnd: (_, interrupt) => interrupt() },
			);
			assert.isTrue(Exit.hasInterrupts(exit));
		}),
	);
});
