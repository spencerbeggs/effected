/**
 * JSONC text to a value or an AST and a value to JSON text, with the errors and options of both: parsing, stringifying,
 * comment stripping, semantic equality and the string codecs that decode straight into a domain schema.
 *
 * Parsing and stringifying are synchronous, so each has a `Result` form (`parseResult`, `parseTreeResult`,
 * `stringifyResult`) that the traced `Effect` form is defined by. {@link Jsonc.stripComments}, {@link Jsonc.equals} and
 * {@link Jsonc.equalsValue} are pure and cannot fail.
 *
 * @example
 * ```ts
 * import { Jsonc } from "@effected/jsonc";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const value = yield* Jsonc.parse('{ "port": 3000 // dev\n }');
 *   return value; // { port: 3000 }
 * });
 * ```
 *
 * @packageDocumentation
 */

// Cycle firewall: the internal parser returns raw error records
// (`{ code, offset, length }`), `internal/parseErrorDetail.ts` maps them into
// `ParseErrorDetail` and this module builds the aggregate `JsoncParseError`. The
// dependency edge runs from here to the internals only, so `noImportCycles`
// stays satisfied.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { MAX_NESTING_DEPTH } from "./internal/limits.js";
import type { JsoncNode } from "./internal/node.js";
import { ParseErrorDetail, toDetails } from "./internal/parseErrorDetail.js";
import type { ParseFlags } from "./internal/parser.js";
import { parseTree as parseTreeInternal, parseValue as parseValueInternal } from "./internal/parser.js";
import type { SyntaxKind } from "./internal/scanner.js";
import { createScanner } from "./internal/scanner.js";

export { ParseErrorCode, ParseErrorDetail } from "./internal/parseErrorDetail.js";

/**
 * Error-recovery parse failure: aggregates every {@link Jsonc.ParseErrorDetail}
 * encountered, so a single failure reports the whole batch. Raised by
 * {@link Jsonc.parse}, {@link Jsonc.parseTree} and the decode direction of the
 * schema factories.
 *
 * @remarks
 * The `message` renders each detail's position 1-based
 * (`line + 1:character + 1`) for human readers — a CLI printing this string
 * shows the line/column a person counts in their editor. The structured
 * {@link Jsonc.ParseErrorDetail} `line`/`character` fields stay 0-based (LSP
 * convention); the offset applies to the rendered message only.
 *
 * @public
 */
export class JsoncParseError extends Schema.TaggedError<JsoncParseError>()("JsoncParseError", {
	errors: Schema.Array(ParseErrorDetail),
	input: Schema.String,
}) {
	override get message(): string {
		const count = this.errors.length;
		const summary = this.errors.map((e) => `${e.code} at ${e.line + 1}:${e.character + 1}`).join("; ");
		return `JSONC parse failed with ${count} error${count === 1 ? "" : "s"}: ${summary}`;
	}
}

/**
 * Options controlling parse behavior. All fields are omissible.
 *
 * - `disallowComments` — reject line and block comments as a parse error
 *   instead of the JSONC default of allowing them. Defaults to `false`.
 * - `allowTrailingComma` — accept a trailing comma before a closing `}`/`]`.
 *   Defaults to `true` — the deliberate JSONC-convention default, differing
 *   from Microsoft's parser (which defaults to `false`).
 * - `allowEmptyContent` — treat empty or whitespace/comment-only input as
 *   valid, yielding `Option.none()` from {@link Jsonc.parseTree} instead of a
 *   `ValueExpected` parse error. Defaults to `false`.
 *
 * @public
 */
export class ParseOptions extends Schema.Class<ParseOptions>("JsoncParseOptions")({
	disallowComments: Schema.optionalKey(Schema.Boolean),
	allowTrailingComma: Schema.optionalKey(Schema.Boolean),
	allowEmptyContent: Schema.optionalKey(Schema.Boolean),
}) {}

