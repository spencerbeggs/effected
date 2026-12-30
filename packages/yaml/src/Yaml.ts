/**
 * YAML text to a value and a value to YAML text, with the errors and the options of both: parsing, stringifying,
 * comment stripping, semantic equality, and the codecs that decode straight into a domain schema.
 *
 * Parsing and stringifying are synchronous, so each has a `Result` form (`parseResult`, `parseAllResult`,
 * `stringifyResult`) that the traced `Effect` form is defined by. Malformed or hostile input fails on the typed
 * channel, never as a defect: alias expansion is budgeted on the way in and nesting depth is capped on the way out.
 * {@link Yaml.stripComments}, {@link Yaml.equals} and {@link Yaml.equalsValue} are pure and total.
 *
 * @example
 * ```ts
 * import { Yaml } from "@effected/yaml";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const value = yield* Yaml.parse("name: Alice\nage: 30");
 *   return value; // { name: "Alice", age: 30 }
 * });
 * ```
 *
 * @packageDocumentation
 */

// Cycle firewall: the internal engine returns raw `{ code, message, offset,
// length }` diagnostic records and plain document records; this module
// materializes YamlDiagnostic instances (deriving `line`/`character` from
// `offset`) and constructs the aggregate YamlParseError / YamlStringifyError.
// The dependency edge runs from here to the internals only, so
// `noImportCycles` stays satisfied.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { composeAllDocuments, composeOnlyDocument } from "./internal/composer/document.js";
import type { RawDiagnostic } from "./internal/diagnostics.js";
import { isFatalCode } from "./internal/diagnostics.js";
import type { YamlNode } from "./internal/node.js";
import { AliasExpansionBudgetExceeded, nodeToJsValue } from "./internal/node.js";
import type { ParseOptionsInput, StringifyOptionsInput } from "./internal/options.js";
import type { RawYamlDocument } from "./internal/raw-document.js";
import { stringifyValue } from "./internal/stringifier.js";
import type { YamlDiagnostic } from "./internal/yamlDiagnostic.js";
import { fromRaw, lazyLineIndex } from "./internal/yamlDiagnostic.js";
import type { YamlStringifyError } from "./internal/yamlError.js";
import { YamlParseError, stringifyDefectToError } from "./internal/yamlError.js";
import type { ParseOptions, StringifyOptions } from "./internal/yamlOptions.js";

export { YamlParseError, YamlStringifyError } from "./internal/yamlError.js";
export { ParseOptions, StringifyOptions } from "./internal/yamlOptions.js";

// ── Internal helpers ────────────────────────────────────────────────────────

/** What reads a stream of several documents into plain values. */
const READ_ALL = "Yaml.parseAll, Yaml.parseAllResult or Yaml.schemaAllFromString";

const toParseInput = (options?: ParseOptions): ParseOptionsInput =>
	options === undefined
		? {}
		: {
				strict: options.strict,
				maxAliasCount: options.maxAliasCount,
				uniqueKeys: options.uniqueKeys,
			};

const toStringifyInput = (options?: StringifyOptions): StringifyOptionsInput =>
	options === undefined
		? {}
		: {
				indent: options.indent,
				lineWidth: options.lineWidth,
				defaultScalarStyle: options.defaultScalarStyle,
				defaultCollectionStyle: options.defaultCollectionStyle,
				sortKeys: options.sortKeys,
				indentSequences: options.indentSequences,
				quoteStyle: options.quoteStyle,
				quoteCompat: options.quoteCompat,
				finalNewline: options.finalNewline,
				forceDefaultStyles: options.forceDefaultStyles,
			};

const toDiagnostics = (text: string, records: ReadonlyArray<RawDiagnostic>): ReadonlyArray<YamlDiagnostic> => {
	const index = lazyLineIndex(text);
	return records.map((r) => fromRaw(index(), r));
};

/**
 * Synchronous single-document parse returning a `Result`. The pure
 * engine bypasses the Effect runtime entirely: the composer, the failure
 * collection and the alias-expansion budget all run inline, and every failure
 * mode (fatal diagnostics, duplicate keys, a "billion laughs" blow-up) yields
 * a `Failure` carrying a typed {@link Yaml.YamlParseError} — never a throw.
 */
