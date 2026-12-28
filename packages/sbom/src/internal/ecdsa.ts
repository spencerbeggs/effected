// The ephemeral ECDSA P-256 key keyless signing uses, over WebCrypto.
//
// WebCrypto signs in IEEE P1363 form (`r || s`, fixed width) and Sigstore's
// services read ASN.1 DER, so every signature is re-encoded on the way out.

import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Schema from "effect/Schema";

/**
 * Raised when WebCrypto refuses to generate, export or sign with a key.
 *
 * @internal
 */
export class CryptoFailure extends Schema.TaggedError<CryptoFailure>()("CryptoFailure", {
	/** The underlying failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return "A WebCrypto operation failed";
	}
}

/**
 * A signing key that lives for one signature.
 *
 * @internal
 */
export interface EphemeralKey {
	/** The public key: SPKI in PEM, label `PUBLIC KEY`. */
	readonly publicKeyPem: string;
	/** The same key's DER: a SubjectPublicKeyInfo, as a certificate for the key holds it. */
	readonly publicKeyDer: Uint8Array;
	/** ECDSA over the SHA-256 of `data`, DER-encoded. */
	readonly sign: (data: Uint8Array) => Effect.Effect<Uint8Array, CryptoFailure>;
}

/** The DER length octets: one byte below 128, else a count byte and the length. */
const derLength = (length: number): ReadonlyArray<number> => {
	if (length < 0x80) return [length];
	if (length < 0x100) return [0x81, length];
	return [0x82, length >> 8, length & 0xff];
};

/** A DER INTEGER from unsigned big-endian bytes. */
const derInteger = (unsigned: Uint8Array): ReadonlyArray<number> => {
	const first = unsigned.findIndex((byte) => byte !== 0);
	const digits = first === -1 ? [0] : Array.from(unsigned.subarray(first));
	// DER integers are signed: a set high bit would read as negative.
	const value = (digits[0] ?? 0) >= 0x80 ? [0, ...digits] : digits;
	return [0x02, ...derLength(value.length), ...value];
};

/**
 * An IEEE P1363 signature (`r || s`) as the DER `SEQUENCE { r, s }`.
 *
 * Throws a `RangeError` when the length is odd, so the halves cannot be told apart.
 *
 * @internal
 */
export const p1363ToDer = (signature: Uint8Array): Uint8Array => {
	if (signature.length % 2 !== 0) {
		throw new RangeError(`A P1363 signature has an even length, got ${signature.length} bytes`);
	}
	const half = signature.length / 2;
	const body = [...derInteger(signature.subarray(0, half)), ...derInteger(signature.subarray(half))];
	return Uint8Array.from([0x30, ...derLength(body.length), ...body]);
};

const toPem = (spki: Uint8Array): string => {
	const lines = Base64.encode(spki).match(/.{1,64}/g) ?? [];
	return ["-----BEGIN PUBLIC KEY-----", ...lines, "-----END PUBLIC KEY-----", ""].join("\n");
};

const webCrypto = <A>(operation: () => Promise<A>): Effect.Effect<A, CryptoFailure> =>
	Effect.tryPromise({ try: operation, catch: (cause) => CryptoFailure.make({ cause }) });

/**
 * A fresh P-256 key pair whose private key cannot be exported.
 *
 * @internal
 */
export const generateEphemeralKey: Effect.Effect<EphemeralKey, CryptoFailure> = Effect.gen(function* () {
	const pair = yield* webCrypto(() =>
		globalThis.crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]),
	);
	const spki = yield* webCrypto(() => globalThis.crypto.subtle.exportKey("spki", pair.publicKey));
	const publicKeyDer = new Uint8Array(spki);

	return {
		publicKeyPem: toPem(publicKeyDer),
		publicKeyDer,
		sign: (data) =>
			// The copy gives WebCrypto's types a view over a plain `ArrayBuffer`.
			webCrypto(() =>
				globalThis.crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new Uint8Array(data)),
			).pipe(Effect.map((signature) => p1363ToDer(new Uint8Array(signature)))),
	};
});
