import * as Schema from "effect/Schema";

/**
 * A message body read as text is not valid UTF-8.
 *
 * @remarks
 * `ResponseBody.readLimitedText` decodes strictly: a malformed byte sequence
 * fails here rather than turning into U+FFFD, so a body that is not text
 * never reaches a parser that would misread it. `cause` is the decoder's own
 * error, unchanged.
 *
 * @public
 */
export class HttpBodyDecodeError extends Schema.TaggedError<HttpBodyDecodeError>()("HttpBodyDecodeError", {
	/** The error the UTF-8 decoder threw. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return "the body is not valid UTF-8";
	}
}
