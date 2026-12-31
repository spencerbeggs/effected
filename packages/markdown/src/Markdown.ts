/**
 * Markdown source to a tree and a tree to markdown source: parsing a document or a fragment of prose, stringifying, and
 * the string codecs, with the options and the error of the parse. GFM is the default dialect and CommonMark an option.
 *
 * Parsing and stringifying are synchronous, so each has a `Result` form that the traced `Effect` form is defined by.
 * Every string is a valid document, so a parse fails only when its input trips a hardening guard. `MarkdownStringify`
 * holds the stringifier alone, for a bundle that never parses.
 *
 * @example
 * ```ts
 * import { Markdown } from "@effected/markdown";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const root = yield* Markdown.parse("# Title\n\nBody *text*.\n");
 *   return root.children.map((node) => node.type); // ["heading", "paragraph"]
 * });
 * ```
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { isGuardExceeded } from "./internal/carriers.js";
import { fromRaw } from "./internal/markdownDiagnostic.js";
import type { FlowContent, PhrasingContent } from "./internal/node.js";
import { Root } from "./internal/node.js";
import type { ParseOptions } from "./internal/parsePass.js";
import { MarkdownParseError, dialectOf, parsePassResult } from "./internal/parsePass.js";
import { parsePhrasingText } from "./internal/phrasing.js";
import * as MarkdownStringify from "./MarkdownStringify.js";

export { Dialect, MarkdownParseError, ParseOptions } from "./internal/parsePass.js";

/**
 * Parse markdown into a {@link MarkdownNode.Root} tree, synchronously, as a `Result`.
 * The pure primitive: a non-Effect caller (a build script, a Vite plugin,
 * a language-server tick) can call this directly instead of wrapping
 * `Effect.runSync(Effect.result(Markdown.parse(text)))`.
 *
 * @remarks
 * {@link Markdown.parse} is defined in terms of this function; the two
 * never diverge. Reach for the `Effect` variant inside Effect code — it
 * carries the `Markdown.parse` tracing span — and for this one at
 * synchronous boundaries. This function carries no span: it is not an
 * `Effect`.
 *
 * Failure is rare by design: every string is a valid markdown document in
 * both dialects, so the only failures are hardening-guard trips such as
 * nesting past the 256-container cap. Programmer errors are not converted
 * — they propagate as thrown defects.
 *
 * @example
 * ```ts
 * import { Markdown } from "@effected/markdown";
 * import { Result } from "effect";
 *
 * const ok = Markdown.parseResult("# Title\n\nBody *text*.\n");
 * if (Result.isSuccess(ok)) {
 *   console.log(ok.success.children.length); // => 2
 * }
 * ```
 *
 * @param text - The markdown source to parse.
 * @param options - Optional {@link Markdown.ParseOptions}; the dialect
 *   defaults to `"gfm"`.
 * @returns A `Result` succeeding with the document {@link MarkdownNode.Root}, or
 *   failing with {@link Markdown.MarkdownParseError}.
 *
 * @public
 */
export function parseResult(text: string, options?: ParseOptions): Result.Result<Root, MarkdownParseError> {
	return Result.map(parsePassResult(text, options), (pass) => pass.root);
}

/**
 * Parse markdown into a {@link MarkdownNode.Root} tree. Defined in terms of
 * {@link Markdown.parseResult} — synchronous callers can use that variant
 * directly.
 *
 * @param text - The markdown source to parse.
 * @param options - Optional {@link Markdown.ParseOptions}; the dialect
 *   defaults to `"gfm"`.
 * @returns An `Effect` that succeeds with the document {@link MarkdownNode.Root}, or
 *   fails with {@link Markdown.MarkdownParseError}.
 *
 * @public
 */
export const parse = Effect.fn("effected.markdown.Markdown.parse")(
	(text: string, options?: ParseOptions) => Effect.fromResult(parseResult(text, options)),
	SpanSeal.seal,
);

