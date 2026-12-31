/**
 * The parsed document: its source, its tree and its link definitions in one value, with the readings that navigate it
 * and the functions that parse one.
 *
 * A {@link MarkdownDocument.MarkdownDocument} finds its headings, sections, links, frontmatter and footnote markers, and
 * converts its offsets to lines. The parse has a `Result` form that the traced `Effect` form is defined by.
 *
 * @packageDocumentation
 */

// The lossless unit: source text plus the parsed tree, the materialized
// diagnostics and the link-reference definition index, in one Schema class.
//
// Cycle firewall: this module never touches raw carriers directly — it shares
// `internal/parsePass.ts`, the one carrier-catching helper, with `Markdown.ts`, so the document and the
// bare-tree entry points agree exactly on what is a typed failure and what is
// a defect.

import * as LineIndex from "@effected/source/LineIndex";
import type * as SourceIndex from "@effected/source/SourceIndex";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type * as FrontmatterSource from "./FrontmatterSource.js";
import { scanFrontmatter, scanRawFence } from "./internal/blocks/frontmatter.js";
import { recordDialect } from "./internal/documentDialect.js";
import { imageDescriptionOf } from "./internal/imageDescriptions.js";
import { MAX_NESTING_DEPTH } from "./internal/limits.js";
import type { NavigationNode } from "./internal/navigation.js";
import { phrasingText, walkTree } from "./internal/navigation.js";
import type {
	FlowContent,
	Frontmatter,
	HeadingDepth,
	Heading as HeadingNode,
	Image,
	ImageReference,
	Link as LinkNode,
	LinkReference,
	MarkdownNode,
	OfType,
	PhrasingContent,
	Position,
	Type,
} from "./internal/node.js";
import { Definition, Root } from "./internal/node.js";
import { ParseOptions, dialectOf, parsePassResult } from "./internal/parsePass.js";
import { contentStart, preprocessLines } from "./internal/preprocess.js";
import { normalizeLabelText } from "./internal/references.js";
import { rootHeadingBounds } from "./internal/sectionBounds.js";
import { dedupeSlugs, slugify } from "./internal/slug.js";
import type * as Markdown from "./Markdown.js";
import * as MarkdownDiagnostic from "./MarkdownDiagnostic.js";
import * as MarkdownEdit from "./MarkdownEdit.js";

/**
 * A heading entry from {@link MarkdownDocument.MarkdownDocument.headings}: the {@link MarkdownNode.Heading}
 * node plus the derivations navigation wants — its `depth` and its plain-text
 * content.
 *
 * @remarks
 * `text` concatenates the values of text and inline-code descendants, uses
 * image `alt` text where present, renders a hard break as a single space and
 * contributes nothing for raw HTML or footnote references.
 *
 * @public
 */
export interface Heading {
	readonly node: HeadingNode;
	readonly depth: HeadingDepth;
	readonly text: string;
}

/**
 * A heading-delimited span from {@link MarkdownDocument.MarkdownDocument.sections}: the
 * heading, its depth, the source `range` the section occupies and the
 * root-level blocks that follow the heading inside it.
 *
 * @remarks
 * A section runs from its heading's start offset to the start of the next
 * root-level heading of equal or shallower depth, or to the end of the
 * source. Deeper headings nest inside, so a parent section's `range` and
 * `children` include its subsections — the list is flat, in document order,
 * with `depth` carrying the hierarchy.
 *
 * Instances come from {@link MarkdownDocument.MarkdownDocument.sections} and the two finders;
 * there is no reason to construct one directly.
 *
 * @public
 */
export class Section {
	/** The heading that opens the section. */
	readonly heading: HeadingNode;
	/** The heading's depth, and the section's. */
	readonly depth: HeadingDepth;
	/** The whole section including its heading — spliceable by `MarkdownEdit`. */
	readonly range: MarkdownEdit.Range;
	/** The root-level blocks after the heading, subsections included. */
	readonly children: ReadonlyArray<FlowContent>;
	/**
	 * The heading's plain-text content.
	 *
	 * @remarks
	 * The same derivation as {@link MarkdownDocument.Heading.text}: text and inline-code
	 * values concatenated, image `alt` where present, a hard break as one space,
	 * nothing for raw HTML or footnote references. So `## **1.2.3**` reads
	 * `1.2.3`.
	 */
	readonly text: string;
	/**
	 * The section WITHOUT its heading: from the heading's end offset to the
	 * section's end.
	 *
	 * @remarks
	 * This is the span a "give me the release notes under this version" reader
	 * wants, and the one that is fiddly to derive by hand.
	 */
	readonly bodyRange: MarkdownEdit.Range;

	/** The document source these ranges index into. */
	readonly #documentSource: string;

