/**
 * Formats YAML text and modifies values at a path as byte-minimal edits that
 * preserve comments and layout elsewhere.
 *
 * @example
 * ```ts
 * import { YamlFormat } from "@effected/yaml";
 * import { Effect } from "effect";
 *
 * const formatted = YamlFormat.formatToString("a:   1\nb:\n    - x\n    - y # c\n");
 * // => "a: 1\nb:\n- x\n- y # c\n"
 *
 * const program = Effect.gen(function* () {
 *   return yield* YamlFormat.modifyToString("port: 3000 # dev\n", ["port"], 8080);
 *   // => "port: 8080 # dev\n"
 * });
 * ```
 *
 * @remarks
 * `format`/`formatToString` are pure and total (edit computation never fails
 * — malformed input yields no edits rather than corrupting the document).
 * `modify`/`modifyToString` carry a real error channel: navigation failures
 * against the composed AST raise {@link YamlFormat.YamlModificationError}, which — per
 * the structure-preserving-errors house rule — carries
 * `diagnostics: ReadonlyArray<YamlDiagnostic.YamlDiagnostic>`, never a collapsed `reason`
 * string.
 *
 * `format`/`formatToString` handle multi-document streams whole — every
 * document is re-emitted in order with its own framing, never a silently
 * truncated stream. `modify`/`modifyToString` are **single-document**: a
 * {@link YamlEdit.Path} carries no document index, so which document of a stream
 * a path names is a rule the format does not define, and a multi-document
 * stream fails typed with a `MultiDocumentStream` diagnostic rather than
 * guessing. Parse a stream with {@link Yaml.parseAll} /
 * `Yaml.parseAllResult`.
 *
 * **Directive-carrying input is refused on every path.** The stringifier does
 * not re-emit `%YAML`/`%TAG` directive lines, and re-emitting a document
 * without its `%TAG` while keeping the shorthand tags that depend on it
 * (`!e!foo`) turns a valid file into one no parser can read. So
 * `format`/`formatToString` leave such input byte-identical (no edits), and
 * `modify`/`modifyToString` fail typed with a `DirectiveCarryingDocument`
 * diagnostic. Directive re-emission is unimplemented, and the refusal is what
 * stops the corruption.
 *
 * @packageDocumentation
 */

// The formatting/modification concept: computing non-mutating edits that
// reformat a document or change a value at a path, via the library's
// parse → transform AST → stringify → diff pipeline.
//
// Cycle firewall: this module drives the internal engine directly
// (`composeFirstDocumentCounted`, `stringifyDocument`) exactly as `Yaml.ts`
// does; nothing imports `YamlFormat.ts` back.
//
// `format` does not catch the internal stringifier's `StringifyFailure` (the
// circular-reference guard) or `StringifyDepthExceeded`: it builds its output
// AST from already-parsed, composer-bounded nodes, so neither can fire there.
//
// `modify` lowers the caller's value with `jsValueToNode`, which runs BOTH
// guards itself — failing typed with a `CircularReference` /
// `NestingDepthExceeded` diagnostic — and refuses a function or symbol with
// `UnrepresentableValue` and an object that is not plain with
// `UnrepresentableObject`, as the value path does. The depth guard starts counting at the
// target's own depth in the document (the path length), not at zero: the
// stringifier counts from the document root, so a value lowered from zero
// could pass the lowering guard and still trip the stringifier's cap one key
// down. As a backstop, `modify` also maps either stringifier throw into a
// typed `YamlModificationError` through the shared `stringifyDefectToError`
// triage, so no input reaches the caller as a defect.

import * as ByteOrderMark from "@effected/source/ByteOrderMark";
import * as LineEnding from "@effected/source/LineEnding";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { joinOptional, withCommentFields } from "./internal/composer/comments.js";
import { EMPTY_DOCUMENT, composeAllDocuments, composeFirstDocumentCounted } from "./internal/composer/document.js";
import { MAX_NESTING_DEPTH } from "./internal/composer/state.js";
import type { RawDiagnostic } from "./internal/diagnostics.js";
import { isFatalCode } from "./internal/diagnostics.js";
import type { RawEdit } from "./internal/diff.js";
import { computeEdits, joinTouching } from "./internal/diff.js";
import type { Path, Segment } from "./internal/edit.js";
import { Range } from "./internal/edit.js";
import { lfTwin } from "./internal/line-breaks.js";
import type { KeyName, ScalarStyle, YamlNode } from "./internal/node.js";
import { YamlMap, YamlPair, YamlScalar, YamlSeq, entryIndex, keyNameIn, sequenceIndex } from "./internal/node.js";
import { describeUnrepresentable, isPlainObject, isValidDate } from "./internal/object-form.js";
import type { ComposedText, EditGroup, Span } from "./internal/range-edits.js";
import { rangeEdits } from "./internal/range-edits.js";
import type { RawYamlDocument } from "./internal/raw-document.js";
import { requoteScalarText } from "./internal/requote.js";
import { settleEdits } from "./internal/settle-edits.js";
import {
	dateQuoteStyle,
	renderDoubleQuoted,
	renderSingleQuoted,
	stringifyDocument,
	stringifyValue,
	stripNodeComments,
} from "./internal/stringifier.js";
import { YamlDiagnostic, fromRaw, lazyLineIndex } from "./internal/yamlDiagnostic.js";
import { stringifyDefectToError } from "./internal/yamlError.js";
import { StringifyOptions } from "./internal/yamlOptions.js";
import * as YamlEdit from "./YamlEdit.js";

/**
 * A range accepted at the `format`/`formatToString`/etc. call sites: either a
 * {@link YamlEdit.Range} instance or a plain `{ offset, length }` literal (the two
 * are structurally interchangeable — only `offset`/`length` are read).
 *
 * @public
 */
export type RangeLike = Range | { readonly offset: number; readonly length: number };

/**
 * Options controlling formatting behavior: every {@link Yaml.StringifyOptions}
 * field (derived, not hand-duplicated — including `indentSequences`,
 * `quoteStyle` and `quoteCompat`) plus
 * `preserveComments` (default `true`), `range` (restrict edits to a
 * region; the positional `range` argument of {@link YamlFormat.format} takes
 * precedence over this field) and `requoteScalars` (default `false`).
 *
 * `requoteScalars` makes `quoteStyle` apply to scalars **already quoted in
 * the source** on the format path — by default formatting preserves an
 * existing scalar's own quote style, and `quoteStyle` governs only quotes the
 * stringifier introduces. When enabled, a re-quote happens only when it
 * provably preserves the parsed value: single→double applies proper
 * double-quote escaping, double→single is skipped whenever the value carries
 * characters single quotes cannot express (newlines, tabs, control and other
 * non-printable characters — single-quoted style can escape nothing but
 * `'`). Plain scalars stay plain, block scalars stay block, and scalars
 * carrying a tag or anchor — or spanning multiple source lines — are left
 * untouched. The option exists only where a source quote exists to re-quote:
 * it is read by {@link YamlFormat.format} / {@link YamlFormat.formatToString}
 * and is deliberately absent from `Yaml.stringify` (which serializes plain
 * values) and {@link YamlFormat.modify} (which takes a bare
 * {@link Yaml.StringifyOptions}).
 *
 * Construct with the validated `YamlFormat.FormatOptions.make({ ... })` —
 * the kit convention (never `new`). Call sites that take a
 * `YamlFormat.FormatOptions` also accept a structurally-matching plain literal.
 *
 * @example
 * ```ts
 * import { YamlFormat } from "@effected/yaml";
 *
 * const options = YamlFormat.FormatOptions.make({ indentSequences: true });
 * const formatted = YamlFormat.formatToString("key:\n- a\n- b\n", undefined, options);
 * // key:
 * //   - a
 * //   - b
 * ```
 *
 * @public
 */
