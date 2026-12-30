/**
 * A minimal S3-compatible object client: conditional put, get, head, delete and a
 * strict ListObjectsV2, signed with `@effected/crypto`'s SigV4 over core
 * `HttpClient`, `Digest` and `Mac`, with no `node:` import, so it runs on Workers.
 *
 * @packageDocumentation
 */

/** The client of one bucket: its service, `make`, `layer` and the errors. */
export * as S3Client from "./S3Client.js";
/** One page of a listing, and the object entries on it. */
export * as S3ListPage from "./S3ListPage.js";
/** An object, its metadata and the result of a write. */
export * as S3Object from "./S3Object.js";