const parseResultImpl = (text: string, options?: ParseOptions): Result.Result<unknown, YamlParseError> => {
	const doc = composeOnlyDocument(text, toParseInput(options), READ_ALL);
	const failures = failureRecords(doc, options?.uniqueKeys ?? true);
	if (failures.length > 0) {
		return Result.fail(new YamlParseError({ diagnostics: toDiagnostics(text, failures), input: text }));
	}
	return readValue(doc.contents, options?.maxAliasCount ?? 100).pipe(
		Result.mapError((records) => new YamlParseError({ diagnostics: toDiagnostics(text, records), input: text })),
	);
};

/**
 * Read one composed document's contents into a plain value, against its own
 * anchor map. The map starts empty and `nodeToJsValue` registers anchors as it
 * walks, so an alias resolves to the most recent anchor at the point of use.
 * Fails with the raw diagnostics of what a plain value cannot hold: an alias
 * expansion past the budget, or a mapping or sequence used as a key.
 */
const readValue = (
	contents: YamlNode | null,
	maxAliasCount: number,
): Result.Result<unknown, ReadonlyArray<RawDiagnostic>> => {
	const keys: Array<YamlNode> = [];
	let value: unknown;
	try {
		value = nodeToJsValue(contents, new Map<string, YamlNode>(), maxAliasCount, keys);
	} catch (defect) {
		if (!(defect instanceof AliasExpansionBudgetExceeded)) throw defect;
		// The expansion as a whole is past the budget, so there is no span to name.
		return Result.fail([{ code: "AliasCountExceeded", message: defect.message, offset: 0, length: 0 }]);
	}
	return keys.length === 0
		? Result.succeed(value)
		: Result.fail(
				keys.map(({ offset, length }) => ({
					code: "CollectionKey",
					message:
						"A mapping or a sequence used as a key has no place in a plain value; read the document with YamlDocument.parse",
					offset,
					length,
				})),
			);
};

/**
 * Synchronous multi-document parse returning a `Result`. Mirrors
 * {@link parseResultImpl} over the whole stream: stream-level
 * directive-placement errors and every document's failure records aggregate
 * into one {@link Yaml.YamlParseError}; each document's value is extracted against
 * its own independent anchor map (anchors are document-scoped in a stream),
 * with the alias-expansion budget materialized as a typed failure.
 */
const parseAllResultImpl = (
	text: string,
	options?: ParseOptions,
): Result.Result<ReadonlyArray<unknown>, YamlParseError> => {
	const { documents, streamErrors } = composeAllDocuments(text, toParseInput(options));
	const uniqueKeys = options?.uniqueKeys ?? true;
	// Fatal stream-level errors use the SAME predicate as the format path's
	// refusal (`isFatalCode`), so `parseAllResult` can never succeed on input
	// `YamlFormat.format` refuses as stream-fatal.
	const failures = [
		...streamErrors.filter((e) => isFatalCode(e.code)),
		...documents.flatMap((d) => failureRecords(d, uniqueKeys)),
	];
	if (failures.length > 0) {
		return Result.fail(new YamlParseError({ diagnostics: toDiagnostics(text, failures), input: text }));
	}
	const maxAliasCount = options?.maxAliasCount ?? 100;
	const values: Array<unknown> = [];
	const unreadable: Array<RawDiagnostic> = [];
	for (const d of documents) {
		const read = readValue(d.contents, maxAliasCount);
		if (Result.isSuccess(read)) values.push(read.success);
		// One at a time: a document holds any number of keys, and a spread makes each one an argument.
		else for (const record of read.failure) unreadable.push(record);
	}
	if (unreadable.length > 0) {
		return Result.fail(new YamlParseError({ diagnostics: toDiagnostics(text, unreadable), input: text }));
	}
	return Result.succeed(values);
};

/**
 * Synchronous stringify returning a `Result`. Mirrors {@link Yaml.stringify}
 * without the Effect wrapper: a circular reference, an unrepresentable
 * value, or a value nested past the recursion budget yields a `Failure`
 * carrying a typed {@link Yaml.YamlStringifyError}, never a thrown defect.
 */
const stringifyResultImpl = (value: unknown, options?: StringifyOptions): Result.Result<string, YamlStringifyError> =>
	Result.try({
		try: () => stringifyValue(value, toStringifyInput(options)),
		catch: (defect) => {
			const error = stringifyDefectToError(defect, value);
			if (error !== undefined) return error;
			throw defect;
		},
	});