/**
 * Parse a text fragment as a single paragraph's inline content,
 * synchronously, as a `Result` — the phrasing-level twin of
 * {@link Markdown.parseResult}, for callers holding already-markdown
 * prose (a link-carrying sentence, a backtick span) who want its
 * phrasing nodes without a full document parse and a paragraph splice.
 *
 * @remarks
 * The whole input is prepared exactly the way the block pass prepares one
 * paragraph's content — leading and trailing whitespace trimmed, line
 * terminators normalized to `\n` — and handed to the inline pass, so the
 * result matches the `children` of the paragraph a full parse of the same
 * fragment would produce. Node positions are correct relative to the
 * input string.
 *
 * Two consequences of the single-paragraph contract:
 *
 * - **Blank lines do not break blocks.** A `\n\n` in the input stays
 *   inline content (literal newlines in a text node); nothing at this
 *   level opens a heading, list or code block — `# foo` is the text
 *   `# foo`.
 * - **No reference context exists.** The fragment carries no definitions,
 *   so `[foo]`, `![foo]` and `[^foo]` remain literal text — the same
 *   result a full parse of the isolated fragment produces.
 *
 * `options.dialect` selects the inline dialect (default `"gfm"`);
 * `options.frontmatter` has no effect at phrasing level. Failure is rare
 * by design, on {@link Markdown.parseResult}'s terms: only a
 * hardening-guard trip (delimiter or bracket nesting past the cap) fails.
 *
 * @example
 * ```ts
 * import { Markdown } from "@effected/markdown";
 * import { Result } from "effect";
 *
 * const ok = Markdown.parsePhrasingResult("see [the docs](./docs.md)");
 * if (Result.isSuccess(ok)) {
 *   console.log(ok.success.map((node) => node.type)); // => ["text", "link"]
 * }
 * ```
 *
 * @param text - The prose fragment to parse.
 * @param options - Optional {@link Markdown.ParseOptions}; the dialect
 *   defaults to `"gfm"`.
 * @returns A `Result` succeeding with the fragment's phrasing content, or
 *   failing with {@link Markdown.MarkdownParseError}.
 *
 * @public
 */
export function parsePhrasingResult(
	text: string,
	options?: ParseOptions,
): Result.Result<ReadonlyArray<PhrasingContent>, MarkdownParseError> {
	try {
		return Result.succeed(parsePhrasingText(text, dialectOf(options)));
	} catch (caught) {
		if (isGuardExceeded(caught)) {
			return Result.fail(
				new MarkdownParseError({
					diagnostic: fromRaw(text, {
						code: caught.reason,
						message: caught.message,
						offset: caught.offset,
						length: 0,
					}),
				}),
			);
		}
		throw caught;
	}
}

/**
 * Parse a text fragment as a single paragraph's inline content. Defined
 * in terms of {@link Markdown.parsePhrasingResult} — synchronous callers
 * can use that variant directly; the single-paragraph contract (blank
 * lines stay inline, references never form) is documented there.
 *
 * @param text - The prose fragment to parse.
 * @param options - Optional {@link Markdown.ParseOptions}; the dialect
 *   defaults to `"gfm"`.
 * @returns An `Effect` that succeeds with the fragment's phrasing
 *   content, or fails with {@link Markdown.MarkdownParseError}.
 *
 * @public
 */
export const parsePhrasing = Effect.fn("effected.markdown.Markdown.parsePhrasing")(
	(text: string, options?: ParseOptions) => Effect.fromResult(parsePhrasingResult(text, options)),
	SpanSeal.seal,
);

