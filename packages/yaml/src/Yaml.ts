// The `Yaml` facade: value-level parsing, stringification, comment stripping,
// semantic equality and the flagship schema factories, plus the parse and
// stringify options and errors they raise.
//
// `Yaml` is a namespace of statics over the internal engine and the schema
// layer — not itself a schema class. Per the package Effect-wrapping policy,
// `parse`/`parseAll`/`stringify` and schema decoding carry real typed error
// channels; `stripComments`/`equals`/`equalsValue` are pure total functions.
//
// Cycle firewall: the internal engine returns raw `{ code, message, offset,
// length }` diagnostic records and plain document records; this module
// materializes YamlDiagnostic instances (deriving `line`/`character` from
// `offset`) and constructs the aggregate YamlParseError / YamlStringifyError.
// The dependency edge runs facade → engine only, so `noImportCycles` stays
// satisfied.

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
import {
	AliasExpansionBudgetExceeded,
	CollectionStyle,
	QuoteCompat,
	QuoteStyle,
	ScalarStyle,
	nodeToJsValue,
} from "./internal/node.js";
import type { ParseOptionsInput, StringifyOptionsInput } from "./internal/options.js";
import type { RawYamlDocument } from "./internal/raw-document.js";
import { StringifyDepthExceeded, StringifyFailure, stringifyValue } from "./internal/stringifier.js";
import { YamlDiagnostic, lazyLineIndex } from "./internal/yamlDiagnostic.js";

/**
 * Options controlling parse behavior. All fields are omissible; absent fields
 * resolve to `strict` `true`, `maxAliasCount` `100` (the alias-based
 * denial-of-service guard) and `uniqueKeys` `true` (duplicate mapping keys
 * are errors).
 *
 * Construct with the validated `YamlParseOptions.make({ ... })` static — the
 * kit convention (never `new`). Call sites that take a `YamlParseOptions`
 * also accept a structurally-matching plain literal.
 *
 * @example
 * ```ts
 * import { Yaml, YamlParseOptions } from "@effected/yaml";
 *
 * const options = YamlParseOptions.make({ maxAliasCount: 50 });
 * const parsed = Yaml.parse("a: 1", options);
 * ```
 *
 * @public
 */
export class YamlParseOptions extends Schema.Class<YamlParseOptions>("YamlParseOptions")({
	strict: Schema.optionalKey(Schema.Boolean),
	maxAliasCount: Schema.optionalKey(Schema.Number),
	uniqueKeys: Schema.optionalKey(Schema.Boolean),
}) {}

/**
 * Options controlling stringify behavior. All fields are omissible; absent
 * fields resolve to `indent` `2`, `lineWidth` `0`, `defaultScalarStyle`
 * `"plain"`, `defaultCollectionStyle` `"block"`, `sortKeys` `false`,
 * `indentSequences` `false`, `quoteStyle` `"single"`, `quoteCompat` absent
 * (no dialect-compat quoting), `finalNewline` `true` and `forceDefaultStyles`
 * `false`.
 *
 * `lineWidth` controls column-based scalar folding. The default `0` (and any
 * value `<= 0`) never wraps; a positive value folds long plain, double-quoted and
 * block-folded (`>`) scalars at approximately that column, inserting only
 * semantically transparent line breaks. Block-literal (`|`) content is never
 * folded — literal blocks preserve their bytes by definition. Folding is a
 * value-path feature only: `YamlDocument#stringify` and the `YamlFormat`
 * helpers accept these options but do not fold (see `lineWidth`).
 *
 * `indentSequences` controls the presentation of block sequences nested under
 * a mapping key: `false` (the default) emits them at the key's column, while
 * `true` indents them one level,
 * matching the `yaml` npm package's default output. Top-level sequences stay
 * at column zero in both modes.
 *
 * `quoteStyle` selects the quote character used when a `plain`-styled scalar
 * (the `defaultScalarStyle` default) turns out to require quoting: `"single"`
 * (the default) emits `'@parcel/watcher'`, while `"double"` emits `"@parcel/watcher"`, matching the `yaml` npm
 * package's `singleQuote: false` output. It is a fallback selector only:
 * scalars that need no quoting stay plain, and an explicit
 * `defaultScalarStyle` of `"single-quoted"` or `"double-quoted"` still wins.
 *
 * A string the requested scalar style cannot hold is written in one that can,
 * so it reads back exactly. A carriage return or another C0 control character
 * always makes it double-quoted, as does a block style inside a flow
 * collection, and so does a tab on the plain fallback path. A string with
 * line breaks is a block scalar where one is requested as plain or
 * single-quoted.
 *
 * Construct with the validated `YamlStringifyOptions.make({ ... })` static —
 * the kit convention (never `new`). Call sites that take a
 * `YamlStringifyOptions` also accept a structurally-matching plain literal.
 *
 * @example
 * ```ts
 * import { Yaml, YamlStringifyOptions } from "@effected/yaml";
 *
 * const options = YamlStringifyOptions.make({ indentSequences: true });
 * const yaml = Yaml.stringify({ key: ["a", "b"] }, options);
 * // key:
 * //   - a
 * //   - b
 * ```
 *
 * @public
 */
