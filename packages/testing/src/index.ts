/**
 * Private test support for the effected workspace: test depth, corpus sampling, growth measurement, span and metric capture, an OTLP capture client and a loopback OTLP collector, spawner faults, built import graphs and real child processes over the package sources.
 *
 * @packageDocumentation
 */

export type { CorpusEntry } from "./Corpus.js";
export { Corpus } from "./Corpus.js";
export type { TestDepth } from "./Depth.js";
export { Depth } from "./Depth.js";
export type { GrowthOptions, GrowthResult } from "./Growth.js";
export { Growth } from "./Growth.js";
export type { MetricSeries } from "./MetricSnapshot.js";
export { MetricSnapshot } from "./MetricSnapshot.js";
export type { ModuleGraphOptions, ModuleGraphRead, ModuleGraphResult } from "./ModuleGraph.js";
export { ModuleGraph } from "./ModuleGraph.js";
export type {
	OtlpAnyValue,
	OtlpAttributes,
	OtlpExportedLog,
	OtlpExportedSpan,
	OtlpKeyValue,
	OtlpRawSpan,
	OtlpRequest,
	OtlpSpanKind,
} from "./OtlpCapture.js";
export { OtlpCapture } from "./OtlpCapture.js";
export type { OtlpCollectorUntilOptions } from "./OtlpCollector.js";
export { OtlpCollector, OtlpCollectorServer, OtlpCollectorTimeout } from "./OtlpCollector.js";
export type { SourceProcessOptions, SourceProcessResult } from "./SourceProcess.js";
export { SourceProcess } from "./SourceProcess.js";
export type {
	CapturedSpan,
	SpanAncestorsOptions,
	SpanCaptureOptions,
	SpanCaptureShape,
	SpanOutcome,
} from "./SpanCapture.js";
export { SpanCapture } from "./SpanCapture.js";
export { SpawnFaults } from "./SpawnFaults.js";
export type { TypesDiffer, TypesMatch } from "./TypeEquality.js";
export { assertNotSame, assertSame } from "./TypeEquality.js";