	constructor(options: {
		readonly heading: HeadingNode;
		readonly depth: HeadingDepth;
		readonly range: MarkdownEdit.Range;
		readonly children: ReadonlyArray<FlowContent>;
		readonly text: string;
		readonly bodyRange: MarkdownEdit.Range;
		readonly documentSource: string;
	}) {
		this.heading = options.heading;
		this.depth = options.depth;
		this.range = options.range;
		this.children = options.children;
		this.text = options.text;
		this.bodyRange = options.bodyRange;
		this.#documentSource = options.documentSource;
	}

	/** The section's source text, heading included. */
	get source(): string {
		return this.#documentSource.slice(this.range.offset, this.range.offset + this.range.length);
	}

	/**
	 * The section's source text without its heading.
	 *
	 * @remarks
	 * **Untrimmed, deliberately.** It is exactly the bytes {@link
	 * MarkdownDocument.Section.bodyRange} describes, so the string and the offsets can
	 * never disagree — a package that publishes a span's offsets and then hands
	 * back a different span is lying about it. Callers that want the tidy form
	 * write `.body.trim()`, visibly.
	 */
	get body(): string {
		return this.#documentSource.slice(this.bodyRange.offset, this.bodyRange.offset + this.bodyRange.length);
	}
}

/**
 * Narrowing options for {@link MarkdownDocument.MarkdownDocument.firstSection} and
 * {@link MarkdownDocument.MarkdownDocument.sectionByHeading}.
 *
 * @public
 */
export interface FirstSectionOptions {
	/**
	 * Restrict to sections opened by a heading of exactly this depth.
	 *
	 * @remarks
	 * Equality, not a maximum: `{ depth: 2 }` is "the H2 sections", which is the
	 * changelog idiom. A depth *range* is a different question and belongs in a
	 * predicate.
	 */
	readonly depth?: HeadingDepth;
}

/**
 * How {@link MarkdownDocument.MarkdownDocument.sectionByHeading} decides a section matches: an
 * exact trimmed-text string, a `RegExp`, or a predicate over the text and the
 * section.
 *
 * @public
 */
export type SectionHeadingMatch = string | RegExp | ((text: string, section: Section) => boolean);

/**
 * The node types {@link MarkdownDocument.MarkdownDocument.links} collects: the nodes that
 * carry an outbound URL themselves ({@link MarkdownNode.Link}, {@link MarkdownNode.Image},
 * {@link MarkdownNode.Definition}) and the reference nodes that reach one through the
 * definition index ({@link MarkdownNode.LinkReference}, {@link MarkdownNode.ImageReference}).
 *
 * @public
 */
export type LinkBearingNode = LinkNode | Image | Definition | LinkReference | ImageReference;

/**
 * A link entry from {@link MarkdownDocument.MarkdownDocument.links}: the link-bearing node and
 * the URL it points at.
 *
 * @remarks
 * `url` is the node's own `url` field, unmodified — bundle-relative and
 * otherwise non-normalized hrefs pass through exactly as written. For
 * reference nodes it is the matching definition's `url`; when no definition
 * matches (possible only on trees decoded from foreign mdast — the parser
 * never forms an unmatched reference), the field is genuinely absent.
 *
 * @public
 */
export interface Link {
	readonly node: LinkBearingNode;
	readonly url?: string;
}

/**
 * A GFM footnote marker with no matching definition, from
 * {@link MarkdownDocument.MarkdownDocument.unresolvedFootnoteReferences}: the `[^label]` the
 * parse left as literal text.
 *
 * @remarks
 * `label` is the raw source between `[^` and `]`, verbatim, and
 * `identifier` the same label case-folded the way a resolved
 * {@link MarkdownNode.FootnoteReference}'s `identifier` is, so it compares directly
 * against a `FootnoteDefinition`'s. `position` spans the whole marker, `[`
 * through `]`, with the same unist points and UTF-16 offsets every node
 * carries.
 *
 * @public
 */
export interface UnresolvedFootnoteReference {
	readonly label: string;
	readonly identifier: string;
	readonly position: Position;
}

// Depth-guarded pre-order search with early exit — `walkTree`'s visit callback
// cannot stop the walk, and `find` should not pay for the rest of the tree
// once it has its match.
const findInTree = (
	node: NavigationNode,
	depth: number,
	predicate: (node: MarkdownNode) => boolean,
): MarkdownNode | undefined => {
	if (depth > MAX_NESTING_DEPTH) {
		throw new Error(`NestingDepthExceeded: limit ${MAX_NESTING_DEPTH} exceeded while walking the document tree`);
	}
	if (predicate(node)) {
		return node;
	}
	if ("children" in node) {
		for (const child of node.children) {
			const found = findInTree(child, depth + 1, predicate);
			if (found !== undefined) {
				return found;
			}
		}
	}
	return undefined;
};

/** Normalize a find/findAll selector — a `type` tag or a predicate — to a predicate. */
const selectorPredicate = (selector: Type | ((node: MarkdownNode) => boolean)): ((node: MarkdownNode) => boolean) =>
	typeof selector === "string" ? (node: MarkdownNode): boolean => node.type === selector : selector;

