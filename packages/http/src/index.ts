/**
 * Bounded reads of an HTTP message body over core `effect/http`: refuse a
 * `content-length` over a byte cap before reading, stop the body stream as
 * soon as it passes the cap, and fail with a typed error that carries the
 * limit. No `node:` import, so it runs on Cloudflare Workers.
 *
 * @packageDocumentation
 */

export type { HttpBodyReadOptions } from "./HttpBody.js";
export { HttpBody } from "./HttpBody.js";
export { HttpBodyDecodeError } from "./HttpBodyDecodeError.js";
export { HttpBodyTooLargeError } from "./HttpBodyTooLargeError.js";
