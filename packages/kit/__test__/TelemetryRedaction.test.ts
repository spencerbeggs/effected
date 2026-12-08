import { assert, describe, it } from "@effect/vitest";
import type { OtlpExportedSpan } from "@effected/testing";
import { OtlpCapture } from "@effected/testing";
import { Cause, Effect, Exit, Fiber, Layer, Logger, Option, Schema, Tracer } from "effect";
import { Otlp, OtlpExporter, OtlpSerialization, OtlpTracer } from "effect/observability";
import { ProcessTelemetry } from "../src/ProcessTelemetry.js";
import type { TelemetryFailure } from "../src/TelemetryRedaction.js";
import { TelemetryRedaction } from "../src/TelemetryRedaction.js";

/** A path an error message names, which must not leave the machine once redacted. */
const SECRET = "/Users/someone/private/repo";

class RepoError extends Schema.TaggedError<RepoError>()("RepoError", { message: Schema.String }) {}

const fails = Effect.fail(RepoError.make({ message: `cannot read ${SECRET}/config.toml` })).pipe(
	Effect.withSpan("Test.fails"),
);

const otlp = (capture: OtlpCapture) =>
	Otlp.layerJson({ baseUrl: "http://collector.test", resource: { serviceName: "redaction" } }).pipe(
		Layer.provide(capture.layer),
	);

const flush = OtlpExporter.Flusher.use((flusher) => flusher.flush);

/** Runs `program` under `layer`, flushes the exporter, and answers the spans the collector received. */
const exportOf = <A, E>(capture: OtlpCapture, layer: Layer.Layer<OtlpExporter.Flusher>, program: Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const exit = yield* program.pipe(
			Effect.exit,
			Effect.andThen((exit) => Effect.as(flush, exit)),
			Effect.provide(layer),
		);
		return { exit, spans: capture.spans };
	});

const span = (spans: ReadonlyArray<OtlpExportedSpan>, name: string): OtlpExportedSpan => {
	const found = spans.find((candidate) => candidate.name === name);
	if (found === undefined) return assert.fail(`no exported span named ${name}`);
	return found;
};

/** Every exported text a failure detail reaches: the status message and each exception event's three attributes. */
const failureText = (exported: OtlpExportedSpan): string =>
	[
		exported.status.message ?? "",
		...exported.events.flatMap((event) => [
			String(event.attributes["exception.type"]),
			String(event.attributes["exception.message"]),
			String(event.attributes["exception.stacktrace"]),
		]),
	].join("\n");