export class FormatOptions extends Schema.Class<FormatOptions>("YamlFormattingOptions")({
	...StringifyOptions.fields,
	preserveComments: Schema.optionalKey(Schema.Boolean),
	range: Schema.optionalKey(Range),
	requoteScalars: Schema.optionalKey(Schema.Boolean),
}) {}

/**
 * Raised when `YamlFormat.modify` cannot navigate the requested path against
 * the composed AST (a structural mismatch), the source fails to parse, the
 * source is a multi-document stream (`MultiDocumentStream` — a path names no
 * particular document of a stream, so modify refuses rather than guessing),
 * or the document carries `%YAML`/`%TAG` directives
 * (`DirectiveCarryingDocument` — modify does not re-emit directive lines, and
 * dropping a `%TAG` would orphan the shorthand tags that depend on it).
 * Carries structured {@link YamlDiagnostic.YamlDiagnostic} entries — never a collapsed
 * `reason` string (the structure-preserving-errors house rule). The error
 * itself has no `code` field: read the code from the diagnostics —
 * `error.diagnostics[0].code` is the primary failure.
 *
 * @public
 */
export class YamlModificationError extends Schema.TaggedError<YamlModificationError>()("YamlModificationError", {
	path: Schema.Array(Schema.Union([Schema.String, Schema.Number])),
	diagnostics: Schema.Array(YamlDiagnostic),
}) {
	override get message(): string {
		const summary = this.diagnostics.map((d) => d.message).join("; ");
		return `Modification failed at path [${this.path.join(", ")}]: ${summary}`;
	}
}

// ── Internal: navigation failure ────────────────────────────────────────────

/**
 * Thrown by the pure AST-navigation helpers on a structural mismatch.
 * `modify` catches this and materializes {@link YamlFormat.YamlModificationError}.
 */
class ModifyFailure extends Error {
	readonly code:
		| "EmptyDocument"
		| "PathNotFound"
		| "InvalidIndex"
		| "NotNavigable"
		| "CircularReference"
		| "NestingDepthExceeded"
		| "UnrepresentableObject"
		| "UnrepresentableValue";
	readonly offset: number;
	readonly length: number;
	constructor(code: ModifyFailure["code"], message: string, offset: number, length: number) {
		super(message);
		this.name = "ModifyFailure";
		this.code = code;
		this.offset = offset;
		this.length = length;
	}
}

// ── Internal: options bridging ──────────────────────────────────────────────

const toStringifyInput = (options?: StringifyOptions) =>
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

/** Normalize a `format`-positional range and the options-bag fallback into one plain shape (or `undefined`). */
function resolveRange(
	positional: RangeLike | undefined,
	fromOptions: Range | undefined,
): { readonly offset: number; readonly length: number } | undefined {
	const range = positional ?? fromOptions;
	return range === undefined ? undefined : { offset: range.offset, length: range.length };
}

// ── format: opt-in re-quoting ────────────────────────────────────────

/**
 * Walk a composed AST and flip the `style` of every scalar the shared
 * escaping-mode helper deems re-quotable to the target quote's style. The
 * stringifier then emits those scalars through the very renderers the helper
 * used to prove the replacement value-preserving, so flip-and-stringify and
 * the helper's replacement text cannot disagree. Everything the helper skips
 * — plain scalars, block scalars, tagged/anchored nodes, multi-line source
 * spans, impossible double→single escapes — keeps its node untouched, and
 * the surrounding diff keeps the edit surgical per scalar span.
 */
function requoteNode(node: YamlNode, text: string, quote: '"' | "'"): YamlNode {
	if (node instanceof YamlScalar) {
		if (requoteScalarText(text, node, quote, "escaping") === undefined) return node;
		// `requoteScalarText` already declines tagged, anchored and block scalars,
		// so `tag`, `anchor`, `chomp` and `blockIndent` are inert here; the spread
		// carries them anyway so no field can be dropped.
		return YamlScalar.make({ ...node, style: quote === '"' ? "double-quoted" : "single-quoted" });
	}
	if (node instanceof YamlMap) {
		return rebuildMap(
			node,
			node.items.map((pair) =>
				YamlPair.make({
					key: requoteNode(pair.key, text, quote),
					value: pair.value === null ? null : requoteNode(pair.value, text, quote),
				}),
			),
		);
	}
	if (node instanceof YamlSeq) {
		return rebuildSeq(
			node,
			node.items.map((item) => requoteNode(item, text, quote)),
		);
	}
	return node;
}

/** Apply the opt-in re-quoting pass to a composed document's contents. */
function requoteDocument(doc: RawYamlDocument, text: string, options: FormatOptions | undefined): RawYamlDocument {
	if (options?.requoteScalars !== true || doc.contents === null) return doc;
	const quote = (options.quoteStyle ?? "single") === "double" ? '"' : "'";
	return { ...doc, contents: requoteNode(doc.contents, text, quote) };
}

// ── format ───────────────────────────────────────────────────────────────────

/** Rebuild a composed document for re-emission, stripping comments when asked. */
function toOutputDocument(doc: RawYamlDocument, preserveComments: boolean): RawYamlDocument {
	if (preserveComments) return doc;
	const { commentBefore: _before, comment: _behind, ...others } = doc;
	return { ...others, contents: doc.contents === null ? null : stripNodeComments(doc.contents) };
}

/**
 * Format a document via the parse → stringify round-trip and diff the
 * output against the source, returning `undefined` when the input has a
 * fatal parse error (never corrupt malformed input) or carries
 * `%YAML`/`%TAG` directives — `stringifyDocument` does not re-emit
 * directive lines, and dropping a `%TAG` while keeping the shorthand tags
 * that depend on it would turn a valid document into an unparseable one.
 * A multi-document stream routes to {@link formatStream}, which formats
 * every document and shares the same directive refusal.
 */
/**
 * Re-attach the source's leading byte-order mark to a whole-document
 * re-emission. The stringifier never emits a BOM (it is framing, not
 * content), so without this every `format` and whole-pipeline `modify` on a
 * BOM-prefixed file would produce a delete-at-offset-0 edit. Preserving it
 * keeps the file's encoding signature the author's business, in line with
 * the fidelity contract that leaves untouched bytes alone.
 */
function withSourceBom(text: string, formatted: string): string {
	return ByteOrderMark.restore(formatted, { bom: ByteOrderMark.detect(text) });
}

/**
 * Writes a text with the line ends of `source`, since the stringifier writes
 * `\n` only: CRLF when most breaks of the source are, and `\n` otherwise. A
 * bare `\r` is read as a break and never written. Looking at the source costs
 * its length, so take the function once for many texts.
 */
function lineEndsOf(source: string): (written: string) => string {
	return LineEnding.detect(source) === "\r\n" ? (written) => LineEnding.apply(written, "\r\n") : (written) => written;
}

/** The mappings to sort: all of them, unless given. */
type SortFilter = (map: YamlMap) => boolean;

