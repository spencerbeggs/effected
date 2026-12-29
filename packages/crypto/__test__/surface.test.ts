import { assert, describe, it } from "@effect/vitest";
import * as ConstantTime from "../src/ConstantTime.js";
import * as DriftDecision from "../src/DriftDecision.js";
import * as Fingerprint from "../src/Fingerprint.js";
import * as Hmac from "../src/Hmac.js";
import * as HttpRedaction from "../src/HttpRedaction.js";
import * as Crypto from "../src/index.js";
import * as MessageDigest from "../src/MessageDigest.js";
import * as Sha256Hex from "../src/Sha256Hex.js";
import * as SigV4 from "../src/SigV4.js";
import * as StableJson from "../src/StableJson.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("ConstantTime exports its two comparisons", () => {
		assert.deepStrictEqual(keys(ConstantTime), ["equal", "secretsEqual"]);
	});
	it("DriftDecision exports the union under its own name, and its cases", () => {
		assert.deepStrictEqual(keys(DriftDecision), ["DriftApply", "DriftDecision", "DriftDetected", "DriftUnchanged"]);
	});
	it("Fingerprint exports the hash, its text, the decision and its error", () => {
		assert.deepStrictEqual(keys(Fingerprint), ["FingerprintError", "canonicalizeResult", "decide", "fromUnknown"]);
	});
	it("Hmac exports sign and verify", () => {
		assert.deepStrictEqual(keys(Hmac), ["sign", "verify"]);
	});
	it("HttpRedaction exports one scrub per kind of value", () => {
		assert.deepStrictEqual(keys(HttpRedaction), [
			"cause",
			"error",
			"isSensitiveHeader",
			"request",
			"response",
			"text",
			"url",
		]);
	});
	it("MessageDigest exports digest", () => {
		assert.deepStrictEqual(keys(MessageDigest), ["digest"]);
	});
	it("Sha256Hex exports the schema under its own name", () => {
		assert.deepStrictEqual(keys(Sha256Hex), ["Sha256Hex"]);
	});
	it("SigV4 exports the signing steps, the payload constants and its two errors", () => {
		assert.deepStrictEqual(keys(SigV4), [
			"EMPTY_PAYLOAD_HASH",
			"SigV4EncodingError",
			"SigV4PathError",
			"UNSIGNED_PAYLOAD",
			"canonicalize",
			"encodePath",
			"sign",
			"signingKey",
		]);
	});
	it("StableJson exports the encoder, its depth cap and its error", () => {
		assert.deepStrictEqual(keys(StableJson), ["MAX_DEPTH", "StableJsonError", "encodeResult"]);
	});
	it("an error is one class whether reached from the root or its module", () => {
		assert.isFunction(SigV4.SigV4PathError);
		assert.strictEqual(Crypto.SigV4.SigV4PathError, SigV4.SigV4PathError);
		assert.strictEqual(Crypto.SigV4.SigV4EncodingError, SigV4.SigV4EncodingError);
		assert.strictEqual(Crypto.Fingerprint.FingerprintError, Fingerprint.FingerprintError);
		assert.strictEqual(Crypto.StableJson.StableJsonError, StableJson.StableJsonError);
	});
});
