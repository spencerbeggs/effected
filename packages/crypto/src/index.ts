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
export { DriftApply, DriftDecision, DriftDetected, DriftUnchanged } from "./DriftDecision.js";
export type { FingerprintDecideInput } from "./Fingerprint.js";
export { Fingerprint } from "./Fingerprint.js";
export { FingerprintError } from "./FingerprintError.js";
export type {
	HashAlgorithm,
	HashDigestBytesOptions,
	HashDigestOptions,
	HashDigestStringOptions,
	HashEncoding,
	HashInput,
	HashMessage,
	HashStringEncoding,
} from "./Hash.js";
export { Hash } from "./Hash.js";
export type {
	HmacAlgorithm,
	HmacEncoding,
	HmacInput,
	HmacKey,
	HmacMessage,
	HmacSignBytesOptions,
	HmacSignOptions,
	HmacSignStringOptions,
	HmacStringEncoding,
	HmacVerifyBytesOptions,
	HmacVerifyOptions,
	HmacVerifyStringOptions,
} from "./Hmac.js";
export { Hmac } from "./Hmac.js";
/** Credential-free copies of core HTTP errors, requests and responses, for keeping as a cause. */
export * as HttpRedaction from "./HttpRedaction.js";
export { Sha256Hex } from "./Sha256Hex.js";
export type { SigV4Canonical, SigV4Credentials, SigV4Request, SigV4Signed } from "./SigV4.js";
export { SigV4 } from "./SigV4.js";
export { SigV4EncodingError } from "./SigV4EncodingError.js";
export { SigV4PathError } from "./SigV4PathError.js";
export { StableJson } from "./StableJson.js";
export { StableJsonError } from "./StableJsonError.js";