/**
 * The public stringify-error code vocabulary, appearing as the `code` field of
 * {@link Jsonc.JsoncStringifyError}:
 *
 * - `CircularReference` — the value contains a reference cycle, so no finite
 *   JSON text exists for it.
 * - `BigIntValue` — the value contains a `bigint` (anywhere, top-level or
 *   nested), which JSON cannot represent.
 * - `TopLevelUnrepresentable` — the top-level value (`undefined`, a function
 *   or a symbol) serializes to no output at all.
 *
 * @public
 */
export const StringifyErrorCode = Schema.Literals(["CircularReference", "BigIntValue", "TopLevelUnrepresentable"]);

/**
 * The union of all JSONC stringify-error code string literals.
 *
 * @public
 */
export type StringifyErrorCode = typeof StringifyErrorCode.Type;

/**
 * Options controlling stringify behavior. All fields are omissible; the
 * vocabulary matches `JsoncEdit.FormattingOptions`.
 *
 * - `tabSize` — the indent width in spaces when `insertSpaces` is `true`.
 *   Defaults to `2`; `0` produces compact single-line output.
 * - `insertSpaces` — indent with spaces (`tabSize` of them) when `true`, or a
 *   single tab character when `false`. Defaults to `true`.
 *
 * @public
 */
export class StringifyOptions extends Schema.Class<StringifyOptions>("JsoncStringifyOptions")({
	tabSize: Schema.optionalKey(Schema.Number),
	insertSpaces: Schema.optionalKey(Schema.Boolean),
}) {}

/**
 * Stringification failure: a `Jsonc.StringifyErrorCode` naming the
 * failure mode, a human-readable `detail` (the engine's message for thrown
 * cases — on V8 the circular-reference message includes the offending property
 * path), and the offending `value`. Raised by {@link Jsonc.stringify},
 * {@link Jsonc.stringifyResult} and the encode direction of the schema
 * factories.
 *
 * @public
 */
export class JsoncStringifyError extends Schema.TaggedError<JsoncStringifyError>()("JsoncStringifyError", {
	code: StringifyErrorCode,
	detail: Schema.String,
	value: Schema.Unknown,
}) {
	override get message(): string {
		return `JSONC stringify failed: ${this.code} — ${this.detail}`;
	}
}

// ── Internal helpers ────────────────────────────────────────────────────────

const toFlags = (options?: ParseOptions): ParseFlags =>
	options === undefined
		? {}
		: {
				disallowComments: options.disallowComments,
				allowTrailingComma: options.allowTrailingComma,
				allowEmptyContent: options.allowEmptyContent,
			};

const deepEqual = (a: unknown, b: unknown, depth = 0): boolean => {
	if (a === b) return true;
	// Over-deep comparison (reachable via `equalsValue`, whose `value` side is
	// an arbitrary caller-supplied structure): treat as unequal rather than
	// recursing past the cap and overflowing the stack as a defect. Values
	// produced by the parser are already bounded to the same depth.
	if (depth >= MAX_NESTING_DEPTH) return false;
	if (a === null || b === null) return false;
	if (typeof a !== typeof b) return false;

	if (Array.isArray(a)) {
		if (!Array.isArray(b) || a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) {
			if (!deepEqual(a[i], b[i], depth + 1)) return false;
		}
		return true;
	}
	if (Array.isArray(b)) return false;

	if (typeof a === "object" && typeof b === "object") {
		const aObj = a as Record<string, unknown>;
		const bObj = b as Record<string, unknown>;
		const aKeys = Object.keys(aObj);
		const bKeys = Object.keys(bObj);
		if (aKeys.length !== bKeys.length) return false;
		for (const key of aKeys) {
			if (!Object.hasOwn(bObj, key) || !deepEqual(aObj[key], bObj[key], depth + 1)) return false;
		}
		return true;
	}

	return false;
};

// ── Bound codec ─────────────────────────────────────────────────────────────

/**
 * A domain codec pre-bound to its two directions, returned by
 * {@link Jsonc.bind}: the composed `schema` (what {@link Jsonc.schemaFromString}
 * returns) plus `decode` and `encode` functions derived from it once, so
 * callers need no generic `Schema` machinery at the use site.
 *
 * @public
 */