/**
 * Collect the raw diagnostics that make a composed document a parse failure:
 * every fatal-code error, a scalar that is not of the form its tag asks for
 * (a document holds one, a plain value cannot), plus DuplicateKey warnings promoted to errors when
 * `uniqueKeys` is in force. Order preserved:
 * fatals first, then promotions.
 */
const failureRecords = (doc: RawYamlDocument, uniqueKeys: boolean): ReadonlyArray<RawDiagnostic> => {
	const fatal = doc.errors.filter((e) => isFatalCode(e.code) || e.code === "InvalidTagValue");
	if (fatal.length > 0) return fatal;
	return uniqueKeys ? doc.warnings.filter((w) => w.code === "DuplicateKey") : [];
};

// ── Bound codec ─────────────────────────────────────────────────────────────

/**
 * A domain codec pre-bound to its two directions, returned by
 * {@link Yaml.bind}: the composed `schema` (what {@link Yaml.schemaFromString} returns)
 * plus `decode` and `encode` functions derived from it once, so callers need
 * no generic `Schema` machinery at the use site.
 *
 * @public
 */
export interface BoundCodec<T, RD = never, RE = never> {
	/** The composed codec decoding a YAML `string` straight into `T`. */
	readonly schema: Schema.Codec<T, string, RD, RE>;
	/** Decode a single-document YAML string into a validated `T`. */
	readonly decode: (text: string) => Effect.Effect<T, Schema.SchemaError, RD>;
	/** Encode a `T` back to YAML text with default stringify options. */
	readonly encode: (value: T) => Effect.Effect<string, Schema.SchemaError, RE>;
}

// ── Operations ──────────────────────────────────────────────────────────────────

/**
 * Parse a single YAML document into a plain JavaScript value, resolving
 * anchors and aliases. Error-recovery parsing: collects every fatal
 * diagnostic and fails once with the aggregate {@link Yaml.YamlParseError}.
 * Returns `unknown`, never `any`.
 *
 * A "billion laughs" alias-expansion blow-up (an alias chain whose
 * resolved size grows exponentially relative to `maxAliasCount`) also
 * fails through {@link Yaml.YamlParseError} with an `AliasCountExceeded`
 * diagnostic, never as an unhandled defect. An alias inside the collection it
 * names, whose expansion would have no end, fails with an `UndefinedAlias`
 * diagnostic, or with `AliasCountExceeded` where a node above it has the same
 * anchor. YAML allows such a cycle; refusing it is a rule of this package.
 *
 * A JavaScript object has string keys only, so a mapping or a sequence used
 * as a key (`{a: 1}: 2`), or an alias of one, fails with a `CollectionKey`
 * diagnostic at the key. `YamlDocument.parse` represents such a key.
 *
 * A scalar tagged `!!int`, `!!float`, `!!bool` or `!!null` whose text has
 * another form (`!!int 7x`, `!!int` with nothing behind it, or a number with
 * a no-break space beside it) fails with an `InvalidTagValue` diagnostic.
 * `YamlDocument.parse` keeps its text and records the diagnostic in `errors`.
 *
 * A stream of several documents fails with a `MultiDocumentStream`
 * diagnostic at the second one: read it with {@link Yaml.parseAll}.
 *
 * Defined in terms of {@link Yaml.parseResult} — synchronous callers can
 * use that variant directly.
 *
 * @param text - The YAML source to parse.
 * @param options - Optional {@link Yaml.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns An `Effect` that succeeds with the decoded value, or fails with
 *   the aggregate {@link Yaml.YamlParseError}.
 *
 * @public
 */
export const parse = Effect.fn("effected.yaml.Yaml.parse")(
	(text: string, options?: ParseOptions) => Effect.fromResult(parseResult(text, options)),
	SpanSeal.seal,
);

/**
 * Parse a multi-document YAML stream into an array of plain JavaScript
 * values (one per document, in order). Any fatal diagnostic in any
 * document — or a stream-level directive-placement error — fails the
 * whole Effect with the aggregate {@link Yaml.YamlParseError}.
 *
 * A "billion laughs" alias-expansion blow-up in any document also fails
 * through {@link Yaml.YamlParseError} with an `AliasCountExceeded` diagnostic,
 * never as an unhandled defect.
 *
 * Defined in terms of {@link Yaml.parseAllResult} — synchronous callers
 * can use that variant directly.
 *
 * @param text - The YAML stream to parse.
 * @param options - Optional {@link Yaml.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns An `Effect` that succeeds with one value per document, or fails
 *   with the aggregate {@link Yaml.YamlParseError}.
 *
 * @public
 */
