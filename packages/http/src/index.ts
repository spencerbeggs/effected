/**
 * HTTP helpers over core `effect/http` that every kit package shares: bounded
 * reads of a message body that refuse a `content-length` over a byte cap and
 * stop the body stream as soon as it passes the cap, the outbound HTTP metric
 * family's recording, and a client that sends no trace context. No `node:`
 * import, so it runs on Cloudflare Workers.
 *
 * @packageDocumentation
 */

/** Records the outbound HTTP metric family on the caller's instruments. */
export * as HttpMetrics from "./HttpMetrics.js";
/** A client that sends no trace context to a third party. */
export * as HttpTracing from "./HttpTracing.js";
/** Bounded reads of an HTTP message body, and the errors they fail with. */
export * as ResponseBody from "./ResponseBody.js";
