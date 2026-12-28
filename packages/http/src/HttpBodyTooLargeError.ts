import * as Schema from "effect/Schema";

/**
 * A message body is larger than the cap a bounded read allows.
 *
 * @remarks
 * `reason` tells the two refusals apart. `"declared"` means the message's
 * `content-length` header named more than `maxBytes`, so not a byte of the
 * body was read; `declaredBytes` holds the value it named. `"streamed"` means
 * the header was absent, malformed or understated, and the body stream ran
 * past `maxBytes` while it was read; reading stopped at the chunk that
 * crossed the cap, so how much more the sender had is unknown and no count
 * is kept.
 *
 * `ResponseBody.readLimited` and `ResponseBody.readLimitedText` raise it.
 *
 * @public
 */
export class HttpBodyTooLargeError extends Schema.TaggedError<HttpBodyTooLargeError>()("HttpBodyTooLargeError", {
	/** The cap the read allowed, in bytes. */
	maxBytes: Schema.Number,
	/** `"declared"` for a refused `content-length`, `"streamed"` for a body that ran past the cap. */
	reason: Schema.Literals(["declared", "streamed"]),
	/**
	 * The byte count the `content-length` header declared; present only when `reason` is `"declared"`. A count past
	 * `Number.MAX_SAFE_INTEGER` is held to the nearest number; the refusal itself compared it exactly.
	 */
	declaredBytes: Schema.optionalKey(Schema.Number),
}) {
	override get message(): string {
		return this.reason === "declared"
			? `the body declares ${this.declaredBytes ?? "more than the allowed"} bytes, over the ${this.maxBytes} byte limit`
			: `the body is larger than the ${this.maxBytes} byte limit`;
	}
}