/**
 * Each document's line index, built at most once. A side table rather than a
 * field: the index is derived from `source`, so it is no part of the
 * document's schema, its equality or its encoded form.
 */
const lineIndexes = new WeakMap<MarkdownDocument, SourceIndex.SourceIndex>();

/** Each document's heading slugs, computed at most once. A side table, as the line index is. */
const headingSlugs = new WeakMap<MarkdownDocument, ReadonlyArray<string>>();

/**
 * Each document's unresolved footnote markers, recorded by the parse (or
 * derived once, for a document built with `make`). A side table for the
 * reason the line index is one: it describes the source, so it is no part of
 * the document's schema, equality or encoded form.
 */
const unresolvedFootnotes = new WeakMap<MarkdownDocument, ReadonlyArray<UnresolvedFootnoteReference>>();

/**
 * Where a document's content begins in its `source`: `1` when its parse
 * skipped a leading byte order mark (`bom: true`), else `0`.
 */
const contentStartOf = (document: MarkdownDocument): 0 | 1 => (document.bom === true ? 1 : 0);

/**
 * A parsed markdown document: the original `source`, the mdast-shaped
 * {@link MarkdownNode.Root} tree, the non-fatal {@link MarkdownDiagnostic.MarkdownDiagnostic}s the parse
 * produced, and the link-reference `definitions` index.
 *
 * @remarks
 * The document is the lossless unit — `source` is retained so offsets on the
 * tree stay meaningful and so the edit and format layer can splice against
 * the exact bytes that were parsed.
 *
 * `definitions` is an index over the {@link MarkdownNode.Definition} nodes that remain in
 * the tree, keyed by case-folded label with the first definition winning; it
 * is not a place they were moved to. References are emitted unresolved, so
 * resolution happens against this map.
 *
 * `diagnostics` is empty for every input the parser currently accepts: the
 * plumbing from the engine through to this field exists, but no construct
 * emits a non-fatal diagnostic yet. Read an empty array as "nothing to
 * report", and do not code against it staying empty — fatal conditions fail
 * through `MarkdownParseError` instead.
 *
 * The navigation accessors (`headings`, `sections`, `links`) are derived
 * getters over the tree — no stored state, no parse-time cost, and they can
 * never disagree with the tree they read.
 *
 * `bom` is set only when {@link MarkdownDocument.parseResult} was asked to
 * `"skip"` a leading byte order mark (`Markdown.ParseOptions.bom`): `true`
 * when it stepped over one, `false` when the source had none. `source` keeps
 * the mark either way, and every offset on the tree counts it. The source
 * accessors (`hasFrontmatterBlock`, `frontmatterFence`) and a re-derivation
 * from `source` step over the mark exactly when `bom` is `true`, so they read
 * the source as the parse did.
 *
 * @example
 * ```ts
 * import { MarkdownDocument } from "@effected/markdown";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const doc = yield* MarkdownDocument.parse("# Title\n\nSee [docs](./docs.md).\n\n## Usage\n");
 *   doc.headings.map((heading) => heading.text); // ["Title", "Usage"]
 *   doc.links.map((link) => link.url); // ["./docs.md"]
 * });
 * ```
 *
 * @public
 */