export class YamlStringifyOptions extends Schema.Class<YamlStringifyOptions>("YamlStringifyOptions")({
	indent: Schema.optionalKey(Schema.Number),
	/**
	 * Column at which to fold long scalars. Default `0` (and any value `<= 0`)
	 * never wraps; a positive value folds plain, double-quoted and block-folded
	 * (`>`) scalars at approximately that column, never block-literal (`|`).
	 *
	 * Takes effect only through {@link Yaml.stringify} and
	 * {@link Yaml.stringifyResult} — the two entry points that accept these
	 * options on the value path. The schema factories ({@link Yaml.fromString},
	 * {@link Yaml.schema}, {@link Yaml.YamlFromString}) encode with default
	 * stringify options (`lineWidth` `0`), so their output never folds. The
	 * document/node path — `YamlDocument#stringify` and the `YamlFormat`
	 * helpers built on it — threads the field into its render context but
	 * never reads it, so it is inert there.
	 */
	lineWidth: Schema.optionalKey(Schema.Number),
	defaultScalarStyle: Schema.optionalKey(ScalarStyle),
	defaultCollectionStyle: Schema.optionalKey(CollectionStyle),
	sortKeys: Schema.optionalKey(Schema.Boolean),
	indentSequences: Schema.optionalKey(Schema.Boolean),
	/**
	 * Quote style used when a `plain`-styled scalar requires quoting. Default
	 * `"single"`. `"double"` renders
	 * the same scalars double-quoted instead, matching the `yaml` npm
	 * package's `singleQuote: false` output.
	 *
	 * Affects only the plain fallback: scalars that need no quoting stay
	 * plain, and an explicit `defaultScalarStyle` of `"single-quoted"` or
	 * `"double-quoted"` is unaffected.
	 */
	quoteStyle: Schema.optionalKey(QuoteStyle),
	/**
	 * Additionally quote plain scalars a foreign resolution dialect would
	 * coerce to a non-string. Absent (the default) adds no quoting beyond the
	 * YAML 1.2 Core Schema rules.
	 *
	 * `"yaml-1.1"` quotes every plain scalar a YAML 1.1 parser (js-yaml,
	 * PyYAML, libyaml, and the `yaml` npm package's YAML 1.1 schema, whose
	 * lenient resolvers set the outer bound) would implicitly resolve to a
	 * non-string: the extended
	 * boolean spellings (`y`/`yes`/`on`/`off` and case variants — the "Norway
	 * problem"), timestamps (`2024-01-15`, `2001-12-15T02:59:43.1Z`, the
	 * space-separated 1.1 forms), sexagesimal numbers (`1:30`,
	 * `190:20:30.15`), underscore-separated numbers (`1_000`) and the
	 * base-2/8/16 integer forms (`0b1010_0111`, `0777`, `0x_FF`). Use it when
	 * emitted output is parsed downstream by a YAML 1.1 consumer and blanket
	 * `defaultScalarStyle` quoting is too noisy.
	 *
	 * Strictly additive: it never un-quotes anything the 1.2 rules require
	 * quoted, strings no 1.1 parser coerces stay plain, and the quote
	 * character stays governed by `quoteStyle`. Scalars carrying an explicit
	 * tag are exempt, exactly like the 1.2 type-conflict check. Applies
	 * wherever the plain fallback renders — values, mapping keys, flow items —
	 * on both the value path ({@link Yaml.stringify},
	 * {@link Yaml.stringifyResult}) and the node path (`YamlDocument#stringify`
	 * and the `YamlFormat` helpers).
	 */
	quoteCompat: Schema.optionalKey(QuoteCompat),
	finalNewline: Schema.optionalKey(Schema.Boolean),
	forceDefaultStyles: Schema.optionalKey(Schema.Boolean),
}) {}