export interface BoundCodec<T, RD = never, RE = never> {
	/** The composed codec decoding a JSONC `string` straight into `T`. */
	readonly schema: Schema.Codec<T, string, RD, RE>;
	/** Decode JSONC text into a validated `T`. */
	readonly decode: (text: string) => Effect.Effect<T, Schema.SchemaError, RD>;
	/** Encode a `T` back to JSON text (default 2-space indent). */
	readonly encode: (value: T) => Effect.Effect<string, Schema.SchemaError, RE>;
}

// ── Operations ──────────────────────────────────────────────────────────────────

/**
 * Parse JSONC into a plain JavaScript value, synchronously, returning a
 * `Result` instead of an `Effect`. Same error-recovery semantics as
 * {@link Jsonc.parse}: every parse error is collected and the failure side
 * carries one aggregate {@link Jsonc.JsoncParseError}. Pure — parsing is
 * fundamentally synchronous, so non-Effect consumers (a plain config
 * loader, a build script) can call this directly instead of wrapping
 * `Effect.runSync(Effect.result(Jsonc.parse(text)))`.
 *
 * White space between tokens is what JSON allows: the space, the tab, the
 * line feed and the carriage return. Any other character there, a no-break
 * space, U+2028 or U+2029 among them, is an `InvalidCharacter` error at its
 * position. One leading byte order mark (U+FEFF) is skipped, and a second one
 * is refused. A `//` comment ends at a line feed, a carriage return, U+2028 or
 * U+2029, and U+2028 or U+2029 there is refused as well.
 *
 * @remarks
 * {@link Jsonc.parse} is defined in terms of this function; the two never
 * diverge. Reach for the `Effect` variant inside Effect code — it carries
 * the `Jsonc.parse` tracing span — and for this one at synchronous
 * boundaries.
 *
 * @example
 * ```ts
 * import { Jsonc } from "@effected/jsonc";
 * import { Result } from "effect";
 *
 * const ok = Jsonc.parseResult('{ "port": 3000 // dev\n }');
 * if (Result.isSuccess(ok)) {
 *   console.log(ok.success); // => { port: 3000 }
 * }
 *
 * const bad = Jsonc.parseResult("{ bad }");
 * if (Result.isFailure(bad)) {
 *   console.log(bad.failure._tag); // => "JsoncParseError"
 * }
 * ```
 *
 * @param text - The JSONC source to parse.
 * @param options - Optional {@link Jsonc.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns A `Result` succeeding with the decoded value (`unknown`, never
 *   `any`), or failing with the aggregate {@link Jsonc.JsoncParseError}.
 *
 * @public
 */
export function parseResult(text: string, options?: ParseOptions): Result.Result<unknown, JsoncParseError> {
	const { value, errors } = parseValueInternal(text, toFlags(options));
	if (errors.length > 0) {
		return Result.fail(new JsoncParseError({ errors: toDetails(text, errors), input: text }));
	}
	return Result.succeed(value);
}

/**
 * Parse JSONC into a plain JavaScript value. Error-recovery parsing:
 * collects every parse error and fails once with the aggregate
 * {@link Jsonc.JsoncParseError}. Returns `unknown`, never `any`. Defined in terms
 * of {@link Jsonc.parseResult} — synchronous callers can use that variant
 * directly.
 *
 * @param text - The JSONC source to parse.
 * @param options - Optional {@link Jsonc.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns An `Effect` that succeeds with the decoded value, or fails with
 *   the aggregate {@link Jsonc.JsoncParseError}.
 *
 * @public
 */
export const parse = Effect.fn("effected.jsonc.Jsonc.parse")(
	(text: string, options?: ParseOptions) => Effect.fromResult(parseResult(text, options)),
	SpanSeal.seal,
);

