/**
 * TOML 1.1.0 text to a value and a value to TOML text, with the errors and the options of both: parsing, stringifying
 * and the string codecs that decode straight into a domain schema.
 *
 * Parsing and stringifying are synchronous, so each has a `Result` form (`parseResult`, `stringifyResult`) that the
 * traced `Effect` form is defined by. Malformed or hostile input always fails on the typed channel: nesting depth is
 * capped in both directions, and a circular value is refused. {@link Toml.parse} takes no options, because TOML
 * parsing has no knobs.
 *
 * @example
 * ```ts
 * import { Toml } from "@effected/toml";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const value = yield* Toml.parse('name = "Alice"\nage = 30');
 *   return value; // { name: "Alice", age: 30 }
 * });
 * ```
 *
 * @packageDocumentation
 */

// Cycle firewall: the internal engine throws raw carriers (`RawTomlError`
// with a `{ code, message, offset, length }` record, `GuardExceeded` from the
// depth guards). `internal/parseError.ts` turns a parse throw into
// `TomlParseError` and this module builds `TomlStringifyError`. The dependency
// edge runs from here to the internals only, so `noImportCycles` stays
// satisfied.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { isRawTomlError } from "./internal/diagnostics.js";
import { isGuardExceeded } from "./internal/limits.js";
import type { TomlParseError } from "./internal/parseError.js";
import { toParseError } from "./internal/parseError.js";
import { parseExpressions } from "./internal/parser.js";
import { buildValue } from "./internal/semantic.js";
import { stringifyValue } from "./internal/stringifyValue.js";
import type { DescribeOptions } from "./internal/tomlDiagnostic.js";
import { TomlDiagnostic, fromRaw } from "./internal/tomlDiagnostic.js";

export { TomlParseError } from "./internal/parseError.js";

/**
 * Options controlling stringify behavior. The only knob is `newline` —
 * omitted, it resolves to `"\n"`.
 *
 * @remarks
 * Stringify deliberately emits only TOML 1.0.0 spellings — seconds always
 * present in times, no `\e`/`\xHH` escapes, single-line inline tables — even
 * though {@link Toml.parse} accepts the full TOML 1.1.0 grammar. Every 1.0
 * document is valid 1.1, so this conservative-write/liberal-read asymmetry
 * keeps emitted documents readable by 1.0-only consumers.
 *
 * @public
 */
export class StringifyOptions extends Schema.Class<StringifyOptions>("TomlStringifyOptions")({
	newline: Schema.optionalKey(Schema.Literals(["\n", "\r\n"])),
}) {}

/**
 * Stringification failure: an unsupported value, an out-of-range integer, a
 * circular reference or a tripped depth guard, as one structured
 * {@link TomlDiagnostic.TomlDiagnostic} (offset `0` — there is no source text). Raised by
 * {@link Toml.stringify} and the encode direction of the schema factories.
 * The `message` can name a key or an integer of the value;
 * {@link Toml.TomlStringifyError.describe} with `{ content: false }` leaves both out.
 *
 * @public
 */
export class TomlStringifyError extends Schema.TaggedError<TomlStringifyError>()("TomlStringifyError", {
	diagnostic: TomlDiagnostic,
}) {
	override get message(): string {
		return this.describe();
	}

	/**
	 * The failure as one line: the `message`, or with `content: false` the
	 * code alone. There is no source text, so there is no position to give.
	 *
	 * @param options - Optional {@link TomlDiagnostic.DescribeOptions}; `content`
	 *   defaults to `true`, which is the `message`.
	 * @returns The rendered line.
	 */
	describe(options?: DescribeOptions): string {
		const { code, message } = this.diagnostic;
		return `TOML stringify failed: ${options?.content === false ? code : `${code} ${message}`}`;
	}
}

// ── Internal helpers ────────────────────────────────────────────────────────

/** Run the parser and semantic pass, materializing failures via {@link toParseError}. */
const parseToResult = (text: string): Result.Result<unknown, TomlParseError> =>
	Result.try({
		try: () => buildValue(parseExpressions(text)),
		catch: (defect) => toParseError(text, defect),
	});

const stringifyToResult = (value: unknown, options?: StringifyOptions): Result.Result<string, TomlStringifyError> =>
	Result.try({
		try: () => stringifyValue(value, options?.newline ?? "\n"),
		catch: (defect) => {
			if (isRawTomlError(defect)) {
				return new TomlStringifyError({ diagnostic: fromRaw("", defect.diagnostic) });
			}
			if (isGuardExceeded(defect)) {
				return new TomlStringifyError({
					diagnostic: fromRaw("", {
						code: "NestingDepthExceeded",
						message: defect.message,
						offset: 0,
						length: 0,
					}),
				});
			}
			throw defect;
		},
	});