/**
 * Error-recovery parse failure: aggregates every fatal {@link YamlDiagnostic}
 * encountered, so a single failure reports the whole batch. Raised by
 * {@link Yaml.parse}, {@link Yaml.parseAll}, `YamlDocument.parse`/`parseAll`
 * and the decode direction of the schema factories. The error itself has no
 * `code` field: read the code from the diagnostics —
 * `error.diagnostics[0].code` is the primary failure.
 *
 * @remarks
 * The `message` renders each diagnostic's position 1-based
 * (`line + 1:character + 1`) for human readers — a CLI printing this string
 * shows the line/column a person counts in their editor. The structured
 * {@link YamlDiagnostic} `line`/`character` fields stay 0-based (LSP
 * convention); the offset applies to the rendered message only. A
 * `MultiDocumentStream` failure also names the functions that read a stream.
 *
 * @public
 */
export class YamlParseError extends Schema.TaggedError<YamlParseError>()("YamlParseError", {
	diagnostics: Schema.Array(YamlDiagnostic),
	input: Schema.String,
}) {
	override get message(): string {
		const count = this.diagnostics.length;
		const summary = this.diagnostics
			.map((d) => {
				const at = `${d.code} at ${d.line + 1}:${d.character + 1}`;
				// This one message quotes nothing from the source, so it is safe to print.
				return d.code === "MultiDocumentStream" ? `${at} (${d.message})` : at;
			})
			.join("; ");
		return `YAML parse failed with ${count} error${count === 1 ? "" : "s"}: ${summary}`;
	}
}

/**
 * Stringification failure, carrying structured {@link YamlDiagnostic} entries
 * and the offending value. Raised by {@link Yaml.stringify},
 * `YamlDocument#stringify` and the encode direction of the schema factories
 * on a circular reference (`CircularReference`), a value nested past the
 * stringifier's recursion budget (`NestingDepthExceeded`), an object that is
 * not a plain object, an array or a valid `Date` (`UnrepresentableObject`) or
 * another value with no YAML representation (`UnrepresentableValue` — a
 * function or a symbol). The
 * error itself has no `code` field: read the code from the diagnostics —
 * `error.diagnostics[0].code` is the primary failure.
 *
 * @public
 */
export class YamlStringifyError extends Schema.TaggedError<YamlStringifyError>()("YamlStringifyError", {
	diagnostics: Schema.Array(YamlDiagnostic),
	value: Schema.Unknown,
}) {
	override get message(): string {
		const summary = this.diagnostics.map((d) => d.message).join("; ");
		return `YAML stringify failed: ${summary}`;
	}
}

// ── Internal helpers ────────────────────────────────────────────────────────

/** What reads a stream of several documents into plain values. */
const READ_ALL = "Yaml.parseAll, Yaml.parseAllResult or Yaml.allFromString";

const toParseInput = (options?: YamlParseOptions): ParseOptionsInput =>
	options === undefined
		? {}
		: {
				strict: options.strict,
				maxAliasCount: options.maxAliasCount,
				uniqueKeys: options.uniqueKeys,
			};

const toStringifyInput = (options?: YamlStringifyOptions): StringifyOptionsInput =>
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
	return records.map((r) => YamlDiagnostic.fromRaw(r, index()));
};

/**
 * Map an internal stringifier throw to its typed {@link YamlStringifyError},
 * or return `undefined` for any other defect (which the caller re-throws).
 * Shared by every stringify path — `Yaml.stringify`/`stringifyResult`, the
 * schema encoders, `YamlDocument#stringifyResult` and `YamlFormat.modify`'s
 * backstop — so all of them surface the hardening guards (circular
 * reference, unrepresentable object or value, nesting-depth cap) identically.
 *
 * @internal
 */