export class MarkdownDocument extends Schema.Class<MarkdownDocument>("MarkdownDocument")({
	source: Schema.String,
	root: Root,
	diagnostics: Schema.Array(MarkdownDiagnostic.MarkdownDiagnostic),
	definitions: Schema.ReadonlyMap(Schema.String, Definition),
	bom: Schema.optionalKey(Schema.Boolean),
}) {
	/**
	 * The document's frontmatter capture, or `Option.none()` when there is
	 * none.
	 *
	 * @remarks
	 * Derived from the tree rather than stored: a {@link MarkdownNode.Frontmatter} node can
	 * only ever sit at the head of `root.children` (the capture fires at most
	 * once, at offset 0), so the tree is the single source of truth and the
	 * accessor can never disagree with it. `Option.none()` covers both a
	 * document with no frontmatter block and one parsed with the capture toggle
	 * off — {@link MarkdownDocument.MarkdownDocument.hasFrontmatterBlock} tells the two apart.
	 *
	 * An `Option` rather than `Frontmatter | undefined` because this is a
	 * lookup that can miss, and the kit's lookups return `Option` — the same
	 * shape as the sibling format packages' tree lookups (the `find` of
	 * `JsoncNode.JsoncNode` and `YamlNode.YamlNode`). A derived getter is a lookup, not a data field: it
	 * recomputes from the tree on every access.
	 */
	get frontmatter(): Option.Option<Frontmatter> {
		const head = this.root.children[0];
		return head !== undefined && head.type === "frontmatter" ? Option.some(head) : Option.none();
	}

	/**
	 * Whether the source opens with a well-formed frontmatter block —
	 * regardless of how the document was parsed.
	 *
	 * @remarks
	 * The structural signal that disambiguates the `frontmatter` accessor's
	 * `Option.none()`: capture is opt-in (`Markdown.ParseOptions.frontmatter`
	 * defaults off), so a document whose source visibly starts with `---` can
	 * still carry no capture node — spec-correct CommonMark reads the fences as
	 * a thematic break plus content. An empty `frontmatter` with
	 * `hasFrontmatterBlock === true` means exactly "parsed with capture off";
	 * with `false` it means the source genuinely has no block.
	 *
	 * Derived, not stored: the getter runs the **same** pre-scan the parser
	 * runs when capture is enabled (the closed fence grammar — `---` yaml,
	 * `+++` toml, `---json` json; an unclosed fence is not frontmatter), so it
	 * is `true` exactly when parsing this source with `frontmatter: true`
	 * would produce a capture node, and the two can never drift. Like the
	 * other navigation accessors it recomputes per access — bind it once when
	 * checking repeatedly.
	 */
	get hasFrontmatterBlock(): boolean {
		const start = contentStartOf(this);
		return scanFrontmatter(preprocessLines(this.source, start), this.source, start) !== null;
	}

	/**
	 * What the head of `source` says about frontmatter, regardless of how the
	 * document was parsed: `"absent"`, `"unclosed"` or `"closed"`.
	 *
	 * @remarks
	 * The fence-state accessor a frontmatter linter needs: an opening fence
	 * with no closing fence is not frontmatter (the grammar's rule, which is
	 * remark-frontmatter's too), so the parse reads it as ordinary content
	 * and {@link MarkdownDocument.MarkdownDocument.frontmatter} is `Option.none()` — exactly as
	 * for a document with no fence. `"unclosed"` tells the two apart, so the
	 * missing closing fence can be diagnosed instead of silently ignored.
	 *
	 * `"closed"` holds exactly when {@link MarkdownDocument.MarkdownDocument.hasFrontmatterBlock}
	 * does. The fence set is the closed grammar's (`---` yaml, `+++` toml,
	 * `---json` json); a linter accepting fewer fences checks the format too,
	 * through `FrontmatterSource.split(source).fenceFormat`. Derived from
	 * `source` on every access, like the other accessors.
	 */
	get frontmatterFence(): FrontmatterSource.FenceState {
		return scanRawFence(this.source.slice(contentStartOf(this))).state;
	}

	/**
	 * The line index over `source`: offsets to zero-based `{ line, character }`
	 * and back, with exactly the rules this package's own positions use.
	 *
	 * @remarks
	 * A `LineIndex` from `@effected/source` , typed as the structural `SourceIndex` so a consumer on
	 * another installed copy of `@effected/source` can pass it on, with its
	 * default `"lsp"` line breaks: `\n`, `\r\n` and a
	 * bare `\r`, `character` in UTF-16 code units, an offset at the `\n` of a
	 * `\r\n` reading as the end of its line. So for any offset into
	 * `source`:
	 *
	 * - `doc.lineIndex.positionAt(offset)` is the `line`/`character` a
	 *   {@link MarkdownDiagnostic.MarkdownDiagnostic} at that offset carries;
	 * - a node's unist `Point` has `line` = `lineAt(offset) + 1` and
	 *   `column` = `offset - lineStart(line) + 1`: `positionAt` plus one on
	 *   both axes everywhere except at the `\n` of a `\r\n`, which a Point
	 *   counts as one column past the `\r` (as `vfile-location` does) and
	 *   `positionAt` reads as the end of its line;
	 * - `offsetAt`, `spanOf` and `rangeOf` convert an LSP `Position` or
	 *   `Range` back to an offset or a `MarkdownEdit.Range`-shaped
	 *   `{ offset, length }`.
	 *
	 * A parsed document returns the index the parse itself built; a document
	 * constructed with `make` builds one on first access. Either way it is
	 * built once per document and shared by every later access. To index a
	 * text with no document, `LineIndex.make(text)` gives the same answers.
	 *
	 * @example
	 * ```ts
	 * import { MarkdownDocument } from "@effected/markdown";
	 * import { Result } from "effect";
	 *
	 * const result = MarkdownDocument.parseResult("# Title\r\n\r\nBody\n");
	 * if (Result.isSuccess(result)) {
	 *   const index = result.success.lineIndex;
	 *   console.log(index.positionAt(12)); // => { line: 2, character: 1 }
	 *   console.log(index.offsetAt({ line: 2, character: 0 })); // => 11
	 * }
	 * ```
	 */
	get lineIndex(): SourceIndex.SourceIndex {
		const cached = lineIndexes.get(this);
		if (cached !== undefined) return cached;
		const index = LineIndex.make(this.source);
		lineIndexes.set(this, index);
		return index;
	}

	/**
	 * Every GFM footnote marker — `[^label]` — that has no matching footnote
	 * definition, in source order.
	 *
	 * @remarks
	 * A footnote reference forms only when a definition with its label exists
	 * somewhere in the document, so an undefined marker never becomes a
	 * {@link MarkdownNode.FootnoteReference} node: it stays literal text, merged with the
	 * text around it, and `findAll("footnoteReference")` cannot see it. This
	 * accessor reports exactly those markers, each with its label and span,
	 * recorded by the parse at the moment it rejected them — so it excludes
	 * every place the parser would not read a marker: code spans, code
	 * blocks, autolinks, HTML, a backslash-escaped bracket, and a bracket
	 * pair that formed a link instead (`[^a](/url)`). A marker whose label
	 * normalizes to nothing (`[^ ]`) is not a label and is not reported.
	 *
	 * The node tree is unchanged: this is an accessor beside it, not a node
	 * shape. Under the `commonmark` dialect, which has no footnotes, it is
	 * always empty. A document built with `make` or decoded, rather than
	 * parsed, has no record, so the first access derives one by parsing
	 * `source` as GFM — with frontmatter capture exactly when `root` is
	 * headed by a {@link MarkdownNode.Frontmatter} node — and caches it. That parse can
	 * only fail on a source nesting past the hardening cap, which a getter
	 * has no channel for, so it throws as a defect.
	 *
	 * @example
	 * ```ts
	 * import { MarkdownDocument } from "@effected/markdown";
	 * import { Result } from "effect";
	 *
	 * const result = MarkdownDocument.parseResult("See [^a] and [^b], not `[^c]`.\n\n[^a]: Defined.\n");
	 * if (Result.isSuccess(result)) {
	 *   const [marker] = result.success.unresolvedFootnoteReferences;
	 *   console.log(marker?.label, marker?.position.start.offset); // => b 13
	 * }
	 * ```
	 */
	get unresolvedFootnoteReferences(): ReadonlyArray<UnresolvedFootnoteReference> {
		const cached = unresolvedFootnotes.get(this);
		if (cached !== undefined) return cached;
		const head = this.root.children[0];
		const pass = parsePassResult(
			this.source,
			ParseOptions.make({
				dialect: "gfm",
				frontmatter: head?.type === "frontmatter",
				...(contentStartOf(this) === 1 ? { bom: "skip" as const } : {}),
			}),
		);
		if (Result.isFailure(pass)) {
			throw new Error(`unresolvedFootnoteReferences: the source cannot be parsed: ${pass.failure.message}`);
		}
		const markers = pass.success.unresolvedFootnotes;
		unresolvedFootnotes.set(this, markers);
		return markers;
	}

	/**
	 * An image's description: the inline content between its brackets, as
	 * phrasing nodes, or `Option.none()` when the node is not one a parse
	 * produced.
	 *
	 * @remarks
	 * An mdast image has no children — its bracket content flattens to the
	 * `alt` string, and {@link MarkdownNode.Image} and {@link MarkdownNode.ImageReference} keep that
	 * shape. The parse still reads the content as inline nodes (emphasis, code
	 * spans, links, nested images), and this lookup returns them, positioned
	 * in this document's source like every other node. A nested image is an
	 * {@link MarkdownNode.Image} leaf here too, whose own description the same lookup
	 * returns, so a chain of nested images reads one level at a time.
	 *
	 * The description is materialized on the first lookup and kept, from a
	 * nesting depth of its own: an input the parse accepts never fails here,
	 * but a description nesting past the hardening cap reads as
	 * `Option.none()`. It is a side table keyed by node identity, no part of
	 * the tree's schema, equality or encoded form, so a node rebuilt by `make`,
	 * a transform or a decode has none. The lookup reads the node alone, not
	 * this document: an image another document's parse produced returns its
	 * own description, positioned in that document's source.
	 *
	 * @example
	 * ```ts
	 * import { MarkdownDocument } from "@effected/markdown";
	 * import { Option, Result } from "effect";
	 *
	 * const result = MarkdownDocument.parseResult("![a *b*](c.png)\n");
	 * if (Result.isSuccess(result)) {
	 *   const [image] = result.success.findAll("image");
	 *   const description = image === undefined ? Option.none() : result.success.imageDescription(image);
	 *   console.log(Option.map(description, (nodes) => nodes.map((node) => node.type))); // => Some(["text", "emphasis"])
	 * }
	 * ```
	 *
	 * @param image - An image or image reference node, from this document's tree to read its positions here.
	 * @returns The description's phrasing content, or `Option.none()`.
	 */
	imageDescription(image: Image | ImageReference): Option.Option<ReadonlyArray<PhrasingContent>> {
		return Option.fromUndefinedOr(imageDescriptionOf(image));
	}

	/**
	 * Every heading in the document, in document order, wherever it sits —
	 * including headings nested inside blockquotes and list items.
	 *
	 * @remarks
	 * Each {@link MarkdownDocument.Heading} carries the node, its depth and its
	 * plain-text content. For an outline restricted to section boundaries, use
	 * {@link MarkdownDocument.MarkdownDocument.sections}, which considers root-level headings
	 * only.
	 */
	get headings(): ReadonlyArray<Heading> {
		const entries: Array<Heading> = [];
		for (const child of this.root.children) {
			walkTree(child, 1, (node) => {
				if (node.type === "heading") {
					entries.push({ node, depth: node.depth, text: phrasingText(node.children) });
				}
			});
		}
		return entries;
	}

	/**
	 * The GitHub-style anchor slug of every heading, parallel to
	 * {@link MarkdownDocument.MarkdownDocument.headings} and in document order.
	 *
	 * @remarks
	 * Slugs are made unique the way `github-slugger` does it: a repeat takes
	 * `-1`, `-2`, ... and the suffixed slug is itself reserved, so the headings
	 * `dup`, `dup`, `dup-1`, `dup` yield `dup`, `dup-1`, `dup-1-1`, `dup-2`.
	 *
	 * Each slug is derived from {@link MarkdownDocument.Heading.text}, so raw HTML in a
	 * heading contributes nothing, and an image's `alt` text is included as
	 * extracted. Parity is with `github-slugger`, not with GitHub itself, whose
	 * algorithm is not public; how GitHub treats image alt in a heading is not
	 * verified.
	 *
	 * Computed on the first read and kept with the document.
	 */
	get headingSlugs(): ReadonlyArray<string> {
		const cached = headingSlugs.get(this);
		if (cached !== undefined) return cached;
		const slugs = dedupeSlugs(this.headings.map((heading) => heading.text));
		headingSlugs.set(this, slugs);
		return slugs;
	}

	/**
	 * The document's heading-delimited sections, flat and in document order.
	 *
	 * @remarks
	 * Only root-level headings delimit sections — a heading inside a
	 * blockquote or list cannot mark a span of root-level source. Content
	 * before the first heading (the preamble) and the frontmatter block belong
	 * to no section. Each {@link MarkdownDocument.Section.range} is spliceable by the
	 * edit layer: it runs from the heading's start offset to the next
	 * boundary heading's start, or to the end of the source.
	 */
	get sections(): ReadonlyArray<Section> {
		const blocks = this.root.children;
		const sections: Array<Section> = [];
		// `sections` boundaries are defined by ROOT headings only; the shared
		// helper owns that rule so `MarkdownTransform.sections` cannot drift.
		for (const { heading: block, index, end } of rootHeadingBounds(blocks)) {
			const boundaryNode = blocks[end];
			const boundary = boundaryNode === undefined ? this.source.length : boundaryNode.position.start.offset;
			const start = block.position.start.offset;
			const bodyStart = block.position.end.offset;
			sections.push(
				new Section({
					heading: block,
					depth: block.depth,
					range: MarkdownEdit.Range.make({ offset: start, length: boundary - start }),
					children: blocks
						.slice(index + 1, end)
						// Navigation is prose-oriented: the frontmatter block and MDX
						// ESM statements are metadata, not section content, so both
						// are excluded — which is also what keeps this predicate's
						// FlowContent narrowing sound.
						.filter((child): child is FlowContent => child.type !== "frontmatter" && child.type !== "mdxjsEsm"),
					text: phrasingText(block.children),
					// The body starts where the heading NODE ends, which is what makes
					// this correct for setext headings too: their node span covers the
					// underline, so the body never begins mid-`---`.
					bodyRange: MarkdownEdit.Range.make({ offset: bodyStart, length: Math.max(0, boundary - bodyStart) }),
					documentSource: this.source,
				}),
			);
		}
		return sections;
	}

	/**
	 * The first section in document order, optionally restricted by heading
	 * depth.
	 *
	 * @remarks
	 * `firstSection({ depth: 2 })` is "the newest entry" for a changelog whose
	 * releases are H2s under an H1 title. Like the other navigation accessors
	 * this recomputes {@link MarkdownDocument.MarkdownDocument.sections}; a caller scanning one
	 * document repeatedly should bind `document.sections` once instead.
	 *
	 * @param options - Depth restriction.
	 * @returns The first matching section, or `Option.none()` when no section
	 *   matches.
	 */
	firstSection(options?: FirstSectionOptions): Option.Option<Section> {
		const depth = options?.depth;
		return Option.fromUndefinedOr(this.sections.find((section) => depth === undefined || section.depth === depth));
	}

	/**
	 * The first section whose heading matches, in document order.
	 *
	 * @remarks
	 * A **string matches the trimmed heading text exactly** — never a substring.
	 * That is a deliberate refusal of the obvious convenience: `"1.2.3"` would
	 * otherwise match a `## 1.2.30` heading, and in a changelog (where `1.2.30`
	 * sorts newer and therefore sits *earlier*) that silently publishes the
	 * wrong release. A `RegExp` is tested against the same trimmed text, and its
	 * `lastIndex` is reset first so a `/g/` pattern cannot skip sections. A
	 * predicate receives the raw {@link MarkdownDocument.Section.text} plus the section
	 * itself and decides freely.
	 *
	 * @param match - A string, a RegExp, or a predicate.
	 * @param options - Depth restriction, applied before matching.
	 * @returns The first matching section, or `Option.none()` when no section
	 *   matches.
	 */
	sectionByHeading(match: SectionHeadingMatch, options?: FirstSectionOptions): Option.Option<Section> {
		const depth = options?.depth;
		const matches: (section: Section) => boolean =
			typeof match === "string"
				? (section) => section.text.trim() === match
				: match instanceof RegExp
					? (section) => {
							// A `/g/` or `/y/` regex carries `lastIndex` between calls, so
							// reusing one across sections would test from the wrong offset
							// and skip matches.
							match.lastIndex = 0;
							return match.test(section.text.trim());
						}
					: (section) => match(section.text, section);
		return Option.fromUndefinedOr(
			this.sections.find((section) => (depth === undefined || section.depth === depth) && matches(section)),
		);
	}

	/**
	 * Every link-bearing node in the document, in document order: links,
	 * images, definitions, and the reference forms resolved through the
	 * definition index.
	 *
	 * @remarks
	 * See {@link MarkdownDocument.Link} for the url semantics — the raw `url` string
	 * passes through unmodified, and an unresolvable foreign reference leaves
	 * the field genuinely absent. Autolinks and GFM autolink literals are
	 * {@link MarkdownNode.Link} nodes, so they appear with no special casing. Footnote
	 * references carry no URL and are not link entries.
	 */
	get links(): ReadonlyArray<Link> {
		const entries: Array<Link> = [];
		for (const child of this.root.children) {
			walkTree(child, 1, (node) => {
				switch (node.type) {
					case "link":
					case "image":
					case "definition":
						entries.push({ node, url: node.url });
						break;
					case "linkReference":
					case "imageReference": {
						const definition = this.definitions.get(normalizeLabelText(node.identifier));
						entries.push(definition === undefined ? { node } : { node, url: definition.url });
						break;
					}
					default:
						break;
				}
			});
		}
		return entries;
	}

	/**
	 * Find the first node matching a selector, in document pre-order — the
	 * same order {@link MarkdownVisitor.walk} enters nodes, starting at the root
	 * itself.
	 *
	 * @remarks
	 * A string selector matches on the node's `type` tag and narrows the
	 * result (`find("heading")` is `Option<Heading>`); a type-guard
	 * predicate narrows the same way, and a plain predicate returns the wide
	 * `MarkdownNode` union. The returned node is the document's own — matched
	 * and returnable by identity, so it feeds `MarkdownFormat.modify`
	 * directly. Like the navigation getters, the walk is synchronous with no
	 * error channel: a tree nested past the depth cap (reachable only via a
	 * hand-built or foreign decoded tree) is a thrown defect.
	 *
	 * @param selector - A node `type` tag or a predicate over nodes.
	 * @returns The first matching node in document order, or `Option.none()`
	 *   when none matches.
	 */
	find<T extends Type>(selector: T): Option.Option<OfType<T>>;
	find<T extends MarkdownNode>(selector: (node: MarkdownNode) => node is T): Option.Option<T>;
	find(selector: (node: MarkdownNode) => boolean): Option.Option<MarkdownNode>;
	find(selector: Type | ((node: MarkdownNode) => boolean)): Option.Option<MarkdownNode> {
		return Option.fromUndefinedOr(findInTree(this.root, 0, selectorPredicate(selector)));
	}

	/**
	 * Find every node matching a selector, in document pre-order — the same
	 * order {@link MarkdownVisitor.walk} enters nodes, starting at the root itself.
	 *
	 * @remarks
	 * Selector and narrowing semantics are `MarkdownDocument.MarkdownDocument.find`'s; so is
	 * the guard posture — an over-deep hand-built or foreign tree is a
	 * thrown defect. Nodes are the document's own, matched by identity, so
	 * `findAll("heading")[1]` addresses the second heading for
	 * `MarkdownFormat.modify` without raw child indexing.
	 *
	 * @param selector - A node `type` tag or a predicate over nodes.
	 * @returns Every matching node, in document order; empty when none match.
	 */
	findAll<T extends Type>(selector: T): ReadonlyArray<OfType<T>>;
	findAll<T extends MarkdownNode>(selector: (node: MarkdownNode) => node is T): ReadonlyArray<T>;
	findAll(selector: (node: MarkdownNode) => boolean): ReadonlyArray<MarkdownNode>;
	findAll(selector: Type | ((node: MarkdownNode) => boolean)): ReadonlyArray<MarkdownNode> {
		const predicate = selectorPredicate(selector);
		const matches: Array<MarkdownNode> = [];
		walkTree(this.root, 0, (node) => {
			if (predicate(node)) {
				matches.push(node);
			}
		});
		return matches;
	}
}

