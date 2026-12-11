// OtlpCollector's fixture: a child process that exports one span tree and one log record over OTLP/HTTP JSON to the
// endpoint in OTEL_EXPORTER_OTLP_ENDPOINT, then exits; releasing the exporter's layer at exit flushes both.
import { Config, Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp } from "effect/observability";

const Telemetry = Layer.unwrap(
	Effect.map(Config.String("OTEL_EXPORTER_OTLP_ENDPOINT"), (baseUrl) =>
		Otlp.layerJson({ baseUrl, resource: { serviceName: "otlp-child" } }),
	),
).pipe(Layer.provide(FetchHttpClient.layer));

const program = Effect.logWarning("child.step ran").pipe(
	Effect.annotateLogs("child.attempt", 1),
	Effect.withSpan("child.step", { attributes: { "child.items": 2 } }),
	Effect.withSpan("child.run"),
);

await Effect.runPromise(program.pipe(Effect.provide(Telemetry)));
