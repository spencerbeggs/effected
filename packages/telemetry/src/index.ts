/**
 * Telemetry helpers for libraries that open their own spans and declare their
 * own metrics: keep a span's success value, or its whole exit, away from the
 * tracer, record subprocess metrics, and read an error's type and message
 * without throwing. Nothing here opens a span or declares an instrument. No
 * `node:` import, so it runs on Cloudflare Workers.
 *
 * @packageDocumentation
 */

export { causeMessage } from "./CauseMessage.js";
export { errorTypeOf } from "./ErrorType.js";
export { sealSpan } from "./SpanSeal.js";
export { catchCauseAlways, mapCauseValues, unveil, unveiled, veil } from "./SpanVeil.js";
export type { SpawnExitClass, SpawnInstruments } from "./SpawnMetrics.js";
export { observeExit, observeExitStatus, observeSpawn } from "./SpawnMetrics.js";