/**
 * Serialize a {@link MarkdownNode.Root} tree, or a single {@link MarkdownNode.(FlowContent:type)} node, to
 * canonical markdown, synchronously, as a `Result`. The pure primitive twin
 * of {@link Markdown.stringify}, on the same terms as
 * {@link Markdown.parseResult}.
 *
 * @remarks
 * **Calls {@link MarkdownStringify.stringifyResult}**, so the two can never
 * emit different bytes. A bundle that only emits markdown should import that
 * function from `@effected/markdown/MarkdownStringify`, and the node classes
 * from `@effected/markdown/MarkdownNode`: neither module reaches the parser.
 *
 * **A single flow node is defined as its one-child document**: passing
 * `node` is exactly `stringifyResult(Root.make({ children: [node] }))` —
 * the same code path, the same trailing `\n`, the same canonical choices.
 * This lets a caller serialize one block (a table, a section's paragraph,
 * an MDX flow element) without building the wrapper by hand.
 * `Frontmatter` and `MdxjsEsm` are deliberately not admitted alone — each
 * is meaningful only at a document's root — so wrap them in a `Root`.
 *
 * Canonical serialization: fidelity fields (marker characters, fence
 * style, heading spelling) win when present; documented canonical
 * defaults apply when absent. One default surprises: a language-less
 * `Code` node with no explicit `fenceChar` serializes as an
 * **indented** code block — set `fenceChar` (or a `lang`) on the node for
 * a fence, or normalize afterward with
 * `MarkdownFormat.FormatOptions.codeBlockStyle: "fenced"`. The output
 * re-parses to a render-equivalent document — the corpus-pinned
 * contract — but is not a byte-level round-trip of any original source;
 * surgical editing goes through the offset-splice edit layer instead.
 *
 * **The canonical form is a stability commitment, so a test may assert
 * against these bytes.** The one option, `canonical`, only selects
 * between these bytes and the author's spelling; the choices below are pinned by byte-level tests, and
 * the engine is cross-checked against commonmark.js over the full
 * CommonMark 0.31.2 corpus. Changing any of them is a **breaking** change
 * to this package, never a patch. A consumer asserting on rendered
 * markdown should serialize through here rather than through a third-party
 * stringifier whose defaults are free to move.
 *
 * The canonical choices a byte-level assertion depends on, for a node
 * carrying no fidelity field:
 *
 * | Construct | Canonical form |
 * | --- | --- |
 * | Heading | ATX (`## x`), at every depth |
 * | Thematic break | `***` |
 * | Bullet list marker | `-` |
 * | Ordered list delimiter | `.`, flipping to `)` to separate an immediately adjacent sibling list |
 * | Emphasis / strong | `*` / `**` |
 * | Code block | fenced when the node carries a `lang` or a `fenceChar`, with the fence grown past any interior backtick run; otherwise indented — **except where indenting would not re-parse as a code block**, which forces a fence (see below) |
 * | Block separation | exactly one blank line |
 * | Document | a single trailing newline |
 *
 * A node carrying a fidelity field overrides the corresponding row —
 * `headingStyle: "setext"`, `markerChar`, `fenceChar`, `delimiter` — which
 * is how a parsed document re-serializes in its author's spelling. The
 * rows describe a synthesized node, which is the case a test asserting on
 * generated markdown actually has.
 *
 * **Text escaping is canonical unless a `Text` node opts out.** A `Text`
 * carrying `escapeStyle: "literal"` is emitted verbatim apart from the
 * escapes that protect block structure (a table cell's `|`, a newline in a
 * single-line container, line-start block openers); its exact set is
 * documented on {@link MarkdownNode.Text}. The opt-out is additive: a tree that never
 * sets it serializes byte-identically to the canonical form.
 *
 * **Representability wins over the table.** The canonical form never emits
 * text that would re-parse as something else, so a row yields where the two
 * conflict. The case that reaches a consumer is the indented code block: an
 * indented block directly after a list is absorbed as list content, so a
 * `Code` node with neither `lang` nor `fenceChar` emits **fenced** in that
 * position and indented everywhere else. A byte-level assertion over
 * synthesized code blocks therefore depends on the preceding sibling.
 *
 * **The posture that makes this a non-issue**, and the one a consumer
 * building trees for byte-level assertion should adopt: set `fenceChar` on
 * every `Code` node that carries neither a `lang` nor one already, in a
 * post-decode walk that reaches nested nodes. The choice then leaves the
 * emitter entirely and no output depends on a node's neighbours.
 *
 * **MDX nodes (constructed trees only — the parser reads no MDX syntax)**
 * serialize to valid MDX with the mdast-util-mdx defaults, and these
 * choices are part of the same stability commitment: attribute values
 * quote with `"` (the quote escaped as `&#x22;`), an empty element
 * self-closes spaced (`<a />`), a fragment is `<></>`, flow children take
 * block layout indented two spaces per JSX ancestor, attributes move onto
 * their own lines only when one carries a line ending, expressions emit
 * `{expr}` with two-space continuation indent, and ESM values emit
 * verbatim. A tree containing any MDX node additionally escapes `{` in
 * text — MDX makes it significant — while a tree with none serializes
 * byte-identically to the table above.
 *
 * To *normalize* a document to different choices — a `-` list rewritten to
 * `*`, setext headings rewritten to ATX — use `MarkdownFormat` with
 * `MarkdownFormat.FormatOptions`. That is the configurable surface; this one
 * deliberately is not.
 *
 * Failure is rare by design, symmetric with parse: only a hardening-guard
 * trip on a tree nesting past the depth cap fails, and only synthesized
 * or decoded trees can nest that far.
 *
 * **`canonical: true` ignores fidelity fields.** With
 * {@link MarkdownStringify.Options.canonical} set, every fidelity field is
 * cleared first, so a parsed `* a` list, setext heading, `_em_`, `~~~` fence
 * or `***` break all emit the canonical spelling. It is the same as
 * serializing `MarkdownTransform.canonicalize(node)`, without the
 * `Mdast.toMdast` / `Mdast.fromMdastResult` round trip. The default keeps
 * honouring fidelity fields.
 *
 * @param node - The document tree, or a single flow node, to serialize.
 * @param options - Optional {@link MarkdownStringify.Options}.
 * @returns A `Result` succeeding with markdown source, or failing with
 *   {@link MarkdownStringify.MarkdownStringifyError}.
 *
 * @public
 */
