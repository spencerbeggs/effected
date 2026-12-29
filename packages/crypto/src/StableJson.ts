/**
 * One canonical JSON text per JSON value: sorted keys, no whitespace, and nothing that two
 * different values could share. For an identity, a cache key or a digest input.
 *
 * @remarks
 * The rules:
 *
 * - **Object keys are sorted at every depth**, by UTF-16 code units, so two objects that differ
 *   only in key order encode alike. Numeric-like keys sort lexicographically: `"10"` before `"2"`.
 * - **Array order is kept.**
 * - **An `undefined` object member is dropped**, so an absent key and an explicitly undefined key
 *   encode alike.
 * - **Everything else must be JSON data.** A string, a finite number, a boolean, `null`, an array
 *   or a plain object (one whose prototype is `Object.prototype` or `null`). Anything else is
 *   refused with {@link StableJsonError} rather than coerced: a `bigint`, a function, a symbol, a
 *   non-finite number, an `undefined` array element or root, a cycle, a getter that throws, and
 *   any other object, a `Date` and a class instance included, whatever `toJSON` it carries.
 *   Encode a domain value to plain JSON first, for example with its `Schema`.
 * - **Nesting is capped at 256 levels**, counting the root as 0, so a hostile value cannot make
 *   the walk run away.
 *
 * Strings and numbers are written as `JSON.stringify` writes them, and there is no whitespace.
 *
 * It is `Fingerprint`'s walk under stricter rules. `Fingerprint` follows `JSON.stringify` where
 * that is faithful, so it accepts a `Date` as its ISO string and writes an `undefined` array
 * element as `null`, which lets two different values share a text; drift detection wants that,
 * and an identity does not. It is not RFC 8785 either: `JsoncFingerprint` in `@effected/jsonc`
 * refuses an `undefined` member where this drops it. And it is not `@effected/schemastore`'s
 * `CanonicalJson`, a file formatter that keeps key insertion order.
 *
 * Pure and synchronous, so it has no `Effect` form. Hash the text with core `Digest`, or with
 * `MessageDigest.digest` from this package.
 *
 * @example
 * ```ts
 * import { StableJson } from "@effected/crypto";
 *
 * StableJson.encodeResult({ b: [2, 1], a: undefined, c: { y: 1, x: 2 } });
 * // Result.succeed('{"b":[2,1],"c":{"x":2,"y":1}}')
 * StableJson.encodeResult({ when: new Date(0) });
 * // Result.fail(StableJsonError { path: "/when", detail: "a Date (encode it to plain JSON first)" })
 * ```
 *
 * @packageDocumentation
 */

import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { STRICT_MAX_DEPTH, strictText } from "./internal/canonical.js";

/**
 * A value handed to `StableJson.encodeResult` has no stable JSON text.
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

/**
 * How deep a value may sit, counting the root as 0: 256.
 *
 * @public
 */
export const MAX_DEPTH: number = STRICT_MAX_DEPTH;

/**
 * The stable JSON text of a value, or why it has none.
 *
 * @param value - A JSON value.
 * @returns A `Result` succeeding with the text, or failing with {@link StableJsonError}.
 *
 * @public
 */
export const encodeResult = (value: unknown): Result.Result<string, StableJsonError> =>
	Result.mapError(strictText(value), ({ path, detail }) => new StableJsonError({ path, detail }));
