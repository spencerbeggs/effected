/**
 * Telemetry helpers for libraries that open their own spans and declare their
 * own metrics: keep a span's success value, or its whole exit, away from the
 * tracer, record subprocess metrics, and read an error's type and message
 * without throwing. Nothing here opens a span or declares an instrument. No
 * `node:` import, so it runs on Cloudflare Workers.
 *
 * @packageDocumentation
 */

/** The message a preserved cause chain carries. */
export * as CauseMessage from "./CauseMessage.js";
/** The `error.type` of a failed effect. */
export * as ErrorType from "./ErrorType.js";
/** Keeps a span's success value from the tracer. */
export * as SpanSeal from "./SpanSeal.js";
/** Keeps a span's whole exit from the tracer. */
export * as SpanVeil from "./SpanVeil.js";
/** Records subprocess metrics on the caller's instruments. */
export * as SpawnMetrics from "./SpawnMetrics.js";