export function stringifyResult(
	node: Root | FlowContent,
	options?: MarkdownStringify.Options,
): Result.Result<string, MarkdownStringify.MarkdownStringifyError> {
	return MarkdownStringify.stringifyResult(node, options);
}

/**
 * Serialize a {@link MarkdownNode.Root} tree, or a single {@link MarkdownNode.(FlowContent:type)} node, to
 * canonical markdown. Defined in terms of {@link Markdown.stringifyResult}
 * — synchronous callers can use that variant directly.
 *
 * @remarks
 * Calls {@link MarkdownStringify.stringify}, the parser-free module's function,
 * and adds no span of its own.
 *
 * The canonical form is a **stability commitment** and safe to assert
 * against byte-for-byte; the choices it makes, and the reason changing one
 * is a breaking change, are documented on
 * {@link Markdown.stringifyResult}.
 *
 * **Fidelity fields must be set on the DECODED tree.** `Mdast.fromMdast`
 * admits spec mdast and strips everything outside it, so a `fenceChar`,
 * `headingStyle`, `markerChar` or `delimiter` placed on a plain mdast tree
 * before admission is silently dropped and the canonical default applies.
 * Set them on the nodes that come back. The exception is `Text`'s
 * `escapeStyle`, an emitter instruction rather than a source spelling,
 * which the boundary admits.
 *
 * A single flow node serializes exactly as its one-child document does;
 * see {@link Markdown.stringifyResult}.
 *
 * @param node - The document tree, or a single flow node, to serialize.
 * @param options - Optional {@link MarkdownStringify.Options}; `canonical: true`
 *   discards fidelity fields.
 * @returns An `Effect` that succeeds with markdown source, or fails with
 *   {@link MarkdownStringify.MarkdownStringifyError}.
 *
 * @public
 */
export function stringify(
	node: Root | FlowContent,
	options?: MarkdownStringify.Options,
): Effect.Effect<string, MarkdownStringify.MarkdownStringifyError> {
	return MarkdownStringify.stringify(node, options);
}

/**
 * A `Schema<Root, string>` decoding markdown source into a {@link MarkdownNode.Root}
 * tree and encoding a tree back to canonical markdown via
 * {@link Markdown.stringifyResult}.
 *
 * @remarks
 * Schema-producing: each call returns a fresh schema whose derivation
 * caches are not shared across calls. Bind the result to a `const` on hot
 * paths; the pre-bound {@link Markdown.FromString} covers the
 * common case.
 *
 * @param options - Optional {@link Markdown.ParseOptions} applied on
 *   decode.
 * @returns A `Schema.Codec<Root, string>`.
 *
 * @public
 */
export function schemaFromString(options?: ParseOptions): Schema.Codec<Root, string> {
	return Schema.String.pipe(
		Schema.decodeTo(
			Root,
			SchemaTransformation.transformEffect({
				decode: (input: string) =>
					Effect.mapError(
						parse(input, options),
						(error) => new SchemaIssue.InvalidValue({ message: error.message }, input),
					),
				encode: (value: Root) =>
					Effect.mapError(stringify(value), (error) => new SchemaIssue.InvalidValue({ message: error.message }, value)),
			}),
		),
	);
}

/**
 * The zero-config `Schema<Root, string>` — `Markdown.schemaFromString()`
 * pre-bound so the common case needs no memoization discipline.
 *
 * @public
 */
export const FromString: Schema.Codec<Root, string> = schemaFromString();
