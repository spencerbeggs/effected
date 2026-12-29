/**
 * The schema of a SHA-256 digest written as lower-case hexadecimal, decoded
 * from either case. Pure: it computes no digest and needs no service.
 *
 * @packageDocumentation
 */

import type * as Brand from "effect/Brand";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

/**
 * A SHA-256 digest as 64 hexadecimal digits in lower case, with no algorithm
 * prefix.
 *
 * @remarks
 * Decoding accepts the 64 digits in any case and lowers them, so a digest
 * copied from a checksum file or a tool that prints upper case compares equal
 * to the one this kit computes; encoding writes lower case. Nothing else is
 * accepted: no `sha256:` prefix, no surrounding whitespace, no other length.
 * Core's `Digest.digestHex` (`effect/crypto`) already returns lower case, so
 * its output decodes unchanged.
 *
 * The decoded value is branded `Sha256Hex`. `Sha256Hex.Sha256Hex.make` builds one from
 * a string already in lower case and throws on anything else, because it
 * checks the decoded side; to normalise untrusted text, decode it. A
 * synchronous caller uses core's `Schema.decodeUnknownResult(Sha256Hex.Sha256Hex)` or
 * `Schema.decodeUnknownOption(Sha256Hex.Sha256Hex)`, and `Schema.is(Sha256Hex.Sha256Hex)` asks
 * whether a value is already the lower-case form.
 *
 * @example
 * ```ts
 * import { Sha256Hex } from "@effected/crypto";
 * import { Schema } from "effect";
 *
 * const digest = Schema.decodeUnknownOption(Sha256Hex.Sha256Hex)("E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855");
 * // Option.some("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * ```
 *
 * @public
 */
export const Sha256Hex: Schema.decodeTo<Schema.brand<Schema.String, "Sha256Hex">, Schema.String> = Schema.String.check(
	// The pattern alone pins the length: a separate length check would only publish core's loose
	// `minLength: 32` (half the length, since JSON Schema counts code points) in every consumer's document.
	Schema.isPattern(/^[0-9A-Fa-f]{64}$/u),
)
	.annotate({ expected: "a SHA-256 digest as 64 hexadecimal digits" })
	.pipe(
		Schema.decodeTo(
			Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u)).pipe(Schema.brand("Sha256Hex")),
			SchemaTransformation.toLowerCase(),
		),
	);

/**
 * A SHA-256 digest as 64 lower-case hexadecimal digits, as {@link (Sha256Hex:variable)} decodes it.
 *
 * @public
 */
export type Sha256Hex = string & Brand.Brand<"Sha256Hex">;
