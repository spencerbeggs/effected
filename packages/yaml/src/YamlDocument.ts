/**
 * The parsed document: the root node of the AST with the directives, the document-level comments, the `---`/`...`
 * framing, and what the parse recovered from.
 *
 * A diagnostic that aborts a parse fails {@link YamlDocument.parse} with {@link Yaml.YamlParseError}. Every other one
 * is data on `errors` and `warnings`, so a document with a recoverable problem can still be read and written back.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { composeAllDocuments, composeOnlyDocument } from "./internal/composer/document.js";
import { isFatalCode } from "./internal/diagnostics.js";
import { fromRaw, lazyLineIndex } from "./internal/yamlDiagnostic.js";
import { YamlDocument, fromRawDocument } from "./internal/yamlDocument.js";
import { YamlParseError } from "./internal/yamlError.js";
import type { ParseOptions } from "./internal/yamlOptions.js";

export { Directive, YamlDocument } from "./internal/yamlDocument.js";

const toParseInput = (options?: ParseOptions) =>
	options === undefined
		? {}
		: {
				strict: options.strict,
				maxAliasCount: options.maxAliasCount,
				uniqueKeys: options.uniqueKeys,
			};

/**
 * Synchronous single-document parse, returning a `Result` instead of an
 * `Effect`. This is the primitive {@link YamlDocument.parse} is defined in
 * terms of — a synchronous host can call it without an Effect runtime.
 * Keeps the full AST, directives and recovered diagnostics; fails with the
 * aggregate {@link Yaml.YamlParseError} when any fatal-code diagnostic is
 * present, and non-fatal diagnostics are data on the returned document. A
 * stream of several documents fails with a `MultiDocumentStream` diagnostic
 * at the second one: read it with {@link YamlDocument.parseAllResult}.
 *
 * @remarks
 * A leading byte order mark (U+FEFF) needs no option: YAML 1.2 (§5.2)
 * makes it framing where a document starts, so the parse always steps over
 * it, as `@effected/markdown`'s `bom: "skip"` does on request. A mark
 * anywhere else is an ordinary character of the value it stands in. Every node
 * offset and diagnostic position stays relative to `text` as passed, mark
 * included: the mark is one UTF-16 code unit at offset 0, so a key behind
 * it sits at offset 1, and a line-0 diagnostic's `character` counts it. A
 * frontmatter value sliced out by `FrontmatterSource.split` never carries
 * the file's mark; add its `valueStart` (which, under `bom: "skip"`, counts
 * the mark) to an offset here to get the whole-file offset.
 *
 * @example
 * ```ts
 * import { YamlDocument } from "@effected/yaml";
 * import { Result } from "effect";
 *
 * const result = YamlDocument.parseResult("name: Alice\n");
 * if (Result.isSuccess(result)) {
 *   console.log(result.success.toValue()); // => { name: "Alice" }
 * }
 * ```
 *
 * @param text - The YAML source to parse.
 * @param options - Optional {@link Yaml.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns A `Result` succeeding with the {@link YamlDocument.YamlDocument}, or failing
 *   with {@link Yaml.YamlParseError}.
 *
 * @public
 */
export function parseResult(text: string, options?: ParseOptions): Result.Result<YamlDocument, YamlParseError> {
	const raw = composeOnlyDocument(text, toParseInput(options), "YamlDocument.parseAll or YamlDocument.parseAllResult");
	const index = lazyLineIndex(text);
	const fatal = raw.errors.filter((e) => isFatalCode(e.code));
	if (fatal.length > 0) {
		return Result.fail(
			new YamlParseError({
				diagnostics: fatal.map((e) => fromRaw(e, index())),
				input: text,
			}),
		);
	}
	return Result.succeed(fromRawDocument(raw, index));
}

/**
 * Parse a single YAML document, keeping the full AST, directives and
 * recovered diagnostics. Fails with the aggregate {@link Yaml.YamlParseError}
 * when any fatal-code diagnostic is present, a second document included;
 * non-fatal diagnostics are data on the returned document. Defined in terms of
 * {@link YamlDocument.parseResult} — synchronous callers can use that
 * variant directly.
 *
 * @param text - The YAML source to parse.
 * @param options - Optional {@link Yaml.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns An `Effect` that succeeds with the {@link YamlDocument.YamlDocument}, or fails
 *   with {@link Yaml.YamlParseError}.
 *
 * @public
 */
