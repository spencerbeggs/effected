import * as Schema from "effect/Schema";

/**
 * A value handed to `StableJson.encode` has no stable JSON text.
 *
 * @remarks
 * Raised for a `bigint`, a function or symbol anywhere, a top-level or array-element
 * `undefined`, a non-finite number, a cycle, a value nested deeper than 256 levels, a getter
 * that throws, and any object that is neither an array nor a plain object (a `Date`, a `Map`, a
 * `Set`, a typed array, a class instance, an Effect data type such as `Option`). `path` locates
 * the offending value as a JSON-pointer-like string (`""` is the root, `/rules/0/name` a nested
 * member), and `detail` says what was found there. The text is decided by its input, so this is
 * caller input: recover with `Effect.catchTag("StableJsonError", ...)`, or match `_tag` on a
 * `Result`'s failure.
 *
 * @public
 */
export class StableJsonError extends Schema.TaggedError<StableJsonError>()("StableJsonError", {
	/** Where the offending value sits: `""` for the root, `/a/0` for a nested member. */
	path: Schema.String,
	/** What was found there, such as `a bigint`, `undefined` or `a cycle`. */
	detail: Schema.String,
}) {
	override get message(): string {
		const where = this.path === "" ? "the root" : JSON.stringify(this.path);
		return `cannot encode ${where} as stable JSON: ${this.detail} has no stable JSON form`;
	}
}