function formatDocument(text: string, options: FormatOptions | undefined, sorts?: SortFilter): string | undefined {
	// ONE composition serves both paths: the stream path receives the same
	// documents and stream errors rather than composing the text a second
	// time (behavior-neutral — each document keeps its single-document
	// fields, `hasDocumentStart`/`hasDocumentEnd`/`hasDocumentStartTab`).
	const { documents, streamErrors } = composeAllDocuments(text, {});
	if (documents.length > 1) return formatStream(text, documents, streamErrors, options, sorts);
	if (streamErrors.some((e) => isFatalCode(e.code))) return undefined;
	const doc = documents[0] ?? EMPTY_DOCUMENT;
	if (doc.errors.some((e) => isFatalCode(e.code))) return undefined;
	if (doc.directives.length > 0) return undefined;

	return stringifyDocument(toOutputDocument(requoteDocument(doc, text, options), options?.preserveComments ?? true), {
		...toStringifyInput(options),
		sorts,
	});
}

/**
 * Format a multi-document stream: every document is re-emitted in order with
 * its own framing (`---`, `...`, leading/trailing comment blocks — all of
 * which `stringifyDocument` renders per document), so no document is ever
 * dropped. Receives the documents and stream errors from the ONE
 * composition {@link formatDocument} already performed. Returns `undefined`
 * — no edits — when the stream cannot be re-emitted faithfully:
 *
 * - any document (or the stream itself) carries a fatal diagnostic, the same
 *   posture as the single-document path;
 * - any document carries `%YAML`/`%TAG` directives — `stringifyDocument`
 *   does not re-emit directive lines, and dropping a `%TAG` would change
 *   what the re-emitted document means.
 *
 * The single-document path ({@link formatDocument}) shares the directive
 * refusal: re-emitting a directive-carrying document without its directive
 * line while keeping the dependent shorthand tags produced unparseable
 * output (probe-verified downstream against an independent oracle).
 */
function formatStream(
	text: string,
	documents: ReadonlyArray<RawYamlDocument>,
	streamErrors: ReadonlyArray<RawDiagnostic>,
	options: FormatOptions | undefined,
	sorts: SortFilter | undefined,
): string | undefined {
	if (streamErrors.some((e) => isFatalCode(e.code))) return undefined;
	if (documents.some((d) => d.errors.some((e) => isFatalCode(e.code)))) return undefined;
	if (documents.some((d) => d.directives.length > 0)) return undefined;

	const preserveComments = options?.preserveComments ?? true;
	const base = { ...toStringifyInput(options), sorts };
	const parts: Array<string> = [];
	for (let i = 0; i < documents.length; i++) {
		const doc = documents[i] as RawYamlDocument;
		// A document after the first is separated from its predecessor by its
		// own `---` or the predecessor's `...`; the composer guarantees one of
		// the two, so a stream violating it cannot be re-emitted — refuse.
		if (i > 0 && !doc.hasDocumentStart && !(documents[i - 1] as RawYamlDocument).hasDocumentEnd) return undefined;
		// Every document but the last must end in a newline for the next
		// document's framing to start on its own line; the caller's
		// `finalNewline` applies only to the last document.
		const docOptions = i < documents.length - 1 ? { ...base, finalNewline: true } : base;
		parts.push(stringifyDocument(toOutputDocument(requoteDocument(doc, text, options), preserveComments), docOptions));
	}
	return parts.join("");
}

// ── modify: pure AST navigation ─────────────────────────────────────────────

/**
 * Lower a plain JavaScript value into synthetic AST nodes (offset/length are
 * irrelevant — the result is immediately re-stringified).
 *
 * Recursive by design: an array becomes a block {@link YamlNode.YamlSeq}, a valid
 * `Date` its quoted ISO 8601 string and a plain object a block {@link YamlNode.YamlMap} over its own enumerable string keys,
 * matching what `Yaml.stringify` does with the same value on the value path.
 * Before this was recursive, a mapping or sequence value fell through to the
 * node stringifier's `String(value)` fallback and landed in the document as
 * the literal text `[object Object]` — a silent corruption that only surfaced
 * on the next read. Every other value becomes a plain {@link YamlNode.YamlScalar} and
 * renders exactly as the value path renders it: a `bigint` bare, `undefined`
 * as `null`.
 *
 * Four conditions fail typed rather than hanging, overflowing the stack or
 * corrupting the document: a cycle raises `CircularReference`, a graph that
 * would sit deeper than `MAX_NESTING_DEPTH` in the output document raises
 * `NestingDepthExceeded`, and a function or symbol — which has no YAML
 * rendering, and whose `String()` form the value path refuses to write too —
 * raises `UnrepresentableValue`, as any other object raises
 * `UnrepresentableObject`. `depth` is measured in the stringifier's own
 * units — one per node from the document root — so the caller passes the
 * target's depth, not zero. `seen` holds
 * the ancestors of the value being lowered, so a value repeated across
 * siblings (a shared, acyclic sub-object) is lowered twice rather than
 * rejected.
 */
function jsValueToNode(value: unknown, seen: Set<object>, depth: number, dateStyle: ScalarStyle): YamlNode {
	if (depth > MAX_NESTING_DEPTH) {
		throw new ModifyFailure(
			"NestingDepthExceeded",
			`Replacement value nests deeper than the maximum of ${MAX_NESTING_DEPTH}`,
			0,
			0,
		);
	}
	if (typeof value === "object" && value !== null) {
		if (isValidDate(value)) {
			return YamlScalar.make({ value: value.toISOString(), style: dateStyle, offset: 0, length: 0 });
		}
		if (!Array.isArray(value) && !isPlainObject(value)) {
			throw new ModifyFailure("UnrepresentableObject", describeUnrepresentable(value), 0, 0);
		}
		if (seen.has(value)) {
			throw new ModifyFailure("CircularReference", "Replacement value contains a circular reference", 0, 0);
		}
		seen.add(value);
		try {
			if (Array.isArray(value)) {
				return YamlSeq.make({
					items: value.map((item) => jsValueToNode(item, seen, depth + 1, dateStyle)),
					style: "block",
					offset: 0,
					length: 0,
				});
			}
			const record = value as Record<string, unknown>;
			return YamlMap.make({
				items: Object.keys(record).map((key) =>
					YamlPair.make({
						key: YamlScalar.make({ value: key, style: "plain", offset: 0, length: 0 }),
						value: jsValueToNode(record[key], seen, depth + 1, dateStyle),
					}),
				),
				style: "block",
				offset: 0,
				length: 0,
			});
		} finally {
			seen.delete(value);
		}
	}
	if (typeof value === "function" || typeof value === "symbol") {
		throw new ModifyFailure("UnrepresentableValue", `A ${typeof value} value has no YAML representation`, 0, 0);
	}
	// A synthesized `null` carries `raw: "null"` so the node stringifier writes
	// the word: a zero-length null scalar WITHOUT a raw is the parser's empty
	// scalar (`a:`), which it renders as nothing, and that is the one shape the
	// value path never produces.
	return value === null || value === undefined
		? YamlScalar.make({ value: null, style: "plain", raw: "null", offset: 0, length: 0 })
		: YamlScalar.make({ value, style: "plain", offset: 0, length: 0 });
}

/** Lowers a replacement value that will sit `targetDepth` nodes below the document root. */
type Lower = (value: unknown, targetDepth: number) => YamlNode;

/**
 * Entry point for {@link jsValueToNode}: one `seen` set per lowering, counting
 * depth from `targetDepth` — the depth the value will occupy in the output
 * document (the path length: a root replacement sits at 0, a value one key
 * down at 1).
 */
const lowerWith =
	(options: StringifyOptions | undefined): Lower =>
	(value, targetDepth) =>
		jsValueToNode(value, new Set<object>(), targetDepth, dateQuoteStyle(options));

/** The node a collection's first entry holds its own-line comment on, if it has an entry. */
function firstEntryNode(node: YamlNode): YamlNode | undefined {
	if (node instanceof YamlMap) return node.items[0]?.key;
	return node instanceof YamlSeq ? node.items[0] : undefined;
}