export const parseAll = Effect.fn("effected.yaml.Yaml.parseAll")(
	(text: string, options?: ParseOptions) => Effect.fromResult(parseAllResult(text, options)),
	SpanSeal.seal,
);

/**
 * Stringify a plain JavaScript value as YAML. Fails with
 * {@link Yaml.YamlStringifyError} on circular references (`CircularReference`),
 * on a value nested deeper than the stringifier's recursion budget
 * (`NestingDepthExceeded`), on an object with no YAML form
 * (`UnrepresentableObject`) and on a function or symbol anywhere in the
 * value (`UnrepresentableValue`) — all surface through the typed error
 * channel, never as a stack-overflow defect and never as the function's
 * source text or `Symbol(s)` written into the document as a string. A
 * `bigint` is an integer and renders bare, exactly as `YamlFormat.modify`
 * writes one; `null` and `undefined` both render as `null`.
 *
 * A plain object is written as a mapping and an array as a sequence. A
 * `Date` is written as its quoted ISO 8601 string, in the caller's quote
 * style, so it reads back as a string. Every other object is refused: a
 * `Map`, a `Set`, an instance of a class, an invalid `Date`. Convert it to
 * a plain object or an array first (`Object.fromEntries(map)`,
 * `[...set]`, `Schema.encodeSync` for a schema class).
 *
 * @remarks
 * A `"<<"` object key is emitted **quoted** (`'<<': …`). This is the
 * opposite of the document path ({@link YamlFormat.format} and
 * `YamlDocument.YamlDocument#stringify`), which leaves a parsed plain `<<` key unquoted
 * so it keeps its merge-key meaning, and the asymmetry is deliberate: a
 * `"<<"` key on a plain JavaScript object is an ordinary string key that
 * never carried merge semantics, so emitting it plain would silently turn
 * ordinary data into a merge directive.
 *
 * @param value - The plain JavaScript value to stringify.
 * @param options - Optional {@link Yaml.StringifyOptions}; defaults apply for
 *   omitted fields.
 * @returns An `Effect` that succeeds with the YAML text, or fails with
 *   {@link Yaml.YamlStringifyError}.
 *
 * @public
 */
export const stringify = Effect.fn("effected.yaml.Yaml.stringify")(
	(value: unknown, options?: StringifyOptions) => Effect.fromResult(stringifyResultImpl(value, options)),
	SpanSeal.seal,
);

/**
 * Synchronous single-document parse, returning a `Result` instead of
 * an `Effect`. A pure escape hatch for config-time callers that cannot
 * `await` an Effect (a `vitest.config.ts` is the motivating case).
 *
 * @remarks
 * This is the package's single parse path. {@link Yaml.parse} is defined in
 * terms of it (`Effect.fromResult` behind the named span), so the two
 * variants cannot diverge. Reach for the `Effect` variant inside Effect
 * code — it carries the `Yaml.parse` tracing span — and for this one at
 * synchronous boundaries.
 *
 * Preserves the package contract — malformed and adversarial input fails
 * typed, never as a defect. Fatal diagnostics, duplicate keys and a
 * "billion laughs" alias-expansion blow-up all yield a `Failure` carrying a
 * {@link Yaml.YamlParseError}; the function never throws.
 *
 * @example
 * ```ts
 * import { Yaml } from "@effected/yaml";
 * import { Result } from "effect";
 *
 * const result = Yaml.parseResult("name: Alice\nage: 30");
 * if (Result.isSuccess(result)) {
 *   result.success; // { name: "Alice", age: 30 }
 * } else {
 *   result.failure; // YamlParseError
 * }
 * ```
 *
 * @public
 */
export function parseResult(text: string, options?: ParseOptions): Result.Result<unknown, YamlParseError> {
	return parseResultImpl(text, options);
}

