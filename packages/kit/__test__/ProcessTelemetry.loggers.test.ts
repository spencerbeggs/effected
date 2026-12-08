import { assert, describe, it } from "@effect/vitest";
import { Cause, Context, Effect, Exit, Layer, Logger, Scope, Tracer } from "effect";
import { ProcessTelemetry, TelemetryRedaction } from "../src/index.js";

/** Stands in for an exporter's flusher. */
class Flusher extends Context.Service<Flusher, { readonly flush: Effect.Effect<void> }>()(
	"test/ProcessTelemetry.loggers/Flusher",
) {}

const flusher = Layer.succeed(Flusher, { flush: Effect.void });
const flush = Flusher.use((service) => service.flush);

/** A logger the telemetry layer adds, merging with the installed set as core's OTLP logger does. */
const exportLogger = Logger.make(() => undefined);
const addsLogger = Layer.merge(flusher, Logger.layer([exportLogger], { mergeWithExisting: true }));

/** The server's own logger. */
const serverLogger = Logger.make(() => undefined);

/** The loggers the helper's layer provides, or `undefined` when it provides none. */
const loggersOf = (telemetry: ProcessTelemetry<Flusher, never>) =>
	Effect.gen(function* () {
		const scope = yield* Scope.make();
		const context = yield* Layer.buildWithScope(telemetry.layer, scope);
		const loggers = context.mapUnsafe.has(Logger.CurrentLoggers.key)
			? Context.get(context, Logger.CurrentLoggers)
			: undefined;
		yield* Scope.close(scope, Exit.void);
		return loggers;
	});

describe("ProcessTelemetry loggers", () => {
	it.effect("without loggers, a merging logger merges with Effect's defaults, not the server's", () =>
		Effect.gen(function* () {
			const loggers = yield* loggersOf(ProcessTelemetry.make({ layer: addsLogger, flush }));
			assert.isDefined(loggers);
			assert.deepStrictEqual([...(loggers ?? [])], [Logger.defaultLogger, Logger.tracerLogger, exportLogger]);
		}),
	);

	it.effect("with loggers, a merging logger merges with them alone", () =>
		Effect.gen(function* () {
			const loggers = yield* loggersOf(ProcessTelemetry.make({ layer: addsLogger, flush, loggers: [serverLogger] }));
			assert.deepStrictEqual([...(loggers ?? [])], [serverLogger, exportLogger]);
		}),
	);

	it.effect("with loggers, a layer that adds no logger provides none, so the server's set stays in force", () =>
		Effect.gen(function* () {
			const loggers = yield* loggersOf(ProcessTelemetry.make({ layer: flusher, flush, loggers: [serverLogger] }));
			assert.isUndefined(loggers);
		}),
	);

	it.effect("a redacted layer that adds no logger provides none either, so a server keeps its own", () =>
		Effect.gen(function* () {
			const tracerOnly = Layer.merge(
				flusher,
				Layer.succeed(Tracer.Tracer, Tracer.make({ span: (options) => new Tracer.NativeSpan(options) })),
			);
			assert.isUndefined(yield* loggersOf(ProcessTelemetry.make({ layer: tracerOnly, flush })), "control");
			assert.isUndefined(
				yield* loggersOf(ProcessTelemetry.make({ layer: TelemetryRedaction.layer(tracerOnly), flush })),
			);
		}),
	);

	it.effect("a layer that dies while building dies the helper's layer, and a catchCause fallback serves", () =>
		Effect.gen(function* () {
			const dying = Layer.effect(Flusher, Effect.die(new Error("OTEL_BSP_SCHEDULE_DELAY is not a number")));
			const failed = yield* Effect.exit(
				Effect.scoped(Layer.build(ProcessTelemetry.make({ layer: dying, flush }).layer)),
			);
			assert.isTrue(Exit.isFailure(failed) && Cause.hasDies(failed.cause));
			const recovered = ProcessTelemetry.make({ layer: dying.pipe(Layer.catchCause(() => flusher)), flush });
			const served = yield* Effect.exit(Effect.scoped(Layer.build(recovered.layer)));
			assert.isTrue(Exit.isSuccess(served));
		}),
	);
});
