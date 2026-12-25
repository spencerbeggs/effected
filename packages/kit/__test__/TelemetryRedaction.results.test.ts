import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import type { CapturedSpan } from "@effected/testing";
import { SpanCapture } from "@effected/testing";
import { Cause, Context, Effect, Exit, Layer, Option, Schema, Tracer } from "effect";
import type { HttpClientError } from "effect/http";
import { HttpClient, HttpClientResponse } from "effect/http";
import { OtlpTracer } from "effect/observability";
import { TestClock } from "effect/testing";
import { ProcessTelemetry } from "../src/ProcessTelemetry.js";
import type { TelemetryFailure } from "../src/TelemetryRedaction.js";
import { TelemetryRedaction } from "../src/TelemetryRedaction.js";

const SECRET = "s3cret-token";
const BODY = "s3cret-body";

class Refused extends Schema.TaggedError<Refused>()("Refused", { message: Schema.String }) {}

/** Answers 401 at `/denied`, and the body anywhere else. */
const client = HttpClient.make((request, url) =>
	Effect.succeed(
		HttpClientResponse.fromWeb(request, new Response(BODY, { status: url.pathname === "/denied" ? 401 : 200 })),
	),
);
const headers = { authorization: `Bearer ${SECRET}` };

/** A value, a response body and a failure, each under a span, and two of core's own HTTP client spans, one a 401. */
const program = Effect.gen(function* () {
	const token = yield* Effect.succeed(SECRET).pipe(Effect.withSpan("Test.token"));
	const body = yield* client.get("https://api.test/item", { headers }).pipe(
		Effect.flatMap((response) => response.text),
		Effect.withSpan("Test.fetch"),
	);
	yield* client.get("https://api.test/denied", { headers });
	const refused = yield* Effect.fail(Refused.make({ message: "no" })).pipe(
		Effect.withSpan("Test.refused"),
		Effect.flip,
	);
	return { token, body, refused };
});

const ended = (spans: ReadonlyArray<CapturedSpan>, match: (span: CapturedSpan) => boolean) => {
	const span = spans.find(match);
	if (span === undefined || Option.isNone(span.exit)) return assert.fail("no such span ended");
	return { span, exit: span.exit.value };
};

const isClient = (status: number) => (span: CapturedSpan) =>
	span.attributes.get("http.response.status_code") === status;

/** The one error a span failed with. */
const errorOf = (exit: Exit.Exit<unknown, unknown>): Record<string, unknown> =>
	Exit.isFailure(exit) ? (Cause.squash(exit.cause) as Record<string, unknown>) : assert.fail("the span succeeded");

/**
 * Every successful span ended with nothing in it, and still as a success. Every failed one still failed, with its
 * error's text and no live error: a plain object that is its own JSON, so nothing can hide in it from the search below.
 */
const assertNoLiveValues = (spans: ReadonlyArray<CapturedSpan>): void => {
	const successes = [
		(span: CapturedSpan) => span.name === "Test.token",
		(span: CapturedSpan) => span.name === "Test.fetch",
		isClient(200),
	];
	for (const match of successes) {
		const { span, exit } = ended(spans, match);
		assert.strictEqual(span.outcome, "success", span.name);
		assert.isTrue(Exit.isSuccess(exit) && exit.value === undefined, `${span.name} ended with a value`);
	}
	for (const span of spans) {
		const seen = inspect([span.attributes, span.exit], { depth: null, showHidden: true });
		assert.notInclude(seen, SECRET, span.name);
		assert.notInclude(seen, BODY, span.name);
	}
	const refused = ended(spans, (span) => span.name === "Test.refused");
	const denied = ended(spans, isClient(401));
	for (const { exit, span } of [refused, denied]) {
		assert.strictEqual(span.outcome, "failure", span.name);
		const error = errorOf(exit);
		assert.strictEqual(Object.getPrototypeOf(error), Object.prototype, "not the live error");
		assert.deepStrictEqual(JSON.parse(JSON.stringify(error)), error);
		assert.notInclude(JSON.stringify(error), SECRET);
		assert.isTrue(String(error.stack).startsWith(`${error.name}: ${error.message}`));
	}
	assert.include(errorOf(refused.exit), { name: "Refused", message: "no" });
	assert.strictEqual(errorOf(denied.exit).name, "HttpClientError");
	assert.include(String(errorOf(denied.exit).message), "401");
	assert.deepStrictEqual(errorOf(denied.exit).reason, { _tag: "StatusCodeError" });
};

/** A capture, and a telemetry layer that installs its tracer, as an application's own layer would. */
const makeCapture = Effect.map(Layer.build(SpanCapture.layer), (context) => ({
	telemetry: Layer.succeedContext(context),
	spans: Context.get(context, SpanCapture).spans,
}));