/**
 * Synchronous multi-document parse, returning a `Result` instead of an
 * `Effect` — the {@link Yaml.parseResult} counterpart to
 * {@link Yaml.parseAll}. Empty input succeeds with `[null]` (the engine
 * reads `""` as one empty document, exactly as {@link Yaml.parse} yields
 * `null` for it); a single-document stream succeeds with a one-element
 * array whose value is exactly what {@link Yaml.parseResult} yields.
 *
 * @remarks
 * This is the package's single multi-document parse path.
 * {@link Yaml.parseAll} is defined in terms of it (`Effect.fromResult`
 * behind the named span), so the two variants cannot diverge. Anchors are
 * document-scoped: each document's aliases resolve against its own anchor
 * map, never a neighbor's.
 *
 * Fails with the aggregate {@link Yaml.YamlParseError} when **any** document in
 * the stream carries a fatal diagnostic (or a stream-level
 * directive-placement error), which makes it a whole-stream validity
 * check: a `Success` means every document parsed clean. Preserves the
 * package contract — malformed and adversarial input (including a
 * "billion laughs" alias bomb in any document) fails typed, never as a
 * defect; the function never throws.
 *
 * @example
 * ```ts
 * import { Yaml } from "@effected/yaml";
 * import { Result } from "effect";
 *
 * // Whole-stream validity check: fails if ANY document is invalid.
 * const result = Yaml.parseAllResult("a: 1\n---\nb: 2\n");
 * if (Result.isSuccess(result)) {
 *   result.success; // [{ a: 1 }, { b: 2 }]
 * } else {
 *   result.failure; // YamlParseError aggregating every fatal diagnostic
 * }
 * ```
 *
 * @public
 */
export function parseAllResult(
	text: string,
	options?: ParseOptions,
): Result.Result<ReadonlyArray<unknown>, YamlParseError> {
	return parseAllResultImpl(text, options);
}

/**
 * Synchronous stringify, returning a `Result` instead of an `Effect`.
 * The pure counterpart to {@link Yaml.stringify} for config-time callers
 * that cannot `await`.
 *
 * Preserves the package contract — a circular reference (`CircularReference`),
 * a value nested past the recursion budget (`NestingDepthExceeded`), an
 * object with no YAML form (`UnrepresentableObject`) or a function or
 * symbol value (`UnrepresentableValue`) yields a `Failure`
 * carrying a {@link Yaml.YamlStringifyError} rather than a thrown defect; the
 * function never throws.
 *
 * @example
 * ```ts
 * import { Yaml } from "@effected/yaml";
 * import { Result } from "effect";
 *
 * const result = Yaml.stringifyResult({ name: "Alice" });
 * if (Result.isFailure(result)) {
 *   result.failure; // YamlStringifyError
 * } else {
 *   result.success; // "name: Alice\n"
 * }
 * ```
 *
 * @public
 */
export function stringifyResult(value: unknown, options?: StringifyOptions): Result.Result<string, YamlStringifyError> {
	return stringifyResultImpl(value, options);
}

/**
 * Strip comments from YAML text. Without `replaceCh`, comment characters
 * are removed (line breaks are kept, so line numbers stay stable); with a
 * `replaceCh` (e.g. `" "`), each comment character is replaced instead,
 * keeping all offsets stable. Quote-aware: `#` inside quoted scalars is
 * content, not a comment. Pure and total.
 *
 * @param text - The YAML source to strip.
 * @param replaceCh - Optional single character replacing each stripped
 *   comment character (offset-preserving).
 * @returns The text without comments.
 *
 * @public
 */
export function stripComments(text: string, replaceCh?: string): string {
	let result = "";
	let i = 0;
	let inComment = false;
	let inSingleQuote = false;
	let inDoubleQuote = false;

	while (i < text.length) {
		const ch = text[i] as string;

		if (inComment) {
			if (ch === "\n") {
				inComment = false;
				result += ch;
			} else if (replaceCh !== undefined) {
				result += replaceCh;
			}
		} else if (inDoubleQuote) {
			result += ch;
			if (ch === "\\" && i + 1 < text.length) {
				i++;
				result += text[i];
			} else if (ch === '"') {
				inDoubleQuote = false;
			}
		} else if (inSingleQuote) {
			result += ch;
			if (ch === "'" && i + 1 < text.length && text[i + 1] === "'") {
				i++;
				result += text[i];
			} else if (ch === "'") {
				inSingleQuote = false;
			}
		} else if (ch === '"') {
			inDoubleQuote = true;
			result += ch;
		} else if (ch === "'") {
			inSingleQuote = true;
			result += ch;
		} else if (ch === "#") {
			const prev = i > 0 ? text[i - 1] : "\n";
			if (prev === " " || prev === "\t" || prev === "\n" || i === 0) {
				inComment = true;
				if (replaceCh !== undefined) {
					result += replaceCh;
				}
			} else {
				result += ch;
			}
		} else {
			result += ch;
		}

		i++;
	}

	return result;
}

