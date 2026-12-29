import * as SpanSeal from "@effected/telemetry/SpanSeal";
import type { CryptoError } from "effect/crypto";
import { Mac } from "effect/crypto";
import * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import { messageBytes, secretBytes } from "./internal/bytes.js";
import { decodeBytes, encodeBytes } from "./internal/encoding.js";
import { hmacBytes, macAlgorithm } from "./internal/hmac.js";
import { Attr } from "./internal/telemetry.js";

/**
 * The hash an HMAC is computed over.
 *
 * @public
 */
export type HmacAlgorithm = "SHA-256" | "SHA-512";

/**
 * How an HMAC is returned, or how a received one is encoded.
 *
 * @remarks
 * - `bytes` — the raw `Uint8Array`.
 * - `hex` — lower-case hexadecimal.
 * - `base64` — RFC 4648 base64, padded.
 * - `base64url` — RFC 4648 base64url, unpadded.
 *
 * @public
 */
export type HmacEncoding = "bytes" | "hex" | "base64" | "base64url";

/**
 * The string encodings of an HMAC: every {@link HmacEncoding} but `bytes`.
 *
 * @public
 */
export type HmacStringEncoding = Exclude<HmacEncoding, "bytes">;

/**
 * HMAC key material: raw bytes, or a `Redacted` string used as its UTF-8
 * bytes.
 *
 * @public
 */
export type HmacKey = Uint8Array | Redacted.Redacted<string>;

/**
 * An HMAC message: bytes, a string, or a list of parts.
 *
 * @remarks
 * A string is its UTF-8 bytes. A list is the concatenation of its parts'
 * bytes, in order, so a prefix and a raw body are signed without the caller
 * building the joined buffer, and never through a decoded string.
 *
 * @public
 */
export type HmacMessage = Uint8Array | string | ReadonlyArray<Uint8Array | string>;

/**
 * What every HMAC operation takes: the hash, the key and the message.
 *
 * @public
 */
export interface HmacInput {
	/** The hash the HMAC is computed over. */
	readonly algorithm: HmacAlgorithm;
	/** The key. A `Redacted` is read only when the key is imported. */
	readonly key: HmacKey;
	/** The message; see {@link HmacMessage}. */
	readonly message: HmacMessage;
}

/**
 * The input to {@link Hmac.sign} for a raw-bytes HMAC.
 *
 * @public
 */
export interface HmacSignBytesOptions extends HmacInput {
	/** `bytes`, the default. */
	readonly encoding?: "bytes";
}

/**
 * The input to {@link Hmac.sign} for an encoded-string HMAC.
 *
 * @public
 */
export interface HmacSignStringOptions extends HmacInput {
	/** The output encoding. */
	readonly encoding: HmacStringEncoding;
}

/**
 * The input to {@link Hmac.sign}.
 *
 * @public
 */
export type HmacSignOptions = HmacSignBytesOptions | HmacSignStringOptions;

/**
 * The input to {@link Hmac.verify} for a signature held as raw bytes.
 *
 * @public
 */
export interface HmacVerifyBytesOptions extends HmacInput {
	/** The received signature. */
	readonly signature: Uint8Array;
}

/**
 * The input to {@link Hmac.verify} for a signature held as an encoded string.
 *
 * @public
 */
export interface HmacVerifyStringOptions extends HmacInput {
	/** The received signature, encoded as `encoding` says. */
	readonly signature: string;
	/** How `signature` is encoded. */
	readonly encoding: HmacStringEncoding;
}

/**
 * The input to {@link Hmac.verify}.
 *
 * @public
 */
export type HmacVerifyOptions = HmacVerifyBytesOptions | HmacVerifyStringOptions;

const signAny = Effect.fn("effected.crypto.Hmac.sign")(function* (options: HmacSignOptions) {
	yield* Effect.annotateCurrentSpan(Attr.algorithm, options.algorithm);
	const mac = yield* hmacBytes(options.algorithm, secretBytes(options.key), messageBytes(options.message));
	return encodeBytes(mac, options.encoding ?? "bytes");
}, SpanSeal.seal);

