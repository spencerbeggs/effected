/**
 * Test tooling for a program's telemetry: `SpanCapture`, a capturing tracer as a one-call wrapper and as a layer, and
 * `MetricSnapshot`, an isolated metric registry and its readers. A test asserts the spans and the metrics a program
 * emits with them.
 *
 * @remarks
 * This entry imports `effect` from the project that imports it, and never the copy the `effected` command runs on.
 * A capturing tracer and a metric registry only see the program under test when both run on one copy of `effect`, so
 * the project declares `effect` itself, in the same `package.json` that declares `@effected/plugin`.
 *
 * @packageDocumentation
 */
export {
	type CapturedSpan,
	type MetricSeries,
	MetricSnapshot,
	SpanCapture,
	type SpanCaptureShape,
	type SpanOutcome,
} from "@effected/testing";