/**
 * Compare two YAML strings for semantic equality: comments, whitespace,
 * formatting and mapping key order are ignored; sequence order is
 * significant. Input {@link Yaml.parse} refuses is never equal to anything:
 * parse errors, duplicate keys or a second document on either side yield
 * `false`. Pure and total.
 *
 * @param a - The first YAML source.
 * @param b - The second YAML source.
 * @returns `true` when `a` and `b` decode to structurally equal values.
 *
 * @public
 */
export function equals(a: string, b: string): boolean {
	const va = parseForEquality(a);
	const vb = parseForEquality(b);
	if (va.malformed || vb.malformed) return false;
	return deepEqualValues(va.value, vb.value);
}

/**
 * Compare a YAML string against an existing JavaScript value with the
 * same semantics as {@link Yaml.equals}: `text` that {@link Yaml.parse}
 * refuses yields `false`.
 * Pure and total.
 *
 * @param text - The YAML source to decode and compare.
 * @param value - The plain JavaScript value to compare against.
 * @returns `true` when `text` decodes to a value structurally equal to
 *   `value`.
 *
 * @public
 */
export function equalsValue(text: string, value: unknown): boolean {
	const v = parseForEquality(text);
	if (v.malformed) return false;
	return deepEqualValues(v.value, value);
}

/**
 * The codec between one YAML document and an undecoded value, under `options`
 * on decode and the default stringify options on encode.
 */
function valueCodec(options?: ParseOptions): Schema.Codec<unknown, string> {
	return Schema.String.pipe(
		Schema.decodeTo(
			Schema.Unknown,
			SchemaTransformation.transformEffect({
				decode: (input: string) =>
					parse(input, options).pipe(
						Effect.mapError((error) => new SchemaIssue.InvalidValue({ message: error.message }, input)),
					),
				encode: (value: unknown) =>
					Effect.fromResult(stringifyResultImpl(value)).pipe(
						Effect.mapError((error) => new SchemaIssue.InvalidValue({ message: error.message }, value)),
					),
			}),
		),
	);
}

/**
 * The codec between YAML text and an undecoded value: it decodes a single
 * document into a plain value with the default {@link Yaml.ParseOptions} and
 * encodes a value to YAML text with the default stringify options. For other
 * parse options, pass them to {@link Yaml.schemaFromString} with
 * `Schema.Unknown` as the target.
 *
 * @public
 */
export const FromString: Schema.Codec<unknown, string> = valueCodec();

/**
 * Compose the YAML codec with a target schema, yielding a
 * `Schema<A, string>` that decodes YAML straight into a validated domain
 * value, and encodes one with default stringify options. The target's
 * decoding/encoding service requirements flow through.
 *
 * Schema-producing: each call returns a fresh schema whose derivation caches
 * are not shared across calls. Bind the result to a `const` on hot paths; for
 * an undecoded value under the default options use {@link Yaml.FromString}.
 *
 * @param target - The domain schema decoded values must satisfy.
 * @param options - Optional {@link Yaml.ParseOptions} applied on decode.
 * @returns A `Schema.Codec<T, string>` decoding YAML text straight into `T`.
 *
 * @public
 */
export function schemaFromString<T, E, RD = never, RE = never>(
	target: Schema.Codec<T, E, RD, RE>,
	options?: ParseOptions,
): Schema.Codec<T, string, RD, RE> {
	return valueCodec(options).pipe(
		Schema.decodeTo(target as unknown as Schema.Codec<T, unknown, RD, RE>),
	) as unknown as Schema.Codec<T, string, RD, RE>;
}

/**
 * The codec between a multi-document YAML stream and one validated value per
 * document. `target` is the schema of ONE document: every document of the
 * stream is decoded through it, in order, and an array of values is encoded
 * back into a `---`-separated stream with default stringify options.
 *
 * Schema-producing: bind the result to a `const` on hot paths (see
 * {@link Yaml.schemaFromString}).
 *
 * @example
 * ```ts
 * import { Yaml } from "@effected/yaml";
 * import { Effect, Schema } from "effect";
 *
 * const Ports = Yaml.schemaAllFromString(Schema.Struct({ port: Schema.Number }));
 *
 * const program = Effect.gen(function* () {
 *   return yield* Schema.decodeEffect(Ports)("port: 1\n---\nport: 2\n");
 *   // => [{ port: 1 }, { port: 2 }]
 * });
 * ```
 *
 * @param target - The domain schema each document's value must satisfy.
 * @param options - Optional {@link Yaml.ParseOptions} applied on decode.
 * @returns A `Schema.Codec<ReadonlyArray<T>, string>` over the whole stream.
 *
 * @public
 */