/**
 * The document's header comment as the root or its first entry holds it. With
 * no `---` between them, the composer holds the header on the first entry.
 * Own-line comments above the entry are all of the header: nothing in the text
 * says where the header ends and the entry's own begins.
 */
function headerComment(text: string, root: YamlNode): string | undefined {
	if (root.commentBefore !== undefined) return root.commentBefore;
	const comment = firstEntryNode(root)?.commentBefore;
	if (comment === undefined) return undefined;
	// Inside a flow collection the comment is the entry's, unless it is written ahead of the bracket.
	const inside = (root instanceof YamlMap || root instanceof YamlSeq) && root.style === "flow";
	return inside && !text.slice(0, root.offset).includes("#") ? undefined : comment;
}

/** Put the header comment on the root when the edit took away the node that held it. */
function keepHeaderComment(text: string, before: YamlNode, after: YamlNode): YamlNode {
	const next = firstEntryNode(after);
	// The edit may have rebuilt that node, which then has its place in the text. A node it wrote has none.
	const holds = next !== undefined && next.offset === firstEntryNode(before)?.offset;
	if (after.commentBefore !== undefined || holds) return after;
	const header = headerComment(text, before);
	if (header === undefined) return after;
	// The next entry brings its own blank line.
	return withCommentFields(after, {
		commentBefore: next?.spaceBefore === true ? header.replace(/\n+$/, "") : header,
	});
}

/** The edit of the node at `path` of a document composed from `text`; `value` is `undefined` for a removal. */
interface NodeEdit {
	readonly text: string;
	readonly path: Path;
	readonly value: unknown;
	readonly lower: Lower;
	readonly nameOf: KeyName;
}

function modifyDocument(text: string, doc: RawYamlDocument, path: Path, value: unknown, lower: Lower): YamlNode | null {
	if (path.length === 0) {
		const root = doc.contents;
		// A removed document leaves nothing to hold its header, so `null` is written under one.
		if (value === undefined && (root === null || headerComment(text, root) === undefined)) return null;
		const written = lower(value, 0);
		return root === null ? written : keepHeaderComment(text, root, written);
	}
	if (doc.contents === null) {
		throw new ModifyFailure("EmptyDocument", "Cannot navigate path in empty document", 0, 0);
	}
	const modified = modifyNode(doc.contents, 0, { text, path, value, lower, nameOf: keyNameIn(doc.contents) });
	return path.length === 1 ? keepHeaderComment(text, doc.contents, modified) : modified;
}

/** The comment behind an indicator, an anchor or a tag that no value follows. It is about the place, not the value. */
function emptyNodeComment(node: YamlNode | null): string | undefined {
	return node instanceof YamlScalar && node.length === 0 ? node.comment : undefined;
}

/**
 * `pair` with `node` as its value. What is written between the key and the old
 * value stays there, in its order: one comment on the line of the key, the
 * others above the new value. So does the comment of an empty value.
 */
function withValue(text: string, pair: YamlPair, node: YamlNode): YamlPair {
	const { key, value: old } = pair;
	const between = [commentAhead(text, key, old), old?.commentBefore, emptyNodeComment(old)];
	const lines = between.flatMap((comment) => (comment === undefined ? [] : comment.split("\n")));
	const comment = key.comment === undefined && old?.commentBefore === undefined ? lines.shift() : undefined;
	return YamlPair.make({
		key: comment === undefined ? key : withCommentFields(key, { comment }),
		value: lines.length === 0 ? node : withCommentFields(node, { commentBefore: lines.join("\n") }),
	});
}