/**
 * Parse JSONC into an immutable {@link JsoncNode.JsoncNode} AST, synchronously,
 * returning a `Result` instead of an `Effect`. `Option.none()` for empty
 * input (with `allowEmptyContent`); the aggregate {@link Jsonc.JsoncParseError}
 * for malformed input. Pure — parsing is fundamentally synchronous, so
 * non-Effect consumers (a plain config loader, a build script) can call
 * this directly instead of wrapping
 * `Effect.runSync(Effect.result(Jsonc.parseTree(text)))`.
 *
 * @remarks
 * {@link Jsonc.parseTree} is defined in terms of this function; the two
 * never diverge. Reach for the `Effect` variant inside Effect code — it
 * carries the `Jsonc.parseTree` tracing span — and for this one at
 * synchronous boundaries.
 *
 * @example
 * ```ts
 * import { Jsonc } from "@effected/jsonc";
 * import { Option, Result } from "effect";
 *
 * const ok = Jsonc.parseTreeResult('{ "port": 3000 // dev\n }');
 * if (Result.isSuccess(ok) && Option.isSome(ok.success)) {
 *   console.log(ok.success.value.type); // => "object"
 * }
 *
 * const bad = Jsonc.parseTreeResult("{ bad }");
 * if (Result.isFailure(bad)) {
 *   console.log(bad.failure._tag); // => "JsoncParseError"
 * }
 * ```
 *
 * @param text - The JSONC source to parse.
 * @param options - Optional {@link Jsonc.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns A `Result` succeeding with `Option.some(root)` (or
 *   `Option.none()` for empty input), or failing with the aggregate
 *   {@link Jsonc.JsoncParseError}.
 *
 * @public
 */
export function parseTreeResult(
	text: string,
	options?: ParseOptions,
): Result.Result<Option.Option<JsoncNode>, JsoncParseError> {
	const { root, errors } = parseTreeInternal(text, toFlags(options));
	if (errors.length > 0) {
		return Result.fail(new JsoncParseError({ errors: toDetails(text, errors), input: text }));
	}
	return Result.succeed(root !== undefined ? Option.some(root) : Option.none());
}

/**
 * Parse JSONC into an immutable {@link JsoncNode.JsoncNode} AST. `Option.none()` for
 * empty input (with `allowEmptyContent`); the aggregate
 * {@link Jsonc.JsoncParseError} for malformed input. Defined in terms of
 * {@link Jsonc.parseTreeResult} — synchronous callers can use that variant
 * directly.
 *
 * @param text - The JSONC source to parse.
 * @param options - Optional {@link Jsonc.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns An `Effect` that succeeds with `Option.some(root)` (or
 *   `Option.none()` for empty input), or fails with the aggregate
 *   {@link Jsonc.JsoncParseError}.
 *
 * @public
 */
export const parseTree = Effect.fn("effected.jsonc.Jsonc.parseTree")(
	(text: string, options?: ParseOptions) => Effect.fromResult(parseTreeResult(text, options)),
	SpanSeal.seal,
);

/**
 * Stringify a plain JavaScript value as JSON text, synchronously, returning
 * a `Result` instead of an `Effect`. With no options the output is
 * byte-identical to `JSON.stringify(value, null, 2)`.
 *
 * Plain JSON emission: JSONC comments exist only in the document/edit layer
 * (`JsoncNode`, `JsoncEdit`, `JsoncFormat`), so no comment survives — or
 * can be produced by — value-level stringification.
 *
 * Nested unrepresentable values follow `JSON.stringify`'s documented
 * semantics: `undefined`, functions and symbols are dropped from objects and
 * become `null` in arrays. The typed failure channel covers only the cases
 * where output would be absent or an exception thrown — see
 * `Jsonc.StringifyErrorCode`. A throwing `toJSON` method or getter is
 * caller code failing and rethrows as a defect, never a typed error.
 *
 * @remarks
 * {@link Jsonc.stringify} is defined in terms of this function; the two
 * never diverge. Reach for the `Effect` variant inside Effect code — it
 * carries the `Jsonc.stringify` tracing span — and for this one at
 * synchronous boundaries.
 *
 * @example
 * ```ts
 * import { Jsonc } from "@effected/jsonc";
 * import { Result } from "effect";
 *
 * const ok = Jsonc.stringifyResult({ port: 3000 });
 * if (Result.isSuccess(ok)) {
 *   console.log(ok.success); // => '{\n  "port": 3000\n}'
 * }
 *
 * const bad = Jsonc.stringifyResult(0n);
 * if (Result.isFailure(bad)) {
 *   console.log(bad.failure.code); // => "BigIntValue"
 * }
 * ```
 *
 * @param value - The plain JavaScript value to stringify.
 * @param options - Optional {@link Jsonc.StringifyOptions}; defaults apply
 *   for omitted fields.
 * @returns A `Result` succeeding with the JSON text, or failing with a
 *   {@link Jsonc.JsoncStringifyError}.
 *
 * @public
 */
