/**
 * UTF-8 text as bytes, through a schema.
 *
 * @packageDocumentation
 */

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { bytesToUtf8, utf8ToBytes } from "./internal/utf8.js";

/**
 * A `Uint8Array` codec over UTF-8 text: the last inch between a string-shaped
 * schema and a byte-valued store.
 *
 * @remarks
 * Core's Schema ships `Uint8ArrayFromBase64`, `Uint8ArrayFromBase64Url` and
 * `Uint8ArrayFromHex` — and **nothing for UTF-8**. `Schema.fromJsonString(schema)`
 * reaches `string` and stops there, so this codec supplies the last step from
 * text to the bytes a cache value is, without a hand-wired `TextEncoder` or
 * base64's 33% size premium.
 *
 * **Decoding** takes UTF-8 text to its bytes and always
 * succeeds; **encoding** takes bytes back to text and *fails* on malformed
 * UTF-8 rather than substituting replacement characters, so a corrupt value
 * stays distinguishable from a valid one that happens to contain `U+FFFD`.
 *
 * @example
 * ```ts
 * import { Utf8Bytes } from "@effected/store";
 * import { Schema } from "effect";
 *
 * const bytes = Schema.decodeSync(Utf8Bytes.FromString)("héllo"); // => Uint8Array of the UTF-8 bytes
 * const text = Schema.encodeSync(Utf8Bytes.FromString)(bytes); // => "héllo"
 * ```
 *
 * @public
 */
export const FromString: Schema.Codec<Uint8Array, string> = Schema.String.pipe(
	Schema.decodeTo(
		Schema.Uint8Array,
		SchemaTransformation.transformEffect<Uint8Array, string>({
			decode: (text: string) => Effect.succeed(utf8ToBytes(text)),
			encode: (bytes: Uint8Array) =>
				Option.match(bytesToUtf8(bytes), {
					onNone: () => Effect.fail(new SchemaIssue.InvalidValue({ message: "not valid UTF-8" }, bytes)),
					onSome: (text) => Effect.succeed(text),
				}),
		}),
	),
);