/**
 * The GitHub-style anchor slug of one heading text, undeduplicated.
 *
 * @remarks
 * Lowercases, drops every character `github-slugger` drops, then turns each
 * space into one hyphen — no trimming, no collapsing — so `a & b` is
 * `a--b`. Only the plain space counts. Every other kind is dropped, so a
 * no-break space, a tab or a line ending joins the words on its two sides:
 * `a&nbsp;b` is `ab`. To match headings however they are spaced, normalize
 * the spaces in both texts before the call.
 *
 * Repeated calls with the same text give the same slug; use
 * {@link MarkdownDocument.MarkdownDocument.headingSlugs} for the document's unique anchors.
 * Parity is with `github-slugger`, not with GitHub itself.
 *
 * @param text - The heading text, such as a {@link MarkdownDocument.Heading}'s `text`.
 * @returns The slug.
 *
 * @public
 */
export function slug(text: string): string {
	return slugify(text);
}

/**
 * The plain text of inline content: the derivation behind
 * {@link MarkdownDocument.Heading.text} and {@link MarkdownDocument.Section.text}.
 *
 * @remarks
 * Concatenates text and inline-code values, uses image `alt` text where
 * present, renders a hard break as one space and contributes nothing for raw
 * HTML, footnote references or MDX expressions. `Mdast.toText` follows
 * `mdast-util-to-string` instead, which differs on breaks and raw HTML.
 *
 * @param nodes - Inline content, such as a heading's or a paragraph's `children`.
 * @returns The text.
 *
 * @public
 */
