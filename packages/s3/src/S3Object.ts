/**
 * What the object operations answer: an object, its metadata and the result of a
 * write.
 *
 * @packageDocumentation
 */

import * as Schema from "effect/Schema";
import { S3ObjectHead } from "./internal/objectHead.js";

export { S3ObjectHead, S3PutResult } from "./internal/objectHead.js";

/**
 * An object and its metadata, as `get` answers it.
 *
 * @remarks
 * For a ranged `get`, `body` is the requested range, `contentLength` its size and
 * `contentRange` the `Content-Range` header (`bytes 0-9/1234`).
 *
 * @public
 */
export class S3Object extends Schema.Class<S3Object>("S3Object")({
	...S3ObjectHead.fields,
	/** The object's bytes, or the requested range of them. */
	body: Schema.Uint8Array,
	/** The `Content-Range` header of a ranged `get`. */
	contentRange: Schema.optionalKey(Schema.String),
}) {
	/** The body decoded as UTF-8, with any invalid sequence replaced by U+FFFD. */
	get text(): string {
		return new TextDecoder().decode(this.body);
	}
}
