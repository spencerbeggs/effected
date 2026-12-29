/**
 * HMAC, message digests, constant-time comparison and AWS SigV4 request
 * signing, safe for Cloudflare Workers. Every HMAC comes from core's `Mac.Mac` and every digest
 * from core's `Digest.Digest` (`effect/crypto`), both required in `R`; a
 * failure is core's `CryptoError`.
 * `Fingerprint` hashes a canonical JSON text for three-way drift detection, and
 * `Sha256Hex` is the schema of a SHA-256 digest written as lower-case hex.
 * `StableJson` is the one canonical JSON text of a JSON value, for an identity
 * or a cache key.
 *
 * @packageDocumentation
 */

/** Comparison of digests and secrets whose running time does not depend on where they differ. */
export * as ConstantTime from "./ConstantTime.js";
/** The outcome of a three-way drift comparison, and its three cases. */
export * as DriftDecision from "./DriftDecision.js";
/** Stable fingerprints of JSON-shaped values, and the drift decision built on them. */
export * as Fingerprint from "./Fingerprint.js";
/** HMAC sign and verify with SHA-256 or SHA-512, in bytes, hex, base64 or base64url. */
export * as Hmac from "./Hmac.js";
/** Credential-free copies of core HTTP errors, requests and responses, for keeping as a cause. */
export * as HttpRedaction from "./HttpRedaction.js";
/** Message digests in bytes, hex, base64 or base64url. */
export * as MessageDigest from "./MessageDigest.js";
/** The schema of a SHA-256 digest written as lower-case hexadecimal. */
export * as Sha256Hex from "./Sha256Hex.js";
/** AWS Signature Version 4 request signing, for S3 and S3-compatible stores. */
export * as SigV4 from "./SigV4.js";
/** One canonical JSON text per JSON value, for an identity, a cache key or a digest input. */
export * as StableJson from "./StableJson.js";