export function plainText(nodes: ReadonlyArray<PhrasingContent>): string {
	return phrasingText(nodes);
}

/**
 * Parse markdown into a {@link MarkdownDocument.MarkdownDocument}, synchronously, as a
 * `Result`. The pure primitive; {@link MarkdownDocument.parse} is defined
 * in terms of it, so the two never diverge.
 *
 * @remarks
 * Carries no span: it is not an `Effect`. Effect callers should reach for
 * {@link MarkdownDocument.parse}, which carries the
 * `MarkdownDocument.parse` tracing span.
 *
 * By default a leading BOM is an ordinary character, so a mark-led
 * heading reads as a paragraph and offset 0 is not a frontmatter fence.
 * Pass `{ bom: "skip" }` for a source that may carry one (a file read
 * from disk): the parse steps over exactly one leading U+FEFF, reports it
 * as `bom: true`, and keeps every offset, position and range relative to
 * `text` as passed, so a caller never strips the mark and shifts offsets
 * back itself — and an edit computed against the document never covers
 * the mark.
 *
 * @example
 * ```ts
 * import { MarkdownDocument } from "@effected/markdown";
 * import { Result } from "effect";
 *
 * const result = MarkdownDocument.parseResult("\uFEFF---\ntitle: hi\n---\n# Body\n", {
 *   frontmatter: true,
 *   bom: "skip",
 * });
 * if (Result.isSuccess(result)) {
 *   console.log(result.success.bom); // => true
 *   console.log(result.success.root.children[1]?.position.start.offset); // => 19
 * }
 * ```
 *
 * @param text - The markdown source to parse.
 * @param options - Optional {@link Markdown.ParseOptions}; the dialect
 *   defaults to `"gfm"`, `frontmatter` to `false` and `bom` to `"keep"`.
 * @returns A `Result` succeeding with the document, or failing with
 *   `MarkdownParseError`.
 *
 * @public
 */