export function schemaAllFromString<T, E, RD = never, RE = never>(
	target: Schema.Codec<T, E, RD, RE>,
	options?: ParseOptions,
): Schema.Codec<ReadonlyArray<T>, string, RD, RE> {
	return Schema.String.pipe(
		Schema.decodeTo(
			Schema.Array(Schema.Unknown),
			SchemaTransformation.transformEffect({
				decode: (input: string) =>
					parseAll(input, options).pipe(
						Effect.mapError((error) => new SchemaIssue.InvalidValue({ message: error.message }, input)),
					),
				encode: (values: ReadonlyArray<unknown>) =>
					Effect.gen(function* () {
						if (values.length === 0) return "";
						const parts: Array<string> = [];
						for (let index = 0; index < values.length; index++) {
							const yaml = yield* Effect.fromResult(stringifyResultImpl(values[index])).pipe(
								Effect.mapError((error) => new SchemaIssue.InvalidValue({ message: error.message }, values)),
							);
							parts.push(index > 0 ? `---\n${yaml}` : yaml);
						}
						return parts.join("");
					}),
			}),
		),
		Schema.decodeTo(Schema.Array(target as unknown as Schema.Codec<T, unknown, RD, RE>)),
	) as unknown as Schema.Codec<ReadonlyArray<T>, string, RD, RE>;
}

/**
 * Bind a target schema to the YAML codec once, yielding the composed
 * schema plus pre-derived `decode`/`encode` directions — the
 * {@link Yaml.schemaFromString} composition without the generic `Schema` machinery
 * at every use site. Binds the plain single-document form only: default
 * {@link Yaml.ParseOptions} on decode, default stringify options on encode;
 * for multi-document streams compose over {@link Yaml.schemaAllFromString}
 * directly.
 *
 * Both directions fail with `Schema.SchemaError`, exactly as
 * `Schema.decodeEffect`/`Schema.encodeEffect` over {@link Yaml.schemaFromString}
 * would; the target's decoding/encoding service requirements flow through.
 *
 * @remarks
 * Schema-producing: each call composes a fresh schema and derives both
 * directions from it. Bind the result to a `const` — that single binding is
 * the point.
 *
 * @example
 * ```ts
 * import { Yaml } from "@effected/yaml";
 * import { Effect, Schema } from "effect";
 *
 * const Config = Schema.Struct({ port: Schema.Number });
 * const config = Yaml.bind(Config);
 *
 * const program = Effect.gen(function* () {
 *   const value = yield* config.decode("port: 3000");
 *   const text = yield* config.encode(value);
 *   return [value, text] as const;
 * });
 * ```
 *
 * @param target - The domain schema decoded values must satisfy.
 * @returns A {@link Yaml.BoundCodec} carrying the composed schema and its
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

// ── Equality internals ──────────────────────────────────────────────────────

/**
 * Parse for `equals`/`equalsValue`: any recorded error — fatal or not — or a
 * DuplicateKey warning marks the input malformed (never equal to anything).
 */
function parseForEquality(text: string): { readonly malformed: boolean; readonly value: unknown } {
	const doc = composeOnlyDocument(text, {}, READ_ALL);
	if (doc.errors.length > 0 || doc.warnings.some((w) => w.code === "DuplicateKey")) {
		return { malformed: true, value: undefined };
	}
	// An alias bomb parses clean but blows up on expansion, and a collection
	// used as a key has no plain value: both are malformed here.
	return Result.match(readValue(doc.contents, 100), {
		onFailure: () => ({ malformed: true, value: undefined }),
		onSuccess: (value) => ({ malformed: false, value }),
	});
}

/**
 * Deep structural equality over plain values: NaN equals NaN, mapping key
 * order ignored, sequence order significant.
 */
function deepEqualValues(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b)) {
		return true;
	}
	if (a === null || b === null) return false;
	if (typeof a !== typeof b) return false;

	if (Array.isArray(a)) {
		if (!Array.isArray(b) || a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) {
			if (!deepEqualValues(a[i], b[i])) return false;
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
			if (!Object.hasOwn(bObj, key) || !deepEqualValues(aObj[key], bObj[key])) return false;
		}
		return true;
	}

	return false;
}