export function stringifyResult(
	value: unknown,
	options?: StringifyOptions,
): Result.Result<string, JsoncStringifyError> {
	const space = options?.insertSpaces === false ? "\t" : (options?.tabSize ?? 2);
	return Result.flatMap(
		Result.try({
			try: () => JSON.stringify(value, null, space) as string | undefined,
			catch: (defect) => {
				// Classify the two exceptions JSON.stringify documents. The message
				// patterns cover V8 ("circular structure", "serialize a BigInt"), JSC
				// ("cyclic structures", "serialize BigInt") and SpiderMonkey ("cyclic
				// object value", "BigInt value can't be serialized"); anything else —
				// including a throwing `toJSON` or getter — is caller code failing and
				// rethrows as a genuine defect.
				if (defect instanceof TypeError) {
					if (/circular|cyclic/i.test(defect.message)) {
						return new JsoncStringifyError({ code: "CircularReference", detail: defect.message, value });
					}
					if (/bigint/i.test(defect.message)) {
						return new JsoncStringifyError({ code: "BigIntValue", detail: defect.message, value });
					}
				}
				throw defect;
			},
		}),
		(text) =>
			text === undefined
				? Result.fail(
						new JsoncStringifyError({
							code: "TopLevelUnrepresentable",
							detail: "the top-level value (undefined, a function or a symbol) has no JSON representation",
							value,
						}),
					)
				: Result.succeed(text),
	);
}

/**
 * Stringify a plain JavaScript value as JSON text. With no options the
 * output is byte-identical to `JSON.stringify(value, null, 2)`. Fails with
 * {@link Jsonc.JsoncStringifyError} on circular references, `bigint` values and a
 * top-level value with no JSON representation; nested `undefined`, functions
 * and symbols follow `JSON.stringify`'s documented semantics (dropped from
 * objects, `null` in arrays). Comments are a document/edit-layer concern —
 * value-level stringification never emits them. Defined in terms of
 * {@link Jsonc.stringifyResult} — synchronous callers can use that variant
 * directly.
 *
 * @param value - The plain JavaScript value to stringify.
 * @param options - Optional {@link Jsonc.StringifyOptions}; defaults apply
 *   for omitted fields.
 * @returns An `Effect` that succeeds with the JSON text, or fails with a
 *   {@link Jsonc.JsoncStringifyError}.
 *
 * @public
 */
export const stringify = Effect.fn("effected.jsonc.Jsonc.stringify")(
	(value: unknown, options?: StringifyOptions) => Effect.fromResult(stringifyResult(value, options)),
	SpanSeal.seal,
);

/**
 * Remove all comments from JSONC, producing valid JSON. Pass a `replaceCh`
 * (e.g. `" "`) to replace each comment character instead of deleting it,
 * keeping all offsets stable (line breaks inside block comments are kept).
 * Pure and total.
 *
 * @param text - The JSONC source to strip.
 * @param replaceCh - Optional single character replacing each stripped
 *   comment character (offset-preserving); when omitted, comments are
 *   deleted outright and offsets shift.
 * @returns The comment-free text.
 *
 * @public
 */
