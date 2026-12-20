/**
 * Test tooling for a program's telemetry: `SpanCapture`, a capturing tracer as a one-call wrapper and as a layer,
 * `MetricSnapshot`, an isolated metric registry and its readers, and `OtlpCollector`, a real OTLP/HTTP JSON collector
 * on a loopback port for a program that exports from a child process. A test asserts the spans, logs and metrics a
 * program emits with them. Beside them, `assertSame` and `assertNotSame` pin a type exactly: the typecheck enforces
 * them, and they do nothing at run time.
 *
 * @remarks
 * This entry imports `effect` from the project that imports it, and never the copy the `effected` command runs on.
 * A capturing tracer and a metric registry only see the program under test when both run on one copy of `effect`, so
 * the project declares `effect` itself, in the same `package.json` that declares `@effected/plugin`. `OtlpCollector`
 * serves on the `HttpServer` the test provides, such as `NodeHttpServer.layerTest` from `@effect/platform-node`.
 *
 * @packageDocumentation
 */
export {
	type CapturedSpan,
	type MetricSeries,
	MetricSnapshot,
	type OtlpAnyValue,
	type OtlpAttributes,
	OtlpCollector,
	OtlpCollectorServer,
	OtlpCollectorTimeout,
	type OtlpCollectorUntilOptions,
	type OtlpExportedLog,
	type OtlpExportedSpan,
	type OtlpKeyValue,
	type OtlpRawSpan,
	type OtlpRequest,
	type OtlpSpanKind,
	type SpanAncestorsOptions,
	SpanCapture,
	type SpanCaptureOptions,
	type SpanCaptureShape,
	type SpanOutcome,
	type TypesDiffer,
	type TypesMatch,
	assertNotSame,
	assertSame,
} from "@effected/testing";