export function parseResult(
	text: string,
	options?: Markdown.ParseOptions,
): Result.Result<MarkdownDocument, Markdown.MarkdownParseError> {
	return Result.map(parsePassResult(text, options), (pass) => {
		const document = MarkdownDocument.make({
			source: text,
			root: pass.root,
			diagnostics: pass.carriers.map((carrier) => MarkdownDiagnostic.fromRaw(pass.lineIndex, carrier)),
			definitions: pass.refmap,
			...(options?.bom === "skip" ? { bom: contentStart(text, true) === 1 } : {}),
		});
		// The parse already built an index over this exact source; hand it
		// to the document rather than rescanning on first access.
		lineIndexes.set(document, pass.lineIndex);
		unresolvedFootnotes.set(document, pass.unresolvedFootnotes);
		recordDialect(document, dialectOf(options));
		return document;
	});
}

/**
 * Parse markdown into a {@link MarkdownDocument.MarkdownDocument}. Defined in terms of
 * {@link MarkdownDocument.parseResult} — synchronous callers can use that
 * variant directly.
 *
 * @param text - The markdown source to parse.
 * @param options - Optional {@link Markdown.ParseOptions}; the dialect
 *   defaults to `"gfm"`.
 * @returns An `Effect` that succeeds with the document, or fails with
 *   `MarkdownParseError`.
 *
 * @public
 */
export const parse = Effect.fn("effected.markdown.MarkdownDocument.parse")(
	(text: string, options?: Markdown.ParseOptions) => Effect.fromResult(parseResult(text, options)),
	SpanSeal.seal,
);