export const parse = Effect.fn("effected.yaml.YamlDocument.parse")(
	(text: string, options?: ParseOptions) => Effect.fromResult(parseResult(text, options)),
	SpanSeal.seal,
);

/**
 * Synchronous multi-document parse, returning a `Result` instead of an
 * `Effect` — the primitive {@link YamlDocument.parseAll} is defined in
 * terms of. Any fatal diagnostic in any document — or a stream-level
 * directive-placement error — fails the whole parse with one aggregate
 * {@link Yaml.YamlParseError}.
 *
 * @example
 * ```ts
 * import { YamlDocument } from "@effected/yaml";
 * import { Result } from "effect";
 *
 * const result = YamlDocument.parseAllResult("a: 1\n---\nb: 2\n");
 * if (Result.isSuccess(result)) {
 *   console.log(result.success.length); // => 2
 * }
 * ```
 *
 * @param text - The YAML stream to parse.
 * @param options - Optional {@link Yaml.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns A `Result` succeeding with one {@link YamlDocument.YamlDocument} per
 *   document, or failing with {@link Yaml.YamlParseError}.
 *
 * @public
 */
export function parseAllResult(
	text: string,
	options?: ParseOptions,
): Result.Result<ReadonlyArray<YamlDocument>, YamlParseError> {
	const { documents, streamErrors } = composeAllDocuments(text, toParseInput(options));
	const index = lazyLineIndex(text);
	const fatal = [
		...streamErrors.filter((e) => e.code === "InvalidDirective"),
		...documents.flatMap((d) => d.errors.filter((e) => isFatalCode(e.code))),
	];
	if (fatal.length > 0) {
		return Result.fail(
			new YamlParseError({
				diagnostics: fatal.map((e) => fromRaw(e, index())),
				input: text,
			}),
		);
	}
	return Result.succeed(documents.map((raw) => fromRawDocument(raw, index)));
}

/**
 * Parse a multi-document YAML stream into one {@link YamlDocument.YamlDocument} per
 * document. Any fatal diagnostic in any document — or a stream-level
 * directive-placement error — fails the whole Effect. Defined in terms of
 * {@link YamlDocument.parseAllResult} — synchronous callers can use that
 * variant directly.
 *
 * @param text - The YAML stream to parse.
 * @param options - Optional {@link Yaml.ParseOptions}; defaults apply for
 *   omitted fields.
 * @returns An `Effect` that succeeds with one {@link YamlDocument.YamlDocument} per
 *   document, or fails with {@link Yaml.YamlParseError}.
 *
 * @public
 */
export const parseAll = Effect.fn("effected.yaml.YamlDocument.parseAll")(
	(text: string, options?: ParseOptions) => Effect.fromResult(parseAllResult(text, options)),
	SpanSeal.seal,
);

/**
 * The codec between YAML text and a full document under `options`: it
 * decodes the text into the AST, the directives and the diagnostics, and
 * encodes a document back to YAML text.
 *
 * Schema-producing: each call returns a fresh schema whose derivation
 * caches are not shared across calls; bind the result to a `const` on hot
 * paths. For the default options use {@link YamlDocument.FromString}.
 *
 * @param options - Optional {@link Yaml.ParseOptions} applied on decode.
 * @returns A `Schema.Codec<YamlDocument.YamlDocument, string>`.
 *
 * @public
 */
export function schemaFromString(options?: ParseOptions): Schema.Codec<YamlDocument, string> {
	return Schema.String.pipe(
		Schema.decodeTo(
			Schema.instanceOf(YamlDocument),
			SchemaTransformation.transformEffect({
				decode: (input: string) =>
					parse(input, options).pipe(
						Effect.mapError((error) => new SchemaIssue.InvalidValue({ message: error.message }, input)),
					),
				encode: (doc: YamlDocument) =>
					doc
						.stringify()
						.pipe(Effect.mapError((error) => new SchemaIssue.InvalidValue({ message: error.message }, doc))),
			}),
		),
	);
}

/**
 * The codec between YAML text and a full document, with the default
 * {@link Yaml.ParseOptions} on decode.
 *
 * @public
 */
export const FromString: Schema.Codec<YamlDocument, string> = schemaFromString();
