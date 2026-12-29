// The document class with its directives, and the two bridges between it and the
// raw record the composer returns. Declared here because the lint context holds
// a document and `YamlLint` builds one from a recovered compose.

import type * as SourceIndex from "@effected/source/SourceIndex";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { YamlNode as YamlNodeType } from "./node.js";
import { YamlNode } from "./node.js";
import type { RawYamlDocument } from "./raw-document.js";
import { stringifyDocument } from "./stringifier.js";
import { YamlDiagnostic, fromRaw } from "./yamlDiagnostic.js";
import type { YamlStringifyError } from "./yamlError.js";
import { stringifyDefectToError } from "./yamlError.js";
import type { StringifyOptions } from "./yamlOptions.js";

/**
 * A YAML directive appearing before a document (e.g. `%YAML 1.2` or
 * `%TAG ! tag:example.com,2000:`). `"YAML"` and `"TAG"` are the YAML 1.2
 * spec-defined directives; any other name is a reserved directive preserved
 * for round-trip fidelity.
 *
 * @public
 */
export class Directive extends Schema.Class<Directive>("YamlDirective")({
	name: Schema.String,
	parameters: Schema.Array(Schema.String),
}) {}

/**
 * A parsed YAML document: the root {@link YamlNode.(YamlNode:type)} (or `null` when
 * empty), recovered `errors` and `warnings` as {@link YamlDiagnostic.YamlDiagnostic} data,
 * the {@link YamlDocument.Directive} list, the optional document-level comments and the
 * `---`/`...` framing flags (absent flags read as `false`).
 *
 * `commentBefore` is a header block sitting AHEAD of a `---` marker; `comment`
 * is the trailing block after the content or the `...` marker. A header with
 * no marker, or one after the marker, belongs to the content rather than the
 * document — it leads the root node, or the first entry when there is no
 * marker to separate it from the item stream.
 *
 * Construct via `YamlDocument.parse` / `parseAll`; `YamlDocument.YamlDocument.make` is for
 * synthetic documents.
 *
 * @example
 * ```ts
 * import { YamlDocument } from "@effected/yaml";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const doc = yield* YamlDocument.parse("# header\nname: Alice\n");
 *   return doc.errors.length; // 0 — no recovered errors
 * });
 * ```
 *
 * @public
 */