// ── Bound codec ─────────────────────────────────────────────────────────────

/**
 * A domain codec pre-bound to its two directions, returned by
 * {@link Toml.bind}: the composed `schema` (what {@link Toml.schemaFromString} returns)
 * plus `decode` and `encode` functions derived from it once, so callers need
 * no generic `Schema` machinery at the use site.
 *
 * @public
 */
export interface BoundCodec<T, RD = never, RE = never> {
	/** The composed codec decoding a TOML `string` straight into `T`. */
	readonly schema: Schema.Codec<T, string, RD, RE>;
	/** Decode TOML text into a validated `T`. */
	readonly decode: (text: string) => Effect.Effect<T, Schema.SchemaError, RD>;
	/** Encode a `T` back to canonical TOML text. */
	readonly encode: (value: T) => Effect.Effect<string, Schema.SchemaError, RE>;
}

// ── Operations ──────────────────────────────────────────────────────────────

/**
 * Parse a TOML 1.1.0 document into a plain JavaScript value, synchronously,
 * returning a `Result` instead of an `Effect`: tables and inline tables
 * become plain objects (`__proto__` lands as an own data property), arrays
 * become plain arrays, integers become `number` (or `bigint` past 2^53) and
 * date-times become the four `TomlDateTime` classes. Fails with
 * {@link Toml.TomlParseError} at the first violation; returns `unknown`, never
 * `any`.
 *
 * A nesting-depth bomb (arrays or inline tables past the engine cap) also
 * fails through {@link Toml.TomlParseError} with a `NestingDepthExceeded`
 * diagnostic, never as an unhandled defect.
 *
 * @remarks
 * {@link Toml.parse} is defined in terms of this function; the two never
 * diverge. Reach for the `Effect` variant inside Effect code — it carries
 * the `Toml.parse` tracing span — and for this one at synchronous
 * boundaries such as a lint-staged handler.
 *
 * @example
 * ```ts
 * import { Toml } from "@effected/toml";
 * import { Result } from "effect";
 *
 * const ok = Toml.parseResult('name = "Alice"');
 * if (Result.isSuccess(ok)) {
 *   console.log(ok.success); // => { name: "Alice" }
 * }
 *
 * const bad = Toml.parseResult("name = ");
 * if (Result.isFailure(bad)) {
 *   console.log(bad.failure._tag); // => "TomlParseError"
 * }
 * ```
 *
 * @param text - The TOML source to parse.
 * @returns A `Result` succeeding with the decoded value (`unknown`, never
 *   `any`), or failing with {@link Toml.TomlParseError}.
 *
 * @public
 */
export function parseResult(text: string): Result.Result<unknown, TomlParseError> {
	return parseToResult(text);
}

/**
 * Parse a TOML 1.1.0 document into a plain JavaScript value. Defined in
 * terms of {@link Toml.parseResult} — synchronous callers can use that
 * variant directly.
 *
 * @param text - The TOML source to parse.
 * @returns An `Effect` that succeeds with the decoded value, or fails with
 *   {@link Toml.TomlParseError}.
 *
 * @public
 */
export const parse = Effect.fn("effected.toml.Toml.parse")(
	(text: string) => Effect.fromResult(parseResult(text)),
	SpanSeal.seal,
);

/**
 * Stringify a plain JavaScript value as a canonical TOML document,
 * synchronously, returning a `Result` instead of an `Effect`: within a
 * table, non-table pairs first, then sub-tables as `[dotted.header]`
 * sections depth-first, then arrays of tables as `[[dotted.header]]`
 * sections, a blank line before every header except at document start.
 * Fails with {@link Toml.TomlStringifyError} on unsupported values (TOML has no
 * null), out-of-int64-range `bigint`s, circular references and
 * depth-guard trips — all on the typed channel.
 *
 * @remarks
 * {@link Toml.stringify} is defined in terms of this function; the two
 * never diverge. Reach for the `Effect` variant inside Effect code — it
 * carries the `Toml.stringify` tracing span — and for this one at
 * synchronous boundaries.
 *
 * @example
 * ```ts
 * import { Toml } from "@effected/toml";
 * import { Result } from "effect";
 *
 * const ok = Toml.stringifyResult({ name: "Alice" });
 * if (Result.isSuccess(ok)) {
 *   console.log(ok.success); // => 'name = "Alice"\n'
 * }
 *
 * const bad = Toml.stringifyResult({ nope: null });
 * if (Result.isFailure(bad)) {
 *   console.log(bad.failure._tag); // => "TomlStringifyError"
 * }
 * ```
 *
 * @param value - The plain JavaScript value to stringify.
 * @param options - Optional {@link Toml.StringifyOptions}; `newline`
 *   defaults to `"\n"`.
 * @returns A `Result` succeeding with the TOML text, or failing with
 *   {@link Toml.TomlStringifyError}.
 *
 * @public
 */