describe("TelemetryRedaction and what a span produced", () => {
	it.effect("control: with no carrier, the same tracer is given the token, the body and the request's header", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(program);
			const resultOf = (match: (span: CapturedSpan) => boolean) => {
				const { exit } = ended(spans, match);
				return Exit.isSuccess(exit) ? exit.value : assert.fail("the span failed");
			};
			assert.strictEqual(
				resultOf((span) => span.name === "Test.token"),
				SECRET,
			);
			assert.strictEqual(
				resultOf((span) => span.name === "Test.fetch"),
				BODY,
			);
			const response = resultOf(isClient(200)) as HttpClientResponse.HttpClientResponse;
			assert.include(response.request.headers.authorization, SECRET);
			const denied = errorOf(ended(spans, isClient(401)).exit) as unknown as HttpClientError.HttpClientError;
			assert.include(denied.request.headers.authorization, SECRET, "a 401's error holds the live request");
		}),
	);

	it.effect("withoutValues: the tracer is handed no live value or error", () =>
		Effect.gen(function* () {
			const { spans, telemetry } = yield* makeCapture;
			const produced = yield* program.pipe(Effect.provide(TelemetryRedaction.withoutValues(telemetry)));
			assert.deepInclude(produced, { token: SECRET, body: BODY }, "the program keeps its values");
			assertNoLiveValues(yield* spans);
		}),
	);

	// `@effected/lsp` has no telemetry option of its own: this is the wiring of a Language Server.
	it.effect("ProcessTelemetry.make applies it to the layer it is handed", () =>
		Effect.gen(function* () {
			const { spans, telemetry: layer } = yield* makeCapture;
			const telemetry = ProcessTelemetry.make({ layer, flush: Effect.void });
			yield* program.pipe(Effect.provide(telemetry.layer));
			assertNoLiveValues(yield* spans);
		}),
	);

	it.effect("layer drops the value and the live error too, and sends the name alone", () =>
		Effect.gen(function* () {
			const { spans, telemetry } = yield* makeCapture;
			yield* program.pipe(Effect.provide(TelemetryRedaction.layer(telemetry)));
			const token = ended(yield* spans, (span) => span.name === "Test.token");
			assert.isTrue(Exit.isSuccess(token.exit) && token.exit.value === undefined);
			assert.deepStrictEqual(errorOf(ended(yield* spans, isClient(401)).exit), {
				name: "HttpClientError",
				message: "HttpClientError",
				reason: { _tag: "StatusCodeError" },
			});
		}),
	);

	it.effect(
		"a redactor of the application's own reads the live error, whether the carrier wraps outside or inside",
		() =>
			Effect.gen(function* () {
				for (const order of ["carrier outside", "carrier inside"] as const) {
					const { spans, telemetry } = yield* makeCapture;
					const seen: Array<unknown> = [];
					const options = {
						failure: ({ original }: TelemetryFailure) => {
							seen.push(original);
							return { message: original instanceof Refused ? "custom refusal" : "other", stack: "at custom" };
						},
					};
					yield* program.pipe(
						Effect.provide(
							order === "carrier outside"
								? ProcessTelemetry.make({ layer: TelemetryRedaction.layer(telemetry, options), flush: Effect.void })
										.layer
								: TelemetryRedaction.layer(TelemetryRedaction.withoutValues(telemetry), options),
						),
					);
					assert.lengthOf(seen, 2, `${order}: once per failure`);
					assert.isTrue(seen.some((error) => error instanceof Refused));
					assert.deepStrictEqual(errorOf(ended(yield* spans, (span) => span.name === "Test.refused").exit), {
						name: "Refused",
						message: "custom refusal",
						stack: "Refused: custom refusal\nat custom",
					});
				}
			}),
	);

	it.effect("core's OTLP tracer exports the same bytes for a failure as without it, its reason tag included", () =>
		Effect.gen(function* () {
			class Coded extends Error {
				readonly reason = { _tag: "Inner", token: SECRET };
			}
			const errors: ReadonlyArray<unknown> = [
				Refused.make({ message: "no" }),
				Refused.make({ message: "" }),
				new TypeError("two\nlines", { cause: new Error("inner", { cause: "root" }) }),
				Object.assign(new Error("a\nb"), { stack: "Error: a b\n    at flat (x.ts:1:1)" }),
				Object.assign(new Error("headless"), { stack: "    at only (x.ts:1:1)" }),
				new Coded("coded"),
				{ message: "plain" },
				{ field: 1 },
				"text",
				undefined,
			];
			const exported = (guard: (tracer: Layer.Layer<never>) => Layer.Layer<never>) =>
				Effect.gen(function* () {
					const spans: Array<OtlpTracer.OtlpSpan> = [];
					const tracer = OtlpTracer.makeWith({ onEnd: (span) => spans.push(span) });
					yield* Effect.forEach(errors, (error) =>
						Effect.all([
							Effect.exit(Effect.fail(error).pipe(Effect.withSpan("fail"))),
							Effect.exit(Effect.die(error).pipe(Effect.withSpan("die"))),
						]),
					).pipe(Effect.provide(guard(Layer.succeed(Tracer.Tracer, tracer) as Layer.Layer<never>)));
					return spans.map(({ attributes, events, status }) => ({ attributes, events, status }));
				});
			const plain = yield* exported((layer) => layer);
			assert.lengthOf(plain, errors.length * 2);
			assert.include(JSON.stringify(plain), "effect.error.reason");
			assert.deepStrictEqual(yield* exported(TelemetryRedaction.withoutValues), plain);
		}),
	);

	it.effect("an error whose getter throws still ends its span failed, and the program keeps it", () =>
		Effect.gen(function* () {
			const { spans, telemetry } = yield* makeCapture;
			const hostile = {
				get message(): string {
					throw new Error("getter");
				},
			};
			const exit = yield* Effect.fail(hostile).pipe(
				Effect.withSpan("Test.hostile"),
				Effect.exit,
				Effect.provide(TelemetryRedaction.withoutValues(telemetry)),
			);
			assert.strictEqual(errorOf(exit) as unknown, hostile);
			const seen = ended(yield* spans, (span) => span.name === "Test.hostile");
			assert.strictEqual(seen.span.outcome, "failure");
			assert.strictEqual(errorOf(seen.exit).name, "Error");
		}),
	);

	it.effect("the inner tracer gets everything else about the span as it was", () =>
		Effect.gen(function* () {
			const calls: Array<ReadonlyArray<unknown>> = [];
			const recording = Tracer.make({
				span: (options) => {
					const span = new Tracer.NativeSpan(options);
					const { attribute, end, event } = span;
					span.attribute = (key, value) => {
						calls.push(["attribute", key, value]);
						attribute.call(span, key, value);
					};
					span.event = (name, startTime, attributes) => {
						calls.push(["event", name, attributes]);
						event.call(span, name, startTime, attributes);
					};
					span.end = (endTime, exit) => {
						end.call(span, endTime, exit);
						calls.push(["end", span.name, endTime, exit]);
					};
					return span;
				},
			});
			const linked = Tracer.externalSpan({ spanId: "b".repeat(16), traceId: "a".repeat(32) });
			const work = Effect.gen(function* () {
				const span = yield* Effect.currentSpan;
				span.attribute("test.key", 1);
				span.event("test.event", 5n, { detail: "x" });
				yield* TestClock.adjust("1 second");
				return { span, token: SECRET };
			}).pipe(Effect.withSpan("Test.work", { links: [{ span: linked, attributes: {} }] }));

			const run = (tracer: Tracer.Tracer) =>
				Effect.map(work.pipe(Effect.withTracer(tracer)), ({ span }) => ({ span, calls: calls.splice(0) }));
			const { calls: seen, span } = yield* run(TelemetryRedaction.tracer(recording));
			const end = seen.at(-1);
			assert.deepStrictEqual(seen.slice(0, -1), [
				["attribute", "test.key", 1],
				["event", "test.event", { detail: "x" }],
			]);
			assert.deepStrictEqual(end?.slice(0, 2), ["end", "Test.work"]);
			assert.strictEqual(end?.[3], Exit.void);
			// The span the program held is the inner tracer's own, with its real timing and its link.
			assert.instanceOf(span, Tracer.NativeSpan);
			if (span.status._tag !== "Ended") return assert.fail("the span did not end");
			assert.strictEqual(span.status.endTime - span.status.startTime, 1_000_000_000n);
			assert.strictEqual(span.status.endTime, end?.[2]);
			assert.deepStrictEqual(
				span.links.map((link) => link.span.spanId),
				[linked.spanId],
			);
			// Control: the inner tracer alone is given the value.
			const plain = (yield* run(recording)).calls.at(-1)?.[3] as Exit.Exit<{ readonly token: string }>;
			assert.isTrue(Exit.isSuccess(plain) && plain.value.token === SECRET);
		}),
	);

	it.effect("withoutValues leaves an interruption, and a layer with no tracer, as they were", () =>
		Effect.gen(function* () {
			const { spans, telemetry } = yield* makeCapture;
			yield* Effect.interrupt.pipe(
				Effect.withSpan("Test.interrupted"),
				Effect.exit,
				Effect.provide(TelemetryRedaction.withoutValues(telemetry)),
			);
			assert.strictEqual(ended(yield* spans, (span) => span.name === "Test.interrupted").span.outcome, "interrupt");

			const outer = Tracer.make({ span: (options) => new Tracer.NativeSpan(options) });
			const tracer = yield* Effect.service(Tracer.Tracer).pipe(
				Effect.provide(TelemetryRedaction.withoutValues(Layer.empty)),
				Effect.provideService(Tracer.Tracer, outer),
			);
			assert.strictEqual(tracer, outer);
		}),
	);
});