export function stripComments(text: string, replaceCh?: string): string {
	const scanner = createScanner(text);
	const parts: string[] = [];
	let lastOffset = 0;
	let kind: SyntaxKind;

	do {
		kind = scanner.scan();
		const offset = scanner.getTokenOffset();
		const length = scanner.getTokenLength();

		if (kind === "LineComment" || kind === "BlockComment") {
			if (lastOffset < offset) {
				parts.push(text.substring(lastOffset, offset));
			}
			if (replaceCh !== undefined) {
				for (let i = 0; i < length; i++) {
					const ch = text.charCodeAt(offset + i);
					parts.push(ch === 0x0a || ch === 0x0d ? text[offset + i] : replaceCh);
				}
			}
			lastOffset = offset + length;
		}
	} while (kind !== "EOF");

	if (lastOffset < text.length) {
		parts.push(text.substring(lastOffset));
	}

	return parts.join("");
}

/**
 * Compare two JSONC strings for semantic equality: comments, whitespace,
 * formatting and object key order are ignored; array order is significant.
 * Malformed input is never equal to anything — parse errors on either side
 * yield `false` rather than comparing recovery-parser artifacts. Pure and
 * total.
 *
 * @param a - The first JSONC source.
 * @param b - The second JSONC source.
 * @returns `true` when `a` and `b` decode to structurally equal values.
 *
 * @public
 */
export function equals(a: string, b: string): boolean {
	const ra = parseValueInternal(a, {});
	const rb = parseValueInternal(b, {});
	if (ra.errors.length > 0 || rb.errors.length > 0) {
		return false;
	}
	return deepEqual(ra.value, rb.value);
}

/**
 * Compare a JSONC string against an existing JavaScript value with the same
 * semantics as {@link Jsonc.equals}: malformed `text` yields `false`. Pure
 * and total.
 *
 * @param text - The JSONC source to decode and compare.
 * @param value - The plain JavaScript value to compare against.
 * @returns `true` when `text` decodes to a value structurally equal to
 *   `value`.
 *
 * @public
 */
export function equalsValue(text: string, value: unknown): boolean {
	const r = parseValueInternal(text, {});
	if (r.errors.length > 0) {
		return false;
	}
	return deepEqual(r.value, value);
}

// Decodes JSONC to `unknown` under `options`, and encodes with `stringifyResult`. Both public codecs are made from it.
function unknownFromString(options?: ParseOptions): Schema.Codec<unknown, string> {
	const flags = toFlags(options);
	return Schema.String.pipe(
		Schema.decodeTo(
			Schema.Unknown,
			SchemaTransformation.transformEffect({
				decode: (input: string) => {
					const { value, errors } = parseValueInternal(input, flags);
					if (errors.length > 0) {
						const aggregate = new JsoncParseError({ errors: toDetails(input, errors), input });
						return Effect.fail(new SchemaIssue.InvalidValue({ message: aggregate.message }, input));
					}
					return Effect.succeed(value);
				},
				encode: (value: unknown) =>
					Effect.fromResult(stringifyResult(value)).pipe(
						Effect.mapError((error) => new SchemaIssue.InvalidValue({ message: error.message }, value)),
					),
			}),
		),
	);
}

/**
 * The codec between JSONC text and `unknown`, with default options, for a value that has no schema of its own.
 * Encoding is {@link Jsonc.stringifyResult} with default options (2-space
 * indent, byte-identical to `JSON.stringify(value, null, 2)`), so comments do
 * not survive a round-trip encode; a {@link Jsonc.JsoncStringifyError} on the
 * encode side surfaces as a schema issue.
 *
 * To give {@link Jsonc.ParseOptions}, call {@link Jsonc.schemaFromString} with `Schema.Unknown`.
 *
 * @public
 */
export const FromString: Schema.Codec<unknown, string> = unknownFromString();