export function stringifyResult(value: unknown, options?: StringifyOptions): Result.Result<string, TomlStringifyError> {
	return stringifyToResult(value, options);
}

/**
 * Stringify a plain JavaScript value as a canonical TOML document. Defined
 * in terms of {@link Toml.stringifyResult} — synchronous callers can use
 * that variant directly.
 *
 * @param value - The plain JavaScript value to stringify.
 * @param options - Optional {@link Toml.StringifyOptions}; `newline`
 *   defaults to `"\n"`.
 * @returns An `Effect` that succeeds with the TOML text, or fails with
 *   {@link Toml.TomlStringifyError}.
 *
 * @public
 */
export const stringify = Effect.fn("effected.toml.Toml.stringify")(
	(value: unknown, options?: StringifyOptions) => Effect.fromResult(stringifyResult(value, options)),
	SpanSeal.seal,
);

/**
 * The codec between TOML text and an undecoded value: it decodes a document
 * into a plain value and encodes a value to canonical TOML text.
 *
 * @public
 */
export const FromString: Schema.Codec<unknown, string> = Schema.String.pipe(
	Schema.decodeTo(
		Schema.Unknown,
		SchemaTransformation.transformEffect({
			decode: (input: string) =>
				parse(input).pipe(Effect.mapError((error) => new SchemaIssue.InvalidValue({ message: error.message }, input))),
			encode: (value: unknown) =>
				Effect.fromResult(stringifyResult(value)).pipe(
					Effect.mapError((error) => new SchemaIssue.InvalidValue({ message: error.message }, value)),
				),
		}),
	),
);

/**
 * Compose {@link Toml.FromString} with a target schema, yielding a
 * `Schema<A, string>` that decodes TOML straight into a validated domain
 * value. The target's decoding/encoding service requirements flow through.
 *
 * Schema-producing: each call returns a fresh schema whose derivation
 * caches are not shared across calls. Bind the result to a `const` on hot
 * paths.
 *
 * @param target - The domain schema decoded values must satisfy.
 * @returns A `Schema.Codec<T, string>` decoding TOML text straight into `T`.
 *
 * @public
 */
export function schemaFromString<T, E, RD = never, RE = never>(
	target: Schema.Codec<T, E, RD, RE>,
): Schema.Codec<T, string, RD, RE> {
	return FromString.pipe(
		Schema.decodeTo(target as unknown as Schema.Codec<T, unknown, RD, RE>),
	) as unknown as Schema.Codec<T, string, RD, RE>;
}

/**
 * Bind a target schema to the TOML codec once, yielding the composed
 * schema plus pre-derived `decode`/`encode` directions — the
 * {@link Toml.schemaFromString} composition without the generic `Schema` machinery
 * at every use site. Binds the plain form only: TOML 1.1.0 parsing on
 * decode, default stringify options on encode.
 *
 * Both directions fail with `Schema.SchemaError`, exactly as
 * `Schema.decodeEffect`/`Schema.encodeEffect` over {@link Toml.schemaFromString}
 * would; the target's decoding/encoding service requirements flow through.
 *
 * @remarks
 * Schema-producing: each call composes a fresh schema and derives both
 * directions from it. Bind the result to a `const` — that single binding is
 * the point.
 *
 * @example
 * ```ts
 * import { Toml } from "@effected/toml";
 * import { Effect, Schema } from "effect";
 *
 * const Config = Schema.Struct({ name: Schema.String });
 * const config = Toml.bind(Config);
 *
 * const program = Effect.gen(function* () {
 *   const value = yield* config.decode('name = "Alice"');
 *   const text = yield* config.encode(value);
 *   return [value, text] as const;
 * });
 * ```
 *
 * @param target - The domain schema decoded values must satisfy.
 * @returns A {@link Toml.BoundCodec} carrying the composed schema and its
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