/** The part of the comment of a value that is written ahead of it, behind an explicit key: `? a # c` and `: b`. */
function commentAhead(text: string, key: YamlNode, value: YamlNode | null): string | undefined {
	if (value === null || value.length === 0) return undefined;
	// Behind the bracket of a flow collection of several lines, a field of its own.
	const behind =
		(value instanceof YamlMap || value instanceof YamlSeq ? value.commentAfter : undefined) ?? value.comment;
	if (behind === undefined) return undefined;
	const between = text.slice(key.offset + key.length, value.offset);
	const ahead = Array.from(between.matchAll(/(?<=\s)#(.*)/g), ([, comment]) => comment);
	const lines = behind.split("\n");
	for (let count = Math.min(ahead.length, lines.length); count > 0; count--) {
		const own = lines.slice(0, count);
		if (own.join("\n") === ahead.slice(-count).join("\n")) return own.join("\n");
	}
	return undefined;
}

/**
 * `node` as the list item that replaces `old`: with the blank line and the
 * comments above that, and an empty one's own comment as the last of them.
 * What stands above the first item of a document, `opens`, is its header.
 */
function inPlaceOf(old: YamlNode, node: YamlNode, opens: boolean): YamlNode {
	const above = opens ? undefined : old;
	// Of an item that is an entry without braces, `[a: 1]`, the key can hold them as well.
	const key = old instanceof YamlMap && old.style === "flow" && old.length === 0 ? old.items[0]?.key : undefined;
	const comments = [above?.commentBefore, key?.commentBefore, emptyNodeComment(old)];
	const commentBefore = comments.reduce(joinOptional);
	const spaceBefore = above?.spaceBefore ?? key?.spaceBefore;
	return withCommentFields(node, {
		...(commentBefore !== undefined ? { commentBefore } : {}),
		...(spaceBefore !== undefined ? { spaceBefore } : {}),
	});
}

function modifyNode(node: YamlNode, depth: number, edit: NodeEdit): YamlNode {
	const { text, path, value, lower, nameOf } = edit;
	const segment = path[depth] as Segment;
	const isLast = depth === path.length - 1;

	if (node instanceof YamlMap) {
		const pairIndex = entryIndex(node, segment, nameOf);

		if (isLast) {
			if (value === undefined) {
				if (pairIndex < 0) return node; // Nothing to remove
				// Without the last entry of a name, the one above it would be read.
				return rebuildMap(
					node,
					node.items.filter(({ key }) => nameOf(key) !== String(segment)),
				);
			}

			const newValueNode = lower(value, depth + 1);
			if (pairIndex >= 0) {
				const newItems = [...node.items];
				newItems[pairIndex] = withValue(text, newItems[pairIndex] as YamlPair, newValueNode);
				return rebuildMap(node, newItems);
			}

			// Insert new key — appends after the last pair.
			const keyNode = YamlScalar.make({ value: String(segment), style: "plain", offset: 0, length: 0 });
			const newPair = YamlPair.make({ key: keyNode, value: newValueNode });
			return rebuildMap(node, [...node.items, newPair]);
		}

		// Navigate deeper.
		if (pairIndex < 0) {
			throw new ModifyFailure(
				"PathNotFound",
				`Key "${String(segment)}" not found in mapping`,
				node.offset,
				node.length,
			);
		}
		const pair = node.items[pairIndex] as YamlPair;
		if (pair.value === null) {
			throw new ModifyFailure("PathNotFound", `Value at key "${String(segment)}" is null`, node.offset, node.length);
		}
		const newValue = modifyNode(pair.value, depth + 1, edit);
		const newItems = [...node.items];
		newItems[pairIndex] = YamlPair.make({ key: pair.key, value: newValue });
		return rebuildMap(node, newItems);
	}

	if (node instanceof YamlSeq) {
		const idx = sequenceIndex(segment);
		if (idx === undefined) {
			throw new ModifyFailure("InvalidIndex", `Invalid sequence index: ${String(segment)}`, node.offset, node.length);
		}

		if (isLast) {
			const newItems = [...node.items];
			if (value === undefined) {
				if (idx < newItems.length) newItems.splice(idx, 1);
			} else if (idx < newItems.length) {
				const opens =
					depth === 0 && idx === 0 && node.commentBefore === undefined && headerComment(text, node) !== undefined;
				newItems[idx] = inPlaceOf(newItems[idx] as YamlNode, lower(value, depth + 1), opens);
			} else {
				newItems.push(lower(value, depth + 1)); // Appends after the last element.
			}
			return rebuildSeq(node, newItems);
		}

		if (idx >= node.items.length) {
			throw new ModifyFailure("InvalidIndex", `Index ${idx} out of bounds`, node.offset, node.length);
		}
		const child = node.items[idx] as YamlNode;
		const newChild = modifyNode(child, depth + 1, edit);
		const newItems = [...node.items];
		newItems[idx] = newChild;
		return rebuildSeq(node, newItems);
	}

	throw new ModifyFailure(
		"NotNavigable",
		`Cannot navigate through ${node._tag} at segment "${String(segment)}"`,
		node.offset,
		node.length,
	);
}

function rebuildMap(node: YamlMap, items: ReadonlyArray<YamlPair>): YamlMap {
	return YamlMap.make({ ...node, items });
}

function rebuildSeq(node: YamlSeq, items: ReadonlyArray<YamlNode>): YamlSeq {
	return YamlSeq.make({ ...node, items });
}

// ── modify: region-confined scalar replacement ───────────────────────

/**
 * Whether a value carries characters single-quoted style cannot express (it
 * escapes only `'`): C0 controls — newline, carriage return, tab among them —
 * plus DEL and the C1 range, the same conservative set the requote helper
 * uses. A value carrying any of these keeps the whole-document pipeline
 * rather than switching quote style. Char-code based, mirroring the
 * stringifier's own control-character checks.
 */
function isSingleQuoteUnsafe(s: string): boolean {
	for (let i = 0; i < s.length; i++) {
		const code = s.charCodeAt(i);
		if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
	}
	return false;
}

/**
 * Read-only navigation twin of `modifyNode`: returns the EXISTING node at
 * `path` together with whether its parent collection is flow-styled, or
 * `undefined` whenever the path does not resolve to a node (missing
 * key/index, non-navigable node, empty path, null value mid-path).
 * `undefined` sends `modify` down its normal pipeline, which owns the
 * insert/append/remove semantics and the typed navigation errors — this
 * helper never throws and never guesses.
 */
function findExistingTarget(
	contents: YamlNode | null,
	path: Path,
): { readonly node: YamlNode | null; readonly inFlow: boolean } | undefined {
	if (contents === null || path.length === 0) return undefined;
	const nameOf = keyNameIn(contents);
	let current: YamlNode = contents;
	for (let depth = 0; depth < path.length; depth++) {
		const segment = path[depth] as Segment;
		const isLast = depth === path.length - 1;
		if (current instanceof YamlMap) {
			const pair = current.items[entryIndex(current, segment, nameOf)];
			if (pair === undefined) return undefined;
			if (isLast) return { node: pair.value, inFlow: current.style === "flow" };
			if (pair.value === null) return undefined;
			current = pair.value;
		} else if (current instanceof YamlSeq) {
			const child: YamlNode | undefined = current.items[sequenceIndex(segment) ?? -1];
			if (child === undefined) return undefined;
			if (isLast) return { node: child, inFlow: current.style === "flow" };
			current = child;
		} else {
			return undefined;
		}
	}
	return undefined;
}

/** Whether a removal at `path`, along which {@link modifyDocument} has found every parent, removes nothing. */
const isAbsent = (contents: YamlNode | null, path: Path): boolean =>
	contents === null || (path.length > 0 && findExistingTarget(contents, path) === undefined);

/**
 * Render the replacement text for a region-confined splice, or `undefined`
 * to fall back. A string keeps the target's quote style when that style can
 * express it (single-quoted escapes only `'`, so newlines/tabs/controls bail
 * out; double-quoted expresses everything); a non-string into a quoted
 * target renders through `stringifyValue` — quoting it would change the
 * resolved type — as does any plain target, so the stringifier's own
 * plain-safety rules decide whether the text needs quotes — under the
 * target's own context, so a flow indicator inside a value spliced into a
 * flow collection is quoted rather than corrupting the collection. A
 * rendering that spans lines (folding, block styles) bails out: the fast
 * path never introduces a line break inside the spliced region.
 */
function renderRegionalScalarText(
	target: YamlScalar,
	value: string | number | boolean,
	inFlow: boolean,
	options?: StringifyOptions,
): string | undefined {
	let rendered: string;
	if (typeof value === "string" && target.style === "single-quoted") {
		if (isSingleQuoteUnsafe(value)) return undefined;
		rendered = renderSingleQuoted(value);
	} else if (typeof value === "string" && target.style === "double-quoted") {
		rendered = renderDoubleQuoted(value);
	} else {
		// finalNewline: false — the splice renders a scalar, never a document.
		rendered = stringifyValue(value, { ...toStringifyInput(options), finalNewline: false, inFlow });
	}
	if (/[\n\r]/.test(rendered)) return undefined;
	return rendered;
}

/**
 * Prove the rendered text means exactly what the caller asked: re-compose a
 * one-pair probe document and compare the resolved scalar with `Object.is`.
 * The probe mirrors the target's context — `k: [rendered]` for a flow
 * parent, so a rendering that would split or close the collection is caught
 * as a structural surprise rather than a quiet corruption. Any parse error,
 * structural surprise, or value drift (a plain rendering that re-resolves
 * as a bool/timestamp instead of the caller's string, say) bails out to the
 * whole-document pipeline.
 */
function regionalRenderPreservesValue(rendered: string, value: string | number | boolean, inFlow: boolean): boolean {
	const probeText = inFlow ? `k: [${rendered}]\n` : `k: ${rendered}\n`;
	const { document: probeDoc } = composeFirstDocumentCounted(probeText, {});
	if (probeDoc.errors.some((e) => isFatalCode(e.code))) return false;
	const contents = probeDoc.contents;
	if (!(contents instanceof YamlMap)) return false;
	const pair = contents.items.find((p) => p.key instanceof YamlScalar && p.key.value === "k");
	let node = pair?.value;
	if (inFlow) {
		if (!(node instanceof YamlSeq) || node.items.length !== 1) return false;
		node = node.items[0];
	}
	if (!(node instanceof YamlScalar)) return false;
	return Object.is(node.value, value);
}

/**
 * Attempt the region-confined scalar splice for `modify`: replace
 * only the target scalar's byte range, re-emitting its original quote
 * character and leaving line endings (and every other byte) elsewhere
 * untouched. Returns the single edit, an empty array for a no-op
 * replacement, or `undefined` when any precondition fails — the caller then
 * runs the existing compose → replace → re-stringify → diff pipeline
 * unchanged.
 */
function tryRegionalScalarEdit(
	text: string,
	doc: RawYamlDocument,
	path: Path,
	value: unknown,
	options?: StringifyOptions,
): ReadonlyArray<{ offset: number; length: number; content: string }> | undefined {
	// `undefined` (removal), null, and object graphs keep the full pipeline:
	// null renders as an empty scalar there (`a:` — the stringifier's own
	// convention), and splicing an empty replacement would leave a trailing
	// space instead.
	if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
		return undefined;
	}
	// Document-shaping options (sortKeys, finalNewline) and explicit style
	// requests all steer the whole-document pipeline. `indent` and
	// `indentSequences` do not: they lay out NEW output, and a replaced scalar
	// adds none, so the splice keeps the document's own layout.
	// Silently dropping them on the fast path would change the output without
	// error, so bail out to the existing compose → replace → re-stringify path.
	if (
		options?.defaultScalarStyle !== undefined ||
		options?.forceDefaultStyles ||
		options?.sortKeys === true ||
		options?.finalNewline !== undefined
	)
		return undefined;
	const found = findExistingTarget(doc.contents, path);
	if (found === undefined) return undefined;
	const { node: target, inFlow } = found;
	if (!(target instanceof YamlScalar)) return undefined;
	// A synthesised empty span (`key:` with no value) is an insertion site,
	// not a replaceable range.
	if (target.length <= 0) return undefined;
	if (target.tag !== undefined || target.anchor !== undefined) return undefined;
	if (target.style !== "plain" && target.style !== "single-quoted" && target.style !== "double-quoted") {
		return undefined;
	}
	if (target.sourceMultiline === true) return undefined;
	const span = text.slice(target.offset, target.offset + target.length);
	if (/[\n\r]/.test(span)) return undefined;
	const rendered = renderRegionalScalarText(target, value, inFlow, options);
	if (rendered === undefined) return undefined;
	if (rendered === span) return []; // no-op replace: the span already says exactly this
	if (!regionalRenderPreservesValue(rendered, value, inFlow)) return undefined;
	return [{ offset: target.offset, length: target.length, content: rendered }];
}

// ── Operations ──────────────────────────────────────────────────────────────────

/**
 * Compute formatting edits for a YAML document. Non-mutating — apply the
 * result with `YamlEdit.applyAll` (or use {@link YamlFormat.formatToString}).
 * Pure and total: malformed input (a fatal parse error) yields `[]` rather
 * than corrupting the document.
 *
 * **Multi-document streams format whole.** Input containing more than one
 * document (a `---`-separated stream — a Kubernetes manifest, a pnpm 11
 * `pnpm-lock.yaml` with a config-dependency preamble) formats every
 * document in order, re-emitting each document's own framing (`---`,
 * `...`, comment blocks); no document is ever dropped. Document detection
 * is CST-level, so a `---` inside a block scalar or quoted string is
 * content, not a document boundary. Two multi-document shapes yield `[]`
 * (untouched) because they cannot be re-emitted faithfully: a stream with
 * a fatal diagnostic in any document (the same posture as single-document
 * input) and a stream carrying `%YAML`/`%TAG` directives.
 *
 * **Directive-carrying documents yield `[]` on the single-document path
 * too.** Directive lines are not re-emitted, and dropping a `%TAG` while
 * keeping the shorthand tags that depend on it would turn a valid document
 * into an unparseable one — so a document carrying `%YAML`/`%TAG`
 * directives is left untouched. Detection is directive-token-level: a
 * literal `%TAG` inside a scalar is content and formats normally.
 *
 * @param text - The YAML source to format.
 * @param range - Optional sub-range; only edits fully within it are returned, and none that needs an edit outside
 *   of it: see the remarks.
 * @param options - Optional {@link YamlFormat.FormatOptions}.
 * @returns The edits that bring `text` to canonical shape; apply them with
 *   `YamlEdit.applyAll`. Empty when the input cannot be formatted faithfully.
 *
 * @remarks
 * The positional `range` argument takes precedence over
 * `options?.range` when both are given; either accepts a plain
 * `{ offset, length }` object as well as a {@link YamlEdit.Range} instance, so
 * callers do not need `YamlEdit.Range.make(...)` for the common case.
 *
 * Every entry of a mapping or a list that stands whole within the range is
 * formatted. A block collection the range cuts keeps its column, as the
 * entries outside do not move, and its entries within the range are formatted
 * at that column; with `sortKeys`, a mapping the range cuts keeps the order of
 * its entries. An entry that would take in a comment below the range if it
 * moved keeps its column too, and what it holds is formatted there. Any other
 * edit that would change the value or lose a comment without one outside the
 * range is left out, as for a comment that moves out of it or a part of the
 * lines of a block scalar.
 * Entries that cannot move are looked for in at most eight rounds, each
 * opening the ones the round before refused; after the eighth, what is still
 * refused is left as it is. That bounds the work and is no limit on nesting: a
 * collection the range cuts is formatted at any depth.
 *
 * **Line ends.** Without a range the text is written with `\n`: every CRLF of
 * the source becomes one, also in a document that needs no other edit. With a
 * range no line end outside of what is formatted changes, and a line the
 * formatter writes anew ends with CRLF where most lines of the source do.
 *
 * Formatting preserves an existing scalar's own quote style by default —
 * `quoteStyle` governs only quotes the stringifier introduces. The opt-in
 * `options.requoteScalars` makes `quoteStyle` apply to already-quoted
 * source scalars too, re-quoting only where the parsed value is provably
 * preserved; see {@link YamlFormat.FormatOptions} for the exact skip rules.
 *
 * A plain `<<` mapping key is preserved unquoted, keeping its merge-key
 * meaning (`tag:yaml.org,2002:merge`) — quoting it to `'<<'` would produce
 * an ordinary string key that merges nothing, changing what the document
 * means with no error raised. A key the author quoted explicitly keeps its
 * quotes, since that is a literal string key they wrote deliberately. Note
 * that {@link Yaml.stringify} is deliberately the other way round for a
 * `"<<"` key on a plain JavaScript object.
 *
 * @public
 */
export function format(text: string, range?: RangeLike, options?: FormatOptions): ReadonlyArray<YamlEdit.YamlEdit> {
	const within = resolveRange(range, options?.range);
	if (within === undefined) {
		const formatted = formatDocument(text, options);
		const edits = formatted === undefined ? [] : computeEdits(text, withSourceBom(text, formatted));
		return edits.map((edit) => YamlEdit.YamlEdit.make(edit));
	}
	// Every other line keeps its end, so the range is formatted in a text of one kind of line break.
	const twin = lfTwin(text);
	const withLineEnds = lineEndsOf(text);
	return formatSpan(twin.text, twin.spanIn(within.offset, within.offset + within.length), options).map((edit) => {
		const offset = twin.offsetIn(edit.offset);
		return YamlEdit.YamlEdit.make({
			offset,
			length: twin.offsetIn(edit.offset + edit.length) - offset,
			content: withLineEnds(edit.content),
		});
	});
}

/** The edits that format the part of `text` at `span`. */
function formatSpan(text: string, span: Span, options: FormatOptions | undefined): ReadonlyArray<RawEdit> {
	const formatted = formatDocument(text, options);
	if (formatted === undefined) return [];

	const { start, end } = span;
	const edits = computeEdits(text, withSourceBom(text, formatted));
	const inRange = edits.filter((edit) => edit.offset >= start && edit.offset + edit.length <= end);
	if (inRange.length === edits.length) return edits;

	// A mapping the range cuts keeps the order of its entries.
	const holds = (map: YamlMap): boolean =>
		map.offset >= start && text.slice(map.offset, map.offset + map.length).trimEnd().length <= end - map.offset;
	const aligned = options?.sortKeys === true ? (formatDocument(text, options, holds) ?? formatted) : formatted;
	const source = composedText(text);
	const target = composedText(withSourceBom(text, aligned));
	// What the range cuts can need an edit outside it: a comment taken from its place and not written at the new one.
	const applied = (tried: ReadonlyArray<EditGroup>): ReadonlyArray<RawEdit> =>
		joinTouching(tried.flatMap(({ edits }) => edits));
	const keeps = (tried: ReadonlyArray<EditGroup>): boolean =>
		formatDocument(YamlEdit.applyAll(text, applied(tried)), options) === formatted;

	// An entry can need one as well: moved to its column, it takes in a comment below the range. The entries it holds
	// are formatted without it then.
	const opened = new Set<number>();
	for (let round = 1; ; round++) {
		const groups = rangeEdits(source, target, span, opened);
		const { kept, verdicts } = settleEdits(groups, keeps);
		const refused = groups.flatMap(({ entry }, i) =>
			entry !== undefined && verdicts[i] === "value-change" ? [entry] : [],
		);
		if (refused.length === 0 || round === MAX_OPENED) return applied(kept);
		for (const entry of refused) opened.add(entry);
	}
}

/** How many rounds of refused entries `format` opens to write a part of them. It bounds the work, not the nesting. */
const MAX_OPENED = 8;

const composedText = (text: string): ComposedText => ({
	text,
	roots: composeAllDocuments(text, {}).documents.map(({ contents }) => contents),
});

/**
 * Format `text` and apply the resulting edits in one step
 * (`YamlEdit.applyAll ∘ format`). Pure and total.
 *
 * Inherits the {@link YamlFormat.format} contract: a multi-document stream
 * is formatted whole — every document re-emitted in order — and input
 * that cannot be formatted faithfully (a fatal parse error, or any
 * document — single or in a stream — carrying `%YAML`/`%TAG` directives)
 * is returned byte-identical — never a truncated first document, never a
 * document re-emitted without the directive its tags depend on.
 *
 * @param text - The YAML source to format.
 * @param range - Optional sub-range; only edits fully within it are applied, and none that needs an edit outside
 *   of it.
 * @param options - Optional {@link YamlFormat.FormatOptions}.
 * @returns The formatted text, or `text` unchanged when it cannot be
 *   formatted faithfully.
 *
 * @public
 */
export function formatToString(text: string, range?: RangeLike, options?: FormatOptions): string {
	return YamlEdit.applyAll(text, format(text, range, options));
}

/**
 * Compute the edits that insert, replace, or remove a value at `path`,
 * synchronously — the primitive {@link YamlFormat.modify} is defined in
 * terms of, so a synchronous host can call it without an Effect runtime.
 * A missing insertion target appends after the last pair/element. Fails
 * with {@link YamlFormat.YamlModificationError} on a fatal parse error or a
 * structural navigation mismatch.
 *
 * **Passing `value === undefined` removes the target key/element** with the
 * comment above it. The comment above the first key or element of the
 * document is never deleted, also where no blank line stands between them:
 * nothing in the text tells the header of a file from a comment about its
 * first key. (`sortKeys` deletes nothing, so there such a comment moves with
 * its key.) Removing a key or an element that is not there makes no edits,
 * whatever the options, so the text stays as it is to the byte; a path that
 * leads through a missing key fails as for any other value.
 *
 * **A segment finds a key by the name `Yaml.parse` gives it.** `"90"` and the
 * number `90` both find `90: 1` and `"90": 1`, `"31"` finds `0x1F: 1`, and
 * `""` finds an empty key and a `null` one. An alias has the name of the
 * scalar it stands for, and a mapping or a list as a key has none. Where two
 * keys of a mapping have one name, the last one is read, so it gets the value;
 * a removal takes both. In a list, a segment is an index: a non-negative
 * integer or its decimal digits, `1` or `"1"`, and anything else (`""`,
 * `"01"`, `0.5`) fails with `InvalidIndex`. `find` of a node finds the same
 * entry by the same path.
 *
 * **`value` may be a whole object graph.** An array is written as a block
 * sequence, a plain object as a block mapping over its own enumerable
 * string keys and a valid `Date` as its quoted ISO 8601 string, recursively — the same lowering
 * {@link Yaml.stringify} applies to the same value, so `modify` and
 * `stringify` agree on what a given JavaScript value means: a `bigint`
 * renders bare (`a: 10`, never `a: "10"`), `null` renders as `null`, and a
 * function or symbol fails `UnrepresentableValue` on both paths rather
 * than landing in the document as its `String()` form. So does any other
 * object (a `Map`, a `Set`, an instance of a class), with
 * `UnrepresentableObject`. Inside a flow collection (`[1, 2]`, `{a: 1}`) an
 * array and a plain object are written in flow style. For a synthesized
 * subtree (an object/array value) only the surrounding document is
 * preserved byte-for-byte; the subtree carries no comments and takes the
 * stringifier's styles.
 *
 * **Scalar replacement is region-confined and quote-preserving.**
 * When the path resolves to an existing single-line `plain`,
 * `single-quoted`, or `double-quoted` scalar with no tag or anchor, and
 * the replacement is a string, number, or boolean, `modify` splices
 * ONLY the target scalar's source span and emits a single edit: a string
 * into a quoted scalar keeps the original quote character, a non-string
 * renders plain (quoting it would change the resolved type), and every
 * byte outside the span — line endings included, so a CRLF document keeps
 * its CRLFs and a same-line trailing comment survives — is untouched. The
 * splice is taken only when the rendered text re-parses to exactly the
 * caller's value and renders as a single line; a no-op replacement yields
 * no edits. Anything else — removals (`value === undefined`), nulls,
 * insertions, object/array values, block or multi-line scalars, tagged or anchored
 * targets, or any document-shaping / explicit-style option
 * (`defaultScalarStyle`, `forceDefaultStyles`, `sortKeys`,
 * `finalNewline`) — falls back to re-serialising the
 * whole document, which normalises its spacing, applies those options, and
 * renders the replacement in the stringifier's styles. It keeps the line
 * ends, CRLF where most lines of the source end with it, and the comment
 * at the top of the document, also when the value replaced is the first
 * element or the whole document. A comment between a key and the value
 * replaced stays between the key and the new value, and one behind that value
 * goes with it. An element of a list keeps the blank line
 * and the comment above it when its value is replaced, and an empty one
 * (`- # c`) the comment behind its indicator, which goes above it. Above a flow collection with no `---`
 * between them, that comment belongs to the first entry: it is written
 * inside the brackets, ahead of that entry, unless the edit removes the
 * entry or, in a list, replaces it.
 * `indent` and `indentSequences` do not force the fallback: they lay out
 * newly written structure (insertions, object and array values), while a
 * scalar replacement keeps the document's existing indentation. To
 * re-indent a document, call `YamlFormat.format`.
 *
 * Four replacement values have no rendering and fail typed rather than
 * hanging, overflowing the stack or corrupting the document: one
 * containing a circular reference (`CircularReference`), one that would
 * sit deeper than 256 levels in the output document
 * (`NestingDepthExceeded`), one containing an object that is not a plain
 * object, an array or a valid `Date` (`UnrepresentableObject`) and one
 * containing a function or symbol (`UnrepresentableValue`). The depth is counted from the document root,
 * so the same value can fit at `[]` and fail a few keys down.
 *
 * **Single-document contract.** A `path` carries no document index, so on
 * a multi-document stream there is no rule for which document it names —
 * `modify` fails with {@link YamlFormat.YamlModificationError} carrying a
 * `MultiDocumentStream` diagnostic rather than guessing document 1 (and
 * unlike {@link YamlFormat.format}, which formats a stream whole because
 * formatting needs no target). Detection is CST-level: a `---` inside a
 * block scalar or quoted string is content, not a document boundary.
 *
 * **Directive-carrying documents are refused.** A document carrying
 * `%YAML`/`%TAG` directives fails with {@link YamlFormat.YamlModificationError}
 * carrying a `DirectiveCarryingDocument` diagnostic: modify re-emits the
 * whole document and does not re-emit directive lines, so applying it
 * would drop the `%TAG` while keeping the shorthand tags that depend on
 * it — unparseable output. A typed refusal beats silent corruption;
 * directive re-emission is unimplemented, not undesired. A literal
 * `%TAG` inside a scalar is content and does not trigger the refusal.
 *
 * @param text - The YAML source to modify.
 * @param path - The location to insert, replace or remove.
 * @param value - The JavaScript value to write; `undefined` removes the
 *   target instead.
 * @param options - Optional {@link Yaml.StringifyOptions} for the
 *   re-stringify step.
 * @returns A `Result` succeeding with the edits to apply (via
 *   `YamlEdit.applyAll`), or failing with {@link YamlFormat.YamlModificationError}.
 *
 * @remarks
 * `options` is a bare {@link Yaml.StringifyOptions} — it controls only the
 * internal re-stringify step, not a range (there is no range to restrict
 * for a path-targeted modification).
 *
 * @public
 */
export function modifyResult(
	text: string,
	path: Path,
	value: unknown,
	options?: StringifyOptions,
): Result.Result<ReadonlyArray<YamlEdit.YamlEdit>, YamlModificationError> {
	const fail = (diagnostics: ReadonlyArray<YamlDiagnostic>) =>
		Result.fail(new YamlModificationError({ path, diagnostics }));
	const { document: doc, documentCount } = composeFirstDocumentCounted(text, {});
	if (documentCount > 1) {
		return fail([
			fromRaw(
				{
					code: "MultiDocumentStream",
					message: `Cannot modify a multi-document stream (${documentCount} documents): modify re-emits exactly one document`,
					offset: 0,
					length: 0,
				},
				text,
			),
		]);
	}
	const fatal = doc.errors.filter((e) => isFatalCode(e.code));
	if (fatal.length > 0) {
		const index = lazyLineIndex(text);
		return fail(fatal.map((e) => fromRaw(e, index())));
	}
	if (doc.directives.length > 0) {
		return fail([
			fromRaw(
				{
					code: "DirectiveCarryingDocument",
					message:
						"Cannot modify a document carrying %YAML/%TAG directives: modify does not re-emit directive lines, and dropping a %TAG orphans the shorthand tags that depend on it",
					offset: 0,
					length: 0,
				},
				text,
			),
		]);
	}

	// Region-confined scalar replacement: when the target is an
	// existing single-line untagged scalar and the value is scalar-shaped,
	// splice just its span — quote style preserved, CRLFs and every other
	// byte outside the span untouched. Any precondition miss falls through
	// to the whole-document pipeline below, unchanged.
	const regional = tryRegionalScalarEdit(text, doc, path, value, options);
	if (regional !== undefined) {
		return Result.succeed(regional.map((e) => YamlEdit.YamlEdit.make(e)));
	}

	let newContents: YamlNode | null;
	try {
		newContents = modifyDocument(text, doc, path, value, lowerWith(options));
	} catch (err) {
		if (!(err instanceof ModifyFailure)) throw err;
		return fail([fromRaw({ code: err.code, message: err.message, offset: err.offset, length: err.length }, text)]);
	}

	const outputDoc: RawYamlDocument = { ...doc, contents: newContents };
	let formatted: string;
	try {
		formatted = stringifyDocument(outputDoc, toStringifyInput(options));
	} catch (defect) {
		// Backstop: lowering already guards cycles and depth from the target's
		// own depth, so this should not fire — but a stringifier throw here
		// must still surface typed, never as a defect out of a Result. Kept as
		// defence in depth and unpinned by construction: with the depth-aware
		// lowering in place no test input can reach it.
		const error = stringifyDefectToError(defect, value);
		if (error === undefined) throw defect;
		return fail(error.diagnostics);
	}
	// The removal found nothing: a document written again would only be respaced.
	if (value === undefined && isAbsent(doc.contents, path)) return Result.succeed([]);
	return Result.succeed(
		computeEdits(text, lineEndsOf(text)(withSourceBom(text, formatted))).map((e) => YamlEdit.YamlEdit.make(e)),
	);
}

/**
 * Compute the edits that insert, replace, or remove a value at `path`.
 * Defined in terms of {@link YamlFormat.modifyResult}, which carries the
 * full contract — value lowering, region-confined scalar replacement, the
 * single-document contract and the directive refusal — behind a
 * `YamlFormat.modify` span; synchronous callers can use that variant
 * directly.
 *
 * @param text - The YAML source to modify.
 * @param path - The location to insert, replace or remove.
 * @param value - The JavaScript value to write; `undefined` removes the
 *   target instead.
 * @param options - Optional {@link Yaml.StringifyOptions} for the
 *   re-stringify step.
 * @returns An `Effect` that succeeds with the edits to apply (via
 *   `YamlEdit.applyAll`), or fails with {@link YamlFormat.YamlModificationError}.
 *
 * @public
 */
export const modify = Effect.fn("effected.yaml.YamlFormat.modify")(
	(text: string, path: Path, value: unknown, options?: StringifyOptions) =>
		Effect.fromResult(modifyResult(text, path, value, options)),
	SpanSeal.seal,
);

/**
 * Synchronous {@link YamlFormat.modifyToString}: modify `text` and apply the
 * resulting edits in one step (`YamlEdit.applyAll ∘ modifyResult`),
 * returning a `Result`. Inherits the {@link YamlFormat.modifyResult} error
 * channel.
 *
 * @example
 * ```ts
 * import { YamlFormat } from "@effected/yaml";
 * import { Result } from "effect";
 *
 * const result = YamlFormat.modifyToStringResult("port: 3000 # dev\n", ["port"], 8080);
 * if (Result.isSuccess(result)) {
 *   console.log(result.success); // => "port: 8080 # dev\n"
 * }
 * ```
 *
 * @param text - The YAML source to modify.
 * @param path - The location to insert, replace or remove.
 * @param value - The JavaScript value to write; `undefined` removes the
 *   target instead.
 * @param options - Optional {@link Yaml.StringifyOptions} for the
 *   re-stringify step.
 * @returns A `Result` succeeding with the modified text, or failing with
 *   {@link YamlFormat.YamlModificationError}.
 *
 * @public
 */
export function modifyToStringResult(
	text: string,
	path: Path,
	value: unknown,
	options?: StringifyOptions,
): Result.Result<string, YamlModificationError> {
	return Result.map(modifyResult(text, path, value, options), (edits) => YamlEdit.applyAll(text, edits));
}

/**
 * Modify `text` and apply the resulting edits in one step
 * (`YamlEdit.applyAll ∘ modify`). Inherits the {@link YamlFormat.modify}
 * error channel, including the single-document contract's
 * `MultiDocumentStream` refusal and the `DirectiveCarryingDocument`
 * refusal of `%YAML`/`%TAG`-carrying documents.
 *
 * @param text - The YAML source to modify.
 * @param path - The location to insert, replace or remove.
 * @param value - The JavaScript value to write; `undefined` removes the
 *   target instead.
 * @param options - Optional {@link Yaml.StringifyOptions} for the
 *   re-stringify step.
 * @returns An `Effect` that succeeds with the modified text, or fails with
 *   {@link YamlFormat.YamlModificationError}.
 *
 * @remarks
 * Defined in terms of {@link YamlFormat.modifyToStringResult}; it opens its
 * own span, with no nested `YamlFormat.modify` child span.
 *
 * @public
 */
export const modifyToString = Effect.fn("effected.yaml.YamlFormat.modifyToString")(
	(text: string, path: Path, value: unknown, options?: StringifyOptions) =>
		Effect.fromResult(modifyToStringResult(text, path, value, options)),
	SpanSeal.seal,
);