/**
 * A codec that decodes JSONC text straight into a validated domain value and
 * encodes one back to JSON text — the reason an Effect-native JSONC library
 * exists. A decode fails with the aggregate {@link Jsonc.JsoncParseError}
 * wrapped as a schema issue, or with the issues of `target`. Encoding is
 * {@link Jsonc.stringifyResult} with default options, so comments do not
 * survive a round-trip encode.
 *
 * @remarks
 * Schema-producing: each call returns a fresh schema whose derivation caches
 * are not shared across calls. Bind the result to a `const` on hot paths; for
 * an undecoded value with default options use {@link Jsonc.FromString}.
 *
 * @example
 * ```ts
 * import { Jsonc } from "@effected/jsonc";
 * import { Schema } from "effect";
 *
 * const Config = Schema.Struct({ port: Schema.Number });
 * const ConfigFromString = Jsonc.schemaFromString(Config);
 * Schema.decodeUnknownSync(ConfigFromString)('{ "port": 3000 // dev\n }'); // => { port: 3000 }
 *
 * // An undecoded value, with options:
 * const Strict = Jsonc.schemaFromString(Schema.Unknown, Jsonc.ParseOptions.make({ disallowComments: true }));
 * ```
 *
 * @param target - The domain schema decoded values must satisfy.
 * @param options - Optional {@link Jsonc.ParseOptions} controlling the JSONC
 *   decode step.
 * @returns A codec decoding a JSONC `string` straight into `T`.
 *
 * @public
 */
export function schemaFromString<T, E, RD = never, RE = never>(
	target: Schema.Codec<T, E, RD, RE>,
	options?: ParseOptions,
): Schema.Codec<T, string, RD, RE> {
	// The double-cast is sound: `unknownFromString` decodes to `Schema.Unknown`, whose
	// decoded type is `unknown` — precisely the decode-input any `target` codec
	// accepts. Re-typing `target`'s Encoded from `E` to `unknown` lets the two
	// compose; the resulting codec decodes `string -> T`, which the outer cast
	// restates. The runtime is untouched — only the Encoded type parameter is
	// widened, and `Schema.Unknown` accepts every value at runtime.
	return unknownFromString(options).pipe(
		Schema.decodeTo(target as unknown as Schema.Codec<T, unknown, RD, RE>),
	) as unknown as Schema.Codec<T, string, RD, RE>;
}

/**
 * Bind a target schema to the JSONC codec once, yielding the composed
 * schema plus pre-derived `decode`/`encode` directions — the
 * {@link Jsonc.schemaFromString} composition without the generic `Schema` machinery
 * at every use site. Binds the plain form only: default
 * {@link Jsonc.ParseOptions} on decode, default stringify options on encode.
 *
 * Both directions fail with `Schema.SchemaError`, exactly as
 * `Schema.decodeEffect`/`Schema.encodeEffect` over {@link Jsonc.schemaFromString}
 * would; the target's decoding/encoding service requirements flow through.
 *
 * @remarks
 * Schema-producing: each call composes a fresh schema and derives both
 * directions from it. Bind the result to a `const` — that single binding is
 * the point.
 *
 * @example
 * ```ts
 * import { Jsonc } from "@effected/jsonc";
 * import { Effect, Schema } from "effect";
 *
 * const Config = Schema.Struct({ port: Schema.Number });
 * const config = Jsonc.bind(Config);
 *
 * const program = Effect.gen(function* () {
 *   const value = yield* config.decode('{ "port": 3000 // dev\n }');
 *   const text = yield* config.encode(value);
 *   return [value, text] as const;
 * });
 * ```
 *
 * @param target - The domain schema decoded values must satisfy.
 * @returns A {@link Jsonc.BoundCodec} carrying the composed schema and its
 *   two pre-bound directions.
 *
 * @public
 */
export function bind<T, E, RD = never, RE = never>(target: Schema.Codec<T, E, RD, RE>): BoundCodec<T, RD, RE> {
	const schema = schemaFromString(target);
	return {
		schema,
		decode: Schema.decodeEffect(schema),
		encode: Schema.encodeEffect(schema),
	};
}