export const stringifyDefectToError = (defect: unknown, value: unknown): YamlStringifyError | undefined => {
	if (defect instanceof StringifyFailure) {
		return new YamlStringifyError({
			diagnostics: [
				YamlDiagnostic.make({
					code: defect.code,
					message: defect.reason,
					offset: 0,
					length: 0,
					line: 0,
					character: 0,
				}),
			],
			value,
		});
	}
	// Deeply-nested acyclic value overflowed the stringifier's recursion budget —
	// surface it as a fatal stringify error, not a stack-overflow defect.
	if (defect instanceof StringifyDepthExceeded) {
		return new YamlStringifyError({
			diagnostics: [
				YamlDiagnostic.make({
					code: "NestingDepthExceeded",
					message: defect.message,
					offset: 0,
					length: 0,
					line: 0,
					character: 0,
				}),
			],
			value,
		});
	}
	return undefined;
};

/**
 * Synchronous single-document parse returning a `Result`. The pure
 * engine bypasses the Effect runtime entirely: the composer, the failure
 * collection and the alias-expansion budget all run inline, and every failure
 * mode (fatal diagnostics, duplicate keys, a "billion laughs" blow-up) yields
 * a `Failure` carrying a typed {@link YamlParseError} — never a throw.
 */
const parseResultImpl = (text: string, options?: YamlParseOptions): Result.Result<unknown, YamlParseError> => {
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
 * into one {@link YamlParseError}; each document's value is extracted against
 * its own independent anchor map (anchors are document-scoped in a stream),
 * with the alias-expansion budget materialized as a typed failure.
 */
const parseAllResultImpl = (
	text: string,
	options?: YamlParseOptions,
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
		if (Result.isFailure(read)) unreadable.push(...read.failure);
		else values.push(read.success);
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
 * carrying a typed {@link YamlStringifyError}, never a thrown defect.
 */
const stringifyResultImpl = (
	value: unknown,
	options?: YamlStringifyOptions,
): Result.Result<string, YamlStringifyError> =>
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
 * every fatal-code error, plus DuplicateKey warnings promoted to errors when
 * `uniqueKeys` is in force. Order preserved:
 * fatals first, then promotions.
 */
const failureRecords = (doc: RawYamlDocument, uniqueKeys: boolean): ReadonlyArray<RawDiagnostic> => {
	const fatal = doc.errors.filter((e) => isFatalCode(e.code));
	if (fatal.length > 0) return fatal;
	return uniqueKeys ? doc.warnings.filter((w) => w.code === "DuplicateKey") : [];
};

// ── Bound codec ─────────────────────────────────────────────────────────────

/**
 * A domain codec pre-bound to its two directions, returned by
 * {@link Yaml.bind}: the composed `schema` (what {@link Yaml.schema} returns)
 * plus `decode` and `encode` functions derived from it once, so callers need
 * no generic `Schema` machinery at the use site.
 *
 * @public
 */
export interface YamlBoundCodec<T, RD = never, RE = never> {
	/** The composed codec decoding a YAML `string` straight into `T`. */
	readonly schema: Schema.Codec<T, string, RD, RE>;
	/** Decode a single-document YAML string into a validated `T`. */
	readonly decode: (text: string) => Effect.Effect<T, Schema.SchemaError, RD>;
	/** Encode a `T` back to YAML text with default stringify options. */
	readonly encode: (value: T) => Effect.Effect<string, Schema.SchemaError, RE>;
}

// ── Facade ──────────────────────────────────────────────────────────────────

/**
 * Static entry points for YAML parsing, stringification, comment stripping,
 * semantic equality and the schema factories. Not instantiable.
 *
 * @remarks
 * `parse`/`parseAll`/`stringify` and the schema factories carry real typed
 * error channels — including the hardening guards (an alias-expansion budget
 * on decode, a nesting-depth cap on encode) that keep malformed or
 * adversarial input on the typed channel instead of surfacing as an unhandled
 * defect. `stripComments`/`equals`/`equalsValue` are pure total functions.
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
 * @public
 */
export class Yaml {
	private constructor() {}

	/**
	 * Parse a single YAML document into a plain JavaScript value, resolving
	 * anchors and aliases. Error-recovery parsing: collects every fatal
	 * diagnostic and fails once with the aggregate {@link YamlParseError}.
	 * Returns `unknown`, never `any`.
	 *
	 * A "billion laughs" alias-expansion blow-up (an alias chain whose
	 * resolved size grows exponentially relative to `maxAliasCount`) also
	 * fails through {@link YamlParseError} with an `AliasCountExceeded`
	 * diagnostic, never as an unhandled defect.
	 *
	 * A JavaScript object has string keys only, so a mapping or a sequence used
	 * as a key (`{a: 1}: 2`), or an alias of one, fails with a `CollectionKey`
	 * diagnostic at the key. `YamlDocument.parse` represents such a key.
	 *
	 * A stream of several documents fails with a `MultiDocumentStream`
	 * diagnostic at the second one: read it with {@link Yaml.parseAll}.
	 *
	 * Defined in terms of {@link Yaml.parseResult} — synchronous callers can
	 * use that variant directly.
	 *
	 * @param text - The YAML source to parse.
	 * @param options - Optional {@link YamlParseOptions}; defaults apply for
	 *   omitted fields.
	 * @returns An `Effect` that succeeds with the decoded value, or fails with
	 *   the aggregate {@link YamlParseError}.
	 */
	static readonly parse = Effect.fn("effected.yaml.Yaml.parse")(
		(text: string, options?: YamlParseOptions) => Effect.fromResult(Yaml.parseResult(text, options)),
		SpanSeal.seal,
	);

	/**
	 * Parse a multi-document YAML stream into an array of plain JavaScript
	 * values (one per document, in order). Any fatal diagnostic in any
	 * document — or a stream-level directive-placement error — fails the
	 * whole Effect with the aggregate {@link YamlParseError}.
	 *
	 * A "billion laughs" alias-expansion blow-up in any document also fails
	 * through {@link YamlParseError} with an `AliasCountExceeded` diagnostic,
	 * never as an unhandled defect.
	 *
	 * Defined in terms of {@link Yaml.parseAllResult} — synchronous callers
	 * can use that variant directly.
	 *
	 * @param text - The YAML stream to parse.
	 * @param options - Optional {@link YamlParseOptions}; defaults apply for
	 *   omitted fields.
	 * @returns An `Effect` that succeeds with one value per document, or fails
	 *   with the aggregate {@link YamlParseError}.
	 */
	static readonly parseAll = Effect.fn("effected.yaml.Yaml.parseAll")(
		(text: string, options?: YamlParseOptions) => Effect.fromResult(Yaml.parseAllResult(text, options)),
		SpanSeal.seal,
	);

	/**
	 * Stringify a plain JavaScript value as YAML. Fails with
	 * {@link YamlStringifyError} on circular references (`CircularReference`),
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
	 * `YamlDocument#stringify`), which leaves a parsed plain `<<` key unquoted
	 * so it keeps its merge-key meaning, and the asymmetry is deliberate: a
	 * `"<<"` key on a plain JavaScript object is an ordinary string key that
	 * never carried merge semantics, so emitting it plain would silently turn
	 * ordinary data into a merge directive.
	 *
	 * @param value - The plain JavaScript value to stringify.
	 * @param options - Optional {@link YamlStringifyOptions}; defaults apply for
	 *   omitted fields.
	 * @returns An `Effect` that succeeds with the YAML text, or fails with
	 *   {@link YamlStringifyError}.
	 */
	static readonly stringify = Effect.fn("effected.yaml.Yaml.stringify")(
		(value: unknown, options?: YamlStringifyOptions) => Effect.fromResult(stringifyResultImpl(value, options)),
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
	 * {@link YamlParseError}; the method never throws.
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
	static parseResult(text: string, options?: YamlParseOptions): Result.Result<unknown, YamlParseError> {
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
	 * Fails with the aggregate {@link YamlParseError} when **any** document in
	 * the stream carries a fatal diagnostic (or a stream-level
	 * directive-placement error), which makes it a whole-stream validity
	 * check: a `Success` means every document parsed clean. Preserves the
	 * package contract — malformed and adversarial input (including a
	 * "billion laughs" alias bomb in any document) fails typed, never as a
	 * defect; the method never throws.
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
	static parseAllResult(
		text: string,
		options?: YamlParseOptions,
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
	 * carrying a {@link YamlStringifyError} rather than a thrown defect; the
	 * method never throws.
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
	static stringifyResult(value: unknown, options?: YamlStringifyOptions): Result.Result<string, YamlStringifyError> {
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
	 */
	static stripComments(text: string, replaceCh?: string): string {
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
	 */
	static equals(a: string, b: string): boolean {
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
	 */
	static equalsValue(text: string, value: unknown): boolean {
		const v = parseForEquality(text);
		if (v.malformed) return false;
		return deepEqualValues(v.value, value);
	}

	/**
	 * A `Schema<unknown, string>` decoding a single YAML document with the
	 * given `options` (defaults when omitted) and encoding values back to
	 * YAML text with default stringify options.
	 *
	 * Schema-producing: each call returns a fresh schema whose derivation
	 * caches are not shared across calls. Bind the result to a `const` on hot
	 * paths; for the default-options case use {@link Yaml.YamlFromString}.
	 */
	static fromString(options?: YamlParseOptions): Schema.Codec<unknown, string> {
		return Schema.String.pipe(
			Schema.decodeTo(
				Schema.Unknown,
				SchemaTransformation.transformEffect({
					decode: (input: string) =>
						Yaml.parse(input, options).pipe(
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
	 * The zero-config `Schema<unknown, string>` — `Yaml.fromString()` with
	 * default options, pre-bound so the common case needs no memoization
	 * discipline.
	 */
	static readonly YamlFromString: Schema.Codec<unknown, string> = Yaml.fromString();

	/**
	 * A `Schema<ReadonlyArray<unknown>, string>` decoding a multi-document
	 * YAML stream into one value per document, and encoding an array of
	 * values back into a `---`-separated stream.
	 *
	 * Schema-producing: bind the result to a `const` on hot paths (see
	 * {@link Yaml.fromString}).
	 */
	static allFromString(options?: YamlParseOptions): Schema.Codec<ReadonlyArray<unknown>, string> {
		return Schema.String.pipe(
			Schema.decodeTo(
				Schema.Array(Schema.Unknown),
				SchemaTransformation.transformEffect({
					decode: (input: string) =>
						Yaml.parseAll(input, options).pipe(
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
		);
	}

	/**
	 * Compose {@link Yaml.fromString} with a target schema, yielding a
	 * `Schema<A, string>` that decodes YAML straight into a validated domain
	 * value. The target's decoding/encoding service requirements flow through.
	 *
	 * Schema-producing: bind the result to a `const` on hot paths (see
	 * {@link Yaml.fromString}).
	 *
	 * @param target - The domain schema decoded values must satisfy.
	 * @param options - Optional {@link YamlParseOptions} applied on decode.
	 * @returns A `Schema.Codec<T, string>` decoding YAML text straight into `T`.
	 */
	static schema<T, E, RD = never, RE = never>(
		target: Schema.Codec<T, E, RD, RE>,
		options?: YamlParseOptions,
	): Schema.Codec<T, string, RD, RE> {
		return Yaml.fromString(options).pipe(
			Schema.decodeTo(target as unknown as Schema.Codec<T, unknown, RD, RE>),
		) as unknown as Schema.Codec<T, string, RD, RE>;
	}

	/**
	 * Bind a target schema to the YAML codec once, yielding the composed
	 * schema plus pre-derived `decode`/`encode` directions — the
	 * {@link Yaml.schema} composition without the generic `Schema` machinery
	 * at every use site. Binds the plain single-document form only: default
	 * {@link YamlParseOptions} on decode, default stringify options on encode;
	 * for multi-document streams compose over {@link Yaml.allFromString}
	 * directly.
	 *
	 * Both directions fail with `Schema.SchemaError`, exactly as
	 * `Schema.decodeEffect`/`Schema.encodeEffect` over {@link Yaml.schema}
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
	 * @returns A {@link YamlBoundCodec} carrying the composed schema and its
	 *   two pre-bound directions.
	 */
	static bind<T, E, RD = never, RE = never>(target: Schema.Codec<T, E, RD, RE>): YamlBoundCodec<T, RD, RE> {
		const schema = Yaml.schema(target);
		return {
			schema,
			decode: Schema.decodeEffect(schema),
			encode: Schema.encodeEffect(schema),
		};
	}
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