describe("TelemetryRedaction", () => {
	it.effect("control: without it, a failed span exports the path in its status, message and stack", () =>
		Effect.gen(function* () {
			const capture = OtlpCapture.make();
			const { spans } = yield* exportOf(capture, otlp(capture), fails);
			const exported = span(spans, "Test.fails");
			assert.include(exported.status.message, SECRET);
			const [event] = exported.events;
			assert.strictEqual(event?.name, "exception");
			assert.include(String(event?.attributes["exception.message"]), SECRET);
			assert.include(String(event?.attributes["exception.stacktrace"]), SECRET);
			// The stack names the install location too.
			assert.include(String(event?.attributes["exception.stacktrace"]), "TelemetryRedaction.test.ts");
		}),
	);

	it.effect("by default a failed span exports the error's tag alone, and the program's exit is unchanged", () =>
		Effect.gen(function* () {
			const capture = OtlpCapture.make();
			const { exit, spans } = yield* exportOf(capture, TelemetryRedaction.layer(otlp(capture)), fails);
			const exported = span(spans, "Test.fails");
			assert.notInclude(failureText(exported), SECRET);
			assert.notInclude(failureText(exported), "TelemetryRedaction.test.ts");
			assert.strictEqual(exported.status.code, 2);
			assert.strictEqual(exported.status.message, "RepoError");
			assert.deepStrictEqual(exported.events, [
				{
					name: "exception",
					attributes: {
						"exception.type": "RepoError",
						"exception.message": "RepoError",
						"exception.stacktrace": "RepoError: RepoError",
					},
				},
			]);
			// The program still sees its own failure, path and all.
			assert.isTrue(Exit.isFailure(exit));
			if (Exit.isFailure(exit)) assert.include(Cause.pretty(exit.cause), SECRET);
		}),
	);

	it.effect("a defect with a cause chain loses the chain along with the message", () =>
		Effect.gen(function* () {
			const capture = OtlpCapture.make();
			const dies = Effect.die(new Error(`boom at ${SECRET}`, { cause: new Error(`inner ${SECRET}`) })).pipe(
				Effect.withSpan("Test.dies"),
			);
			const control = OtlpCapture.make();
			yield* exportOf(control, otlp(control), dies);
			assert.include(failureText(span(control.spans, "Test.dies")), `inner ${SECRET}`);
			yield* exportOf(capture, TelemetryRedaction.layer(otlp(capture)), dies);
			const exported = span(capture.spans, "Test.dies");
			assert.notInclude(failureText(exported), SECRET);
			assert.strictEqual(exported.status.message, "Error");
		}),
	);

	it.effect("success and interrupt-only spans, and parent links, export as they would without it", () =>
		Effect.gen(function* () {
			const program = Effect.gen(function* () {
				yield* Effect.void.pipe(Effect.withSpan("Test.child"));
				const fiber = yield* Effect.forkChild(Effect.never.pipe(Effect.withSpan("Test.interrupted")));
				yield* Effect.yieldNow;
				yield* Fiber.interrupt(fiber);
			}).pipe(Effect.withSpan("Test.parent"));
			const capture = OtlpCapture.make();
			yield* exportOf(capture, TelemetryRedaction.layer(otlp(capture)), program);
			const parent = span(capture.spans, "Test.parent");
			const child = span(capture.spans, "Test.child");
			const interrupted = span(capture.spans, "Test.interrupted");
			assert.strictEqual(child.parentSpanId, parent.spanId);
			assert.strictEqual(interrupted.parentSpanId, parent.spanId);
			assert.deepStrictEqual(parent.status, { code: 0, message: undefined });
			assert.deepStrictEqual(child.events, []);
			assert.deepStrictEqual(interrupted.status, { code: 0, message: undefined });
			assert.deepStrictEqual(interrupted.events, []);
			assert.strictEqual(interrupted.attributes["effect.fiber.interrupted"], true);
		}),
	);

	it.effect("a custom redactor sees each error and its original value, and its stack is exported", () =>
		Effect.gen(function* () {
			const seen: Array<TelemetryFailure> = [];
			const capture = OtlpCapture.make();
			const layer = TelemetryRedaction.layer(otlp(capture), {
				failure: (failure) => {
					seen.push(failure);
					return {
						message: failure.message.replaceAll(SECRET, "<repo>"),
						stack: failure.stack.replaceAll(SECRET, "<repo>").split("\n")[0] ?? "",
					};
				},
			});
			yield* exportOf(capture, layer, fails);
			assert.strictEqual(seen.length, 1);
			assert.strictEqual(seen[0]?.name, "RepoError");
			assert.include(seen[0]?.message, SECRET);
			assert.include(seen[0]?.stack, SECRET);
			assert.instanceOf(seen[0]?.original, RepoError);
			const exported = span(capture.spans, "Test.fails");
			assert.strictEqual(exported.status.message, "cannot read <repo>/config.toml");
			assert.strictEqual(
				exported.events[0]?.attributes["exception.stacktrace"],
				"RepoError: cannot read <repo>/config.toml",
			);
		}),
	);

	it.effect("a redactor that throws exports the name alone", () =>
		Effect.gen(function* () {
			const capture = OtlpCapture.make();
			const layer = TelemetryRedaction.layer(otlp(capture), {
				failure: () => {
					throw new Error("redactor bug");
				},
			});
			yield* exportOf(capture, layer, fails);
			const exported = span(capture.spans, "Test.fails");
			assert.notInclude(failureText(exported), SECRET);
			assert.strictEqual(exported.status.message, "RepoError");
		}),
	);

	it.effect("a logged cause is redacted in the exporter's log record, and kept by the logger already installed", () =>
		Effect.gen(function* () {
			const local: Array<string> = [];
			const existing = Logger.make((options) => {
				local.push(Cause.pretty(options.cause));
			});
			const logs = Effect.logWarning("read failed", Cause.fail(new Error(`cannot read ${SECRET}`)));

			const control = OtlpCapture.make();
			yield* exportOf(control, otlp(control), logs).pipe(Effect.provide(Logger.layer([existing])));
			const [controlRecord] = control.logs;
			assert.include(String(controlRecord?.attributes["exception.message"]), SECRET);

			local.length = 0;
			const capture = OtlpCapture.make();
			yield* exportOf(capture, TelemetryRedaction.layer(otlp(capture)), logs).pipe(
				Effect.provide(Logger.layer([existing])),
			);
			const [record] = capture.logs;
			assert.strictEqual(record?.body, "read failed");
			assert.strictEqual(record?.attributes["exception.type"], "Error");
			assert.strictEqual(record?.attributes["exception.message"], "Error");
			assert.strictEqual(record?.attributes["exception.stacktrace"], "Error: Error");
			assert.strictEqual(local.length, 1);
			assert.include(local[0], SECRET, "the carrier's own logger keeps the full cause");
		}),
	);

	describe("a cause logged inside a span, through core's tracerLogger", () => {
		const loggedInSpan = Effect.logError("read failed", Cause.fail(new Error(`cannot read ${SECRET}`))).pipe(
			Effect.withSpan("Test.logs"),
		);
		/** Every attribute value of every event on `name`. */
		const eventText = (spans: ReadonlyArray<OtlpExportedSpan>, name: string): string =>
			span(spans, name)
				.events.flatMap((event) => Object.values(event.attributes).map(String))
				.join("\n");

		it.effect("control: without it, the span's event carries the cause in full", () =>
			Effect.gen(function* () {
				const capture = OtlpCapture.make();
				const { spans } = yield* exportOf(capture, otlp(capture), loggedInSpan);
				assert.include(eventText(spans, "Test.logs"), SECRET);
			}),
		);

		it.effect("under the default loggers, the event carries the redacted cause", () =>
			Effect.gen(function* () {
				const capture = OtlpCapture.make();
				const { spans } = yield* exportOf(capture, TelemetryRedaction.layer(otlp(capture)), loggedInSpan);
				const text = eventText(spans, "Test.logs");
				assert.notInclude(text, SECRET);
				assert.include(text, "Error", "the event is still written, with the error's name");
			}),
		);

		it.effect(
			"a tracerLogger installed before, beside the layer's own logger, is redacted, and another keeps the cause",
			() =>
				Effect.gen(function* () {
					const local: Array<string> = [];
					const existing = Logger.make((options) => {
						local.push(Cause.pretty(options.cause));
					});
					const capture = OtlpCapture.make();
					const { spans } = yield* exportOf(capture, TelemetryRedaction.layer(otlp(capture)), loggedInSpan).pipe(
						Effect.provide(Logger.layer([existing, Logger.tracerLogger])),
					);
					assert.notInclude(eventText(spans, "Test.logs"), SECRET);
					assert.include(local.join("\n"), SECRET, "the carrier's own logger keeps the full cause");
				}),
		);

		it.effect("a tracer-only layer, which adds no logger, redacts the events of the ambient tracerLogger", () =>
			Effect.gen(function* () {
				const tracerOnly = (capture: OtlpCapture) =>
					OtlpTracer.layer({ url: "http://collector.test/v1/traces", resource: { serviceName: "redaction" } }).pipe(
						Layer.provide(OtlpSerialization.layerJson),
						Layer.provide(capture.layer),
					);
				const control = OtlpCapture.make();
				const plain = yield* exportOf(control, tracerOnly(control), loggedInSpan);
				assert.include(eventText(plain.spans, "Test.logs"), SECRET, "control: the tracer alone exports the event");
				const capture = OtlpCapture.make();
				const { spans } = yield* exportOf(capture, TelemetryRedaction.layer(tracerOnly(capture)), loggedInSpan);
				const text = eventText(spans, "Test.logs");
				assert.notInclude(text, SECRET);
				assert.include(text, "Error: Error", "the printed cause is the redactor's output, not dropped");
			}),
		);
	});

	it.effect("current is the layer's redactor inside it and none outside", () =>
		Effect.gen(function* () {
			assert.isTrue(Option.isNone(yield* TelemetryRedaction.current));
			const custom = () => ({ message: "x" });
			const inside = yield* TelemetryRedaction.current.pipe(
				Effect.provide(TelemetryRedaction.layer(Layer.empty, { failure: custom })),
			);
			assert.deepStrictEqual(inside, Option.some(custom));
			const byDefault = yield* TelemetryRedaction.current.pipe(Effect.provide(TelemetryRedaction.layer(Layer.empty)));
			assert.deepStrictEqual(byDefault, Option.some(TelemetryRedaction.nameOnly));
		}),
	);

	it.effect("exportAs replaces or drops a line for the loggers the layer added, and never for the ones before it", () =>
		Effect.gen(function* () {
			const local: Array<unknown> = [];
			const added: Array<unknown> = [];
			const existing = Logger.make((options) => {
				local.push(options.message);
			});
			const extra = Logger.make((options) => {
				added.push(options.message);
			});
			yield* Effect.gen(function* () {
				yield* Effect.logError(`report ${SECRET}`).pipe(TelemetryRedaction.exportAs(Option.some("report")));
				yield* Effect.logError(`detail ${SECRET}`).pipe(TelemetryRedaction.exportAs(Option.none()));
				yield* Effect.logError("plain");
			}).pipe(
				Effect.provide(TelemetryRedaction.layer(Logger.layer([extra], { mergeWithExisting: true }))),
				Effect.provide(Logger.layer([existing])),
			);
			assert.deepStrictEqual(added, ["report", ["plain"]]);
			assert.deepStrictEqual(local, [[`report ${SECRET}`], [`detail ${SECRET}`], ["plain"]]);
		}),
	);

	it("cause is the cause the layer exports", () => {
		const [error] = Cause.prettyErrors(
			TelemetryRedaction.cause(Cause.fail(RepoError.make({ message: SECRET })), TelemetryRedaction.nameOnly),
		);
		assert.strictEqual(error?.message, "RepoError");
		const interrupted = Cause.interrupt(1);
		assert.strictEqual(TelemetryRedaction.cause(interrupted, TelemetryRedaction.nameOnly), interrupted);
	});

	it.effect("a layer with no tracer and no logger provides nothing new", () =>
		Effect.gen(function* () {
			const outer = Tracer.make({ span: (options) => new Tracer.NativeSpan(options) });
			const tracer = yield* Effect.service(Tracer.Tracer).pipe(
				Effect.provide(TelemetryRedaction.layer(Layer.empty)),
				Effect.provideService(Tracer.Tracer, outer),
			);
			assert.strictEqual(tracer, outer);
		}),
	);

	it("tracer keeps the inner tracer's context hook", () => {
		const context: NonNullable<Tracer.Tracer["context"]> = (primitive, fiber) =>
			primitive["~effect/Effect/evaluate"](fiber);
		const inner = Tracer.make({ span: (options) => new Tracer.NativeSpan(options), context });
		assert.isFunction(TelemetryRedaction.tracer(inner).context);
		assert.isUndefined(TelemetryRedaction.tracer(Tracer.make({ span: inner.span })).context);
	});

	it.effect("through ProcessTelemetry.make, the crash flush exports the redacted span", () =>
		Effect.gen(function* () {
			const capture = OtlpCapture.make();
			const telemetry = ProcessTelemetry.make({ layer: TelemetryRedaction.layer(otlp(capture)), flush });
			// The flush runs while the server's layer is still open, as the crash guard's does.
			yield* Effect.exit(fails).pipe(
				Effect.andThen(Effect.promise(telemetry.beforeExit)),
				Effect.provide(telemetry.layer),
			);
			const exported = span(capture.spans, "Test.fails");
			assert.notInclude(failureText(exported), SECRET);
			assert.strictEqual(exported.status.message, "RepoError");
		}),
	);
});