function sign(options: HmacSignBytesOptions): Effect.Effect<Uint8Array, CryptoError.CryptoError, Mac.Mac>;
function sign(options: HmacSignStringOptions): Effect.Effect<string, CryptoError.CryptoError, Mac.Mac>;
function sign(options: HmacSignOptions): Effect.Effect<Uint8Array | string, CryptoError.CryptoError, Mac.Mac> {
	return signAny(options);
}

const verify = Effect.fn("effected.crypto.Hmac.verify")(function* (options: HmacVerifyOptions) {
	yield* Effect.annotateCurrentSpan(Attr.algorithm, options.algorithm);
	// The key first: an empty key fails whatever the signature looks like.
	const key = yield* Mac.key(macAlgorithm(options.algorithm), secretBytes(options.key));
	// A signature that does not decode is a wrong signature, not an error.
	const received =
		"encoding" in options ? decodeBytes(options.signature, options.encoding) : Result.succeed(options.signature);
	if (Result.isFailure(received)) return false;
	const mac = yield* Mac.Mac;
	return yield* mac.verify(key, received.success, messageBytes(options.message));
}, SpanSeal.seal);

/**
 * HMAC sign and verify (RFC 2104) with SHA-256 or SHA-512, over core's `Mac`
 * service.
 *
 * @remarks
 * Both require `Mac.Mac` (`effect/crypto`) in `R`: provide `Mac.layerWebCrypto`
 * with `SecureRandom.layerWebCrypto` (Node, Workers, any runtime with
 * WebCrypto) or a platform family layer such as `NodeCrypto.layerMac`. What
 * this adds over `Mac` is the input and output shape: `Redacted` keys, string
 * and multi-part messages, hex and base64 encodings, and a received signature
 * that does not decode answering `false`.
 *
 * Both fail with core's `CryptoError` (`effect/crypto`) when the key is
 * refused — reason `InvalidKey` for an empty key. On the WebCrypto layer, a
 * runtime with no `crypto.subtle` is a defect: the effect dies rather than
 * failing. The span carries the algorithm, never the key or the MAC.
 *
 * @public
 */
export class Hmac {
	private constructor() {}

	/**
	 * Compute the HMAC of `message` under `key`.
	 *
	 * @remarks
	 * Returns raw bytes unless `encoding` names a string form: `hex` (lower
	 * case), `base64` (padded) or `base64url` (unpadded). A list `message` is
	 * signed as its parts' bytes joined in order. Requires `Mac.Mac` in `R`;
	 * an empty key fails with `CryptoError` (`InvalidKey`).
	 *
	 * On `Mac.layerWebCrypto`, `sign` is truly asynchronous: the effect
	 * suspends on a promise, not a scheduled fiber, so a test that forks it and
	 * then adjusts `TestClock` can race or hang. Await it, or gate the clock on
	 * a latch.
	 *
	 * @public
	 */
	static readonly sign: {
		(options: HmacSignBytesOptions): Effect.Effect<Uint8Array, CryptoError.CryptoError, Mac.Mac>;
		(options: HmacSignStringOptions): Effect.Effect<string, CryptoError.CryptoError, Mac.Mac>;
	} = sign;

	/**
	 * Whether `signature` is the HMAC of `message` under `key`.
	 *
	 * @remarks
	 * Checked with `Mac.verify`, which compares in constant time and answers
	 * `false` for a signature of the wrong length. A string signature is
	 * decoded per `encoding` first; one that does not decode answers `false`
	 * rather than failing. Hex is accepted in either case. Requires `Mac.Mac`
	 * in `R`; an empty key fails with `CryptoError` (`InvalidKey`).
	 *
	 * Truly asynchronous on `Mac.layerWebCrypto`, as {@link Hmac.sign} is: a
	 * forked verify does not finish under `TestClock` adjustment alone; await
	 * it or use a latch.
	 *
	 * @public
	 */
	static readonly verify: (options: HmacVerifyOptions) => Effect.Effect<boolean, CryptoError.CryptoError, Mac.Mac> =
		verify;
}
