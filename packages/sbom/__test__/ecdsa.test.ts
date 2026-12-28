// `node:crypto` is the independent oracle here: it parses the PEM and verifies
// the DER signature with code this package does not share.

import { createPublicKey, verify } from "node:crypto";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vitest";
import { generateEphemeralKey, p1363ToDer } from "../src/internal/ecdsa.js";

/** `r || s`, each left-padded with zeros to `width` bytes. */
const p1363 = (r: ReadonlyArray<number>, s: ReadonlyArray<number>, width = 32): Uint8Array => {
	const signature = new Uint8Array(width * 2);
	signature.set(r, width - r.length);
	signature.set(s, width * 2 - s.length);
	return signature;
};

describe("p1363ToDer", () => {
	it("strips the padding from both integers", () => {
		assert.deepStrictEqual(
			p1363ToDer(p1363([0x01], [0x01])),
			Uint8Array.of(0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01),
		);
	});

	it("keeps an integer with its high bit set positive", () => {
		assert.deepStrictEqual(
			p1363ToDer(p1363([0x80], [0x01])),
			Uint8Array.of(0x30, 0x07, 0x02, 0x02, 0x00, 0x80, 0x02, 0x01, 0x01),
		);
	});

	it("encodes a zero integer as one zero byte", () => {
		assert.deepStrictEqual(
			p1363ToDer(p1363([], [0x01])),
			Uint8Array.of(0x30, 0x06, 0x02, 0x01, 0x00, 0x02, 0x01, 0x01),
		);
	});

	it("uses the long length form once the sequence passes 127 bytes", () => {
		// P-521 sized halves: two 66-byte integers make a 136-byte sequence.
		const full = new Array<number>(66).fill(0x01);
		const der = p1363ToDer(p1363(full, full, 66));
		assert.deepStrictEqual(der.slice(0, 5), Uint8Array.of(0x30, 0x81, 0x88, 0x02, 0x42));
		assert.strictEqual(der.length, 139);

		// Past 255 bytes the length takes two octets.
		const wide = new Array<number>(128).fill(0x01);
		assert.deepStrictEqual(p1363ToDer(p1363(wide, wide, 128)).slice(0, 4), Uint8Array.of(0x30, 0x82, 0x01, 0x06));
	});

	it("refuses an odd length", () => {
		assert.throws(() => p1363ToDer(new Uint8Array(63)), RangeError);
	});
});

describe("generateEphemeralKey", () => {
	const data = new TextEncoder().encode("DSSEv1 1 t 1 x");

	it.effect("signs DER that verifies against its own PEM public key", () =>
		Effect.gen(function* () {
			const key = yield* generateEphemeralKey;
			const signature = yield* key.sign(data);
			const publicKey = createPublicKey(key.publicKeyPem);
			assert.isTrue(verify("sha256", data, publicKey, signature));
			assert.isFalse(verify("sha256", new TextEncoder().encode("other"), publicKey, signature));
		}),
	);

	it.effect("writes the SPKI PEM with the PUBLIC KEY label and 64-character lines", () =>
		Effect.gen(function* () {
			const { publicKeyPem, publicKeyDer } = yield* generateEphemeralKey;
			const lines = publicKeyPem.split("\n");
			assert.strictEqual(lines[0], "-----BEGIN PUBLIC KEY-----");
			assert.strictEqual(lines[1]?.length, 64);
			// Node's own encoder is the reference for the whole text.
			assert.strictEqual(publicKeyPem, createPublicKey(publicKeyPem).export({ type: "spki", format: "pem" }));
			assert.deepStrictEqual(
				[...publicKeyDer],
				[...createPublicKey(publicKeyPem).export({ type: "spki", format: "der" })],
			);
		}),
	);

	it.effect("creates the private key non-extractable", () =>
		Effect.acquireUseRelease(
			Effect.sync(() => vi.spyOn(globalThis.crypto.subtle, "generateKey")),
			(spy) =>
				Effect.gen(function* () {
					yield* generateEphemeralKey;
					const pair = (yield* Effect.promise(async () => spy.mock.results[0]?.value)) as {
						readonly privateKey: CryptoKey;
					};
					assert.isFalse(pair.privateKey.extractable);
				}),
			(spy) => Effect.sync(() => spy.mockRestore()),
		),
	);

	it.effect("fails with CryptoFailure, keeping the cause, when WebCrypto rejects", () => {
		const cause = new Error("no curve");
		return Effect.acquireUseRelease(
			Effect.sync(() => vi.spyOn(globalThis.crypto.subtle, "generateKey").mockRejectedValue(cause)),
			() =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(generateEphemeralKey);
					assert.strictEqual(error._tag, "CryptoFailure");
					assert.strictEqual(error.cause, cause);
				}),
			(spy) => Effect.sync(() => spy.mockRestore()),
		);
	});

	it.effect("fails with CryptoFailure when signing rejects", () =>
		Effect.gen(function* () {
			const key = yield* generateEphemeralKey;
			const error = yield* Effect.acquireUseRelease(
				Effect.sync(() => vi.spyOn(globalThis.crypto.subtle, "sign").mockRejectedValue(new Error("refused"))),
				() => Effect.flip(key.sign(data)),
				(spy) => Effect.sync(() => spy.mockRestore()),
			);
			assert.strictEqual(error._tag, "CryptoFailure");
		}),
	);
});