export class YamlDocument extends Schema.Class<YamlDocument>("YamlDocument")({
	contents: Schema.NullOr(Schema.suspend((): Schema.Schema<YamlNodeType> => YamlNode)),
	errors: Schema.Array(YamlDiagnostic),
	warnings: Schema.Array(YamlDiagnostic),
	directives: Schema.Array(Directive),
	commentBefore: Schema.optionalKey(Schema.String),
	comment: Schema.optionalKey(Schema.String),
	hasDocumentStart: Schema.optionalKey(Schema.Boolean),
	hasDocumentEnd: Schema.optionalKey(Schema.Boolean),
	hasDocumentStartTab: Schema.optionalKey(Schema.Boolean),
}) {
	/**
	 * Stringify this document (contents, directives and framing) as YAML.
	 * A parsed document always stringifies; the failures belong to hand-built
	 * ASTs and surface as {@link Yaml.YamlStringifyError} through the typed error
	 * channel, never as an unhandled stack-overflow defect or as corrupted
	 * output: a cycle in the AST fails `CircularReference` on the first
	 * re-entry of an ancestor collection (the node path keeps the same
	 * ancestor set the value path does), a tree nested deeper than the
	 * stringifier's recursion budget fails `NestingDepthExceeded`, and a
	 * scalar node holding anything but `null`, a boolean, a number, a bigint
	 * or a string — a function, a symbol, an object — fails
	 * `UnrepresentableValue` rather than being written as its `String()` form.
	 * Defined in terms of {@link YamlDocument.YamlDocument.stringifyResult} behind a
	 * `effected.yaml.YamlDocument.stringify` span — synchronous callers can use that variant
	 * directly.
	 *
	 * @remarks
	 * `Yaml.StringifyOptions.lineWidth` is not honored here: column-based
	 * scalar folding exists only on the value path, through the entry points
	 * that accept stringify options ({@link Yaml.stringify} and
	 * {@link Yaml.stringifyResult}). The
	 * document/node path threads `lineWidth` into its render context but
	 * never reads it, so long scalars are emitted unfolded regardless of the
	 * option. Callers that need folding should render the plain value
	 * instead — `Yaml.stringify(doc.toValue(), options)` — at the cost of
	 * the document-level framing and styles this path preserves.
	 *
	 * @param options - Optional {@link Yaml.StringifyOptions}; defaults apply for
	 *   omitted fields.
	 * @returns An `Effect` that succeeds with the YAML text, or fails with
	 *   {@link Yaml.YamlStringifyError}.
	 */
	stringify(options?: StringifyOptions): Effect.Effect<string, YamlStringifyError> {
		// Suspended so the stringify runs inside the span when the Effect runs,
		// not when `stringify()` is called — an unmapped stringifier defect then
		// dies inside the span rather than throwing out of the method call.
		return Effect.suspend(() => Effect.fromResult(this.stringifyResult(options))).pipe(
			SpanSeal.seal,
			Effect.withSpan("effected.yaml.YamlDocument.stringify"),
		);
	}

	/**
	 * Synchronous stringify, returning a `Result` instead of an `Effect` — the
	 * primitive {@link YamlDocument.YamlDocument.stringify} is defined in terms of, so a
	 * synchronous host can round-trip a document parsed with
	 * {@link YamlDocument.parseResult} without an Effect runtime. Fails with
	 * {@link Yaml.YamlStringifyError} exactly where `stringify` does: a hand-built
	 * AST containing a cycle (`CircularReference`), one nested deeper than the
	 * stringifier's recursion budget (`NestingDepthExceeded`) or one whose
	 * scalar node holds a value with no YAML form (`UnrepresentableValue`).
	 *
	 * @remarks
	 * `Yaml.StringifyOptions.lineWidth` is not honored here, for the reason
	 * given on {@link YamlDocument.YamlDocument.stringify}.
	 *
	 * @example
	 * ```ts
	 * import { YamlDocument } from "@effected/yaml";
	 * import { Result } from "effect";
	 *
	 * const parsed = YamlDocument.parseResult("# keep\nname: Alice\n");
	 * if (Result.isSuccess(parsed)) {
	 *   const text = parsed.success.stringifyResult();
	 *   if (Result.isSuccess(text)) console.log(text.success); // => "# keep\nname: Alice\n"
	 * }
	 * ```
	 *
	 * @param options - Optional {@link Yaml.StringifyOptions}; defaults apply for
	 *   omitted fields.
	 * @returns A `Result` succeeding with the YAML text, or failing with
	 *   {@link Yaml.YamlStringifyError}.
	 */
	stringifyResult(options?: StringifyOptions): Result.Result<string, YamlStringifyError> {
		return Result.try({
			try: () => stringifyDocument(toRawDocument(this), toStringifyInput(options)),
			catch: (defect) => {
				const error = stringifyDefectToError(defect, this);
				if (error !== undefined) return error;
				throw defect;
			},
		});
	}

	/**
	 * Reconstruct the plain JavaScript value of this document's contents,
	 * resolving anchors and aliases. `null` for an empty document. Pure and
	 * total.
	 *
	 * With no error channel, it cannot refuse a mapping or a sequence used as a
	 * key, and writes one as `""`. `Yaml.parse` fails on such a key: use it
	 * where the value must be complete, and read the key from `contents`.
	 */
	toValue(): unknown {
		if (this.contents === null) return null;
		const anchors = new Map<string, YamlNodeType>();
		return this.contents.toValue(anchors);
	}
}

// ── Raw-document bridging ───────────────────────────────────────────────────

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

/**
 * Materialize a raw engine document into the public class — including
 * documents whose diagnostics are fatal, which `YamlDocument.parse` refuses.
 * The lint layer builds its context through this so linting runs on
 * malformed input. `index` is the parse's one lazily built line index
 * (`lazyLineIndex`), shared by every document of a stream and built only when
 * a diagnostic needs it.
 *
 * @internal
 */
export function fromRawDocument(raw: RawYamlDocument, index: () => SourceIndex.SourceIndex): YamlDocument {
	return new YamlDocument({
		contents: raw.contents,
		errors: raw.errors.map((e) => fromRaw(e, index())),
		warnings: raw.warnings.map((w) => fromRaw(w, index())),
		directives: raw.directives.map((d) => new Directive({ name: d.name, parameters: d.parameters })),
		...(raw.commentBefore !== undefined ? { commentBefore: raw.commentBefore } : {}),
		...(raw.comment !== undefined ? { comment: raw.comment } : {}),
		hasDocumentStart: raw.hasDocumentStart,
		hasDocumentEnd: raw.hasDocumentEnd,
		hasDocumentStartTab: raw.hasDocumentStartTab,
	});
}

/** Project the public class back onto the raw shape the engine consumes. */
function toRawDocument(doc: YamlDocument): RawYamlDocument {
	return {
		contents: doc.contents,
		errors: [],
		warnings: [],
		directives: doc.directives,
		...(doc.commentBefore !== undefined ? { commentBefore: doc.commentBefore } : {}),
		...(doc.comment !== undefined ? { comment: doc.comment } : {}),
		hasDocumentStart: doc.hasDocumentStart ?? false,
		hasDocumentEnd: doc.hasDocumentEnd ?? false,
		hasDocumentStartTab: doc.hasDocumentStartTab ?? false,
	};
}
