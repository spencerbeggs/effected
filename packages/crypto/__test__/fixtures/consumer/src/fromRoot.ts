import type { Hmac } from "@effected/crypto";
import { Fingerprint, MessageDigest, Sha256Hex, SigV4, StableJson } from "@effected/crypto";
import { Schema } from "effect";

// No return annotations: the emitted declarations have to name the errors, the schemas and the types themselves.
export const fingerprint = (value: unknown) => Fingerprint.fromUnknown(value);
export const plan = (live: string, desired: string) => Fingerprint.decide({ live, desired });
export const encoded = (value: unknown) => StableJson.encodeResult(value);
export const canonical = (request: SigV4.Request, credentials: SigV4.Credentials) =>
	SigV4.canonicalize(request, credentials);
export const hashed = (message: Hmac.Message) =>
	MessageDigest.digest({ algorithm: "SHA-256", message, encoding: "hex" });
export const digest = Schema.Struct({ digest: Sha256Hex.Sha256Hex });
