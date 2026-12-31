/**
 * A document read as prose: its paragraphs of running text, their sentences and words, and the way back from an offset
 * in that text to the source.
 *
 * @packageDocumentation
 */

// A document read as prose: its blocks of running text, the sentences in each,
// and the way back from an offset in the extracted text to the source.

import { imageDescriptionOf } from "./internal/imageDescriptions.js";
import type { Heading, MarkdownNode, Paragraph as ParagraphNode, PhrasingContent, TableCell } from "./internal/node.js";
import type { SentenceHints } from "./internal/sentences.js";
import { sentenceBounds } from "./internal/sentences.js";
import type { CharacterSource } from "./internal/textSources.js";
import { characterSource } from "./internal/textSources.js";
import { wordBounds } from "./internal/words.js";
import type * as MarkdownDocument from "./MarkdownDocument.js";
import * as MarkdownEdit from "./MarkdownEdit.js";
import type * as MarkdownFormat from "./MarkdownFormat.js";

/**
 * A kind of content {@link MarkdownProse.fromDocument} can leave out.
 *
 * - `"blockquote"`, `"footnoteDefinition"`, `"heading"`, `"list"`, `"table"`:
 *   the block and everything in it.
 * - `"inlineCode"`: code spans.
 * - `"image"`: the text between an image's brackets.
 *
 * @public
 */
export type Skip = "blockquote" | "footnoteDefinition" | "heading" | "image" | "inlineCode" | "list" | "table";

/**
 * A block that holds a {@link MarkdownProse.Paragraph}.
 *
 * @public
 */
export type Container = "blockquote" | "footnoteDefinition" | "orderedListItem" | "unorderedListItem";

/**
 * What a {@link MarkdownProse.Paragraph} came from. A paragraph inside a container has
 * the kind of the nearest one; one at the top level is a `"paragraph"`.
 *
 * @public
 */
export type Kind = Container | "heading" | "paragraph" | "tableCell";

/**
 * Options for {@link MarkdownProse.fromDocument}.
 *
 * @public
 */
export interface Options {
	/** The kinds to leave out. Defaults to none. */
	readonly skip?: ReadonlyArray<Skip>;
	/**
	 * Which words written in lower case may open a sentence, such as `"npm"`. A
	 * sentence that opens with any other joins the sentence before it.
	 *
	 * @remarks
	 * A list is matched case included, against the whole word or the part of it
	 * before a `/`, `#`, `@`, `.`, `:` or `+`: `"npm"` covers `npm's` and
	 * `npm/cli`, not `npm-check`.
	 *
	 * A function gets the whole word, such as `savvy-web/systems#657`, without
	 * the punctuation that ends it. Use one for a rule rather than a list:
	 * `(word) => /[\d/#]/.test(word)`.
	 */
	readonly names?: ReadonlyArray<string> | ((word: string) => boolean);
}

/**
 * One sentence of a {@link MarkdownProse.Paragraph}.
 *
 * @public
 */
export interface Sentence {
	/** The sentence's plain text, with no surrounding space. */
	readonly text: string;
	/** Where the sentence starts in {@link MarkdownProse.Paragraph.text}. */
	readonly start: number;
	/**
	 * The sentence's source range: from its first character of text to just past
	 * its last, with the markup between them.
	 *
	 * @remarks
	 * Markup that opens before the first character is outside it: the range of
	 * `**Bold** start.` begins at `Bold`. It fits a diagnostic. An edit that
	 * replaces it would leave the opening `**` behind.
	 */
	readonly range: MarkdownEdit.Range;
}

/**
 * One word of a {@link MarkdownProse.Paragraph}. It is a span of the text, so it can be
 * passed to {@link MarkdownProse.Paragraph.sourceRange} and
 * {@link MarkdownProse.Paragraph.isVerbatim}.
 *
 * @public
 */
export interface Word {
	/** Where the word starts in {@link MarkdownProse.Paragraph.text}. */
	readonly offset: number;
	/** The word's length in the text. */
	readonly length: number;
	/** Whether the word is a code span, or has one in it. */
	readonly code: boolean;
}

/** A stretch of a paragraph's text with one way back to the source. */
interface Piece {
	readonly at: number;
	readonly source: (index: number) => CharacterSource;
	/** Its text is also what its link points to: `[label]`, `[label][]` or an autolink. */
	readonly target: boolean;
}

interface ParagraphInput {
	readonly source: string;
	readonly kind: Kind;
	readonly within: ReadonlyArray<Container>;
	readonly node: Heading | ParagraphNode | TableCell;
	readonly text: string;
	readonly pieces: ReadonlyArray<Piece>;
	readonly codeSpans: ReadonlyArray<MarkdownFormat.RangeLike>;
	readonly hints: SentenceHints;
}

// Assigned in the class body, which alone can reach the private constructor.
let makeParagraph: (input: ParagraphInput) => Paragraph;

/**
 * One block of running text: a paragraph, a heading or a table cell.
 *
 * Instances come from {@link MarkdownProse.fromDocument}.
 *
 * @public
 */
export class Paragraph {
	readonly kind: Kind;
	/** Every container the text sits in, outermost first. */
	readonly within: ReadonlyArray<Container>;
	/** The node the text came from. */
	readonly node: Heading | ParagraphNode | TableCell;
	/**
	 * The plain text. A line ending in the source is a space here, as a hard
	 * break is.
	 */
	readonly text: string;
	/** The node's source range. */
	readonly range: MarkdownEdit.Range;
	/**
	 * The code spans in {@link MarkdownProse.Paragraph.text}, in order: offsets into the
	 * text, not the source. Empty when `skip` leaves code out.
	 *
	 * @remarks
	 * With them one view serves a rule that counts words, which needs the code,
	 * and a rule that bans words, which has to ignore it.
	 */
	readonly codeSpans: ReadonlyArray<MarkdownFormat.RangeLike>;
	/** The sentences with at least one letter or digit, in order. */
	readonly sentences: ReadonlyArray<Sentence>;

	readonly #pieces: ReadonlyArray<Piece>;
	readonly #source: string;

	static {
		makeParagraph = (input) => new Paragraph(input);
	}

	private constructor(options: ParagraphInput) {
		this.kind = options.kind;
		this.within = options.within;
		this.node = options.node;
		this.text = options.text;
		this.codeSpans = options.codeSpans;
		this.#pieces = options.pieces;
		this.#source = options.source;
		const { start, end } = options.node.position;
		this.range = MarkdownEdit.Range.make({ offset: start.offset, length: end.offset - start.offset });
		this.sentences = sentenceBounds(options.text, options.hints).map((bounds) => ({
			text: options.text.slice(bounds.start, bounds.end),
			start: bounds.start,
			range: this.sourceRange({ offset: bounds.start, length: bounds.end - bounds.start }),
		}));
	}

	/**
	 * The source offset of the character at `offset` in {@link MarkdownProse.Paragraph.text}.
	 *
	 * @remarks
	 * Never decreases as `offset` grows. A character written as an escape or a
	 * character reference gives the offset where that starts. The text's length
	 * gives the offset just past its last character. For the end of a match use
	 * {@link MarkdownProse.Paragraph.sourceRange}: the offset after a match's last
	 * character can lie past a closing `**` or a link's URL.
	 *
	 * @param offset - An offset into the text, clamped to it.
	 * @returns The offset into the document's source.
	 */
	toSource(offset: number): number {
		if (this.text.length === 0) return this.range.offset;
		const index = Math.max(0, Math.trunc(offset) || 0);
		return index >= this.text.length ? this.#sourceOf(this.text.length - 1).end : this.#sourceOf(index).start;
	}

	/**
	 * The source range of a span of {@link MarkdownProse.Paragraph.text}: from its first
	 * character to just past its last.
	 *
	 * @remarks
	 * The range covers whatever markup lies between the two, and none outside
	 * them, so a match inside a link's text stays inside it. For a match in a
	 * sentence, add {@link MarkdownProse.Sentence.start} to the offset.
	 *
	 * @param span - An `offset` and `length` in the text, clamped to it.
	 * @returns The range in the document's source.
	 */
	sourceRange(span: MarkdownFormat.RangeLike): MarkdownEdit.Range {
		const from = Math.min(Math.max(0, span.offset), this.text.length);
		const to = Math.min(Math.max(from, span.offset + span.length), this.text.length);
		const start = this.toSource(from);
		const end = to > from ? this.#sourceOf(to - 1).end : start;
		return MarkdownEdit.Range.make({ offset: start, length: Math.max(0, end - start) });
	}

	/**
	 * Whether the source spells a span of {@link MarkdownProse.Paragraph.text} exactly as
	 * the text does, and nothing else depends on it. An edit that replaces the
	 * span's {@link MarkdownProse.Paragraph.sourceRange} then removes the span's text and
	 * no markup.
	 *
	 * @remarks
	 * It is `false` for a span that
	 *
	 * - has markup between its characters, or an escape or a character reference
	 *   for one of them;
	 * - crosses a line ending, which is a space in the text, with any `>` or
	 *   indentation that follows it;
	 * - crosses something left out, such as HTML or skipped code;
	 * - touches text that is also the target of its link: an autolink, or the
	 *   label of `[label]` or `[label][]`. New text there breaks the link;
	 * - is empty, or is not wholly inside the text. Unlike `sourceRange` this
	 *   method clamps nothing.
	 *
	 * Text inside a code span can be verbatim. {@link MarkdownProse.Paragraph.codeSpans}
	 * and {@link MarkdownProse.Paragraph.words} tell which text is code. The answer is
	 * about the text that goes, not the text that comes: a replacement with a `*`
	 * in it can be markup of its own.
	 *
	 * @param span - An `offset` and `length` in the text.
	 * @returns Whether the span can be replaced as plain text.
	 */
	isVerbatim(span: MarkdownFormat.RangeLike): boolean {
		const { offset, length } = span;
		const end = offset + length;
		if (!Number.isInteger(offset) || !Number.isInteger(length)) return false;
		if (offset < 0 || length <= 0 || end > this.text.length) return false;
		const range = this.sourceRange(span);
		if (range.length !== length || !this.#source.startsWith(this.text.slice(offset, end), range.offset)) return false;
		for (let index = this.#pieceAt(offset); (this.#pieces[index]?.at ?? end) < end; index += 1) {
			if (this.#pieces[index]?.target) return false;
		}
		return true;
	}

	/**
	 * The words of {@link MarkdownProse.Paragraph.text}, in order, read afresh on each
	 * call.
	 *
	 * @remarks
	 * A word is a run of letters, combining marks, digits and underscores with at
	 * least one letter or digit.
	 *
	 * - One mark between two such runs joins them: an apostrophe (`don't`,
	 *   `npm's`), a hyphen (`well-known`) or any of `. / # @ : + &`
	 *   (`3.5`, `foo.md`, `and/or`, `savvy-web/systems#657`, `R&D`). A comma joins
	 *   digits only (`1,000`), and a soft hyphen or a zero-width joiner or
	 *   non-joiner joins as well.
	 * - Any other mark, or two in a row, separates: `a--b` and `1–3` are two words
	 *   each.
	 * - Punctuation at either end is outside the word: `(e.g.)` gives `e.g`,
	 *   `50%` gives `50` and `C++` gives `C`.
	 * - A URL with a `://` is one word, to its last letter, digit or underscore.
	 * - A code span counts as letters, whatever is in it. It is one word together
	 *   with what is joined to it, with `code` set: the code `Foo` followed by `s`
	 *   is one word, and so is `non-` followed by the code `null`.
	 * - A dash, a symbol or an emoji on its own is no word.
	 *
	 * The rules hold for any script that puts spaces between words. An unbroken
	 * run of Chinese, Japanese, Thai or another script that does not is one word.
	 *
	 * For the words of one sentence, take those from {@link MarkdownProse.Sentence.start}
	 * up to its end. A word with a letter or digit never spans two sentences.
	 *
	 * @returns Each word's offset and length in the text.
	 */
	words(): ReadonlyArray<Word> {
		return wordBounds(this.text, this.codeSpans);
	}

	/** The index of the piece that holds the character at `index`. */
	#pieceAt(index: number): number {
		const pieces = this.#pieces;
		let low = 0;
		let high = pieces.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >>> 1;
			if ((pieces[middle]?.at ?? 0) <= index) low = middle;
			else high = middle - 1;
		}
		return low;
	}

	#sourceOf(index: number): CharacterSource {
		const piece = this.#pieces[this.#pieceAt(index)];
		return piece === undefined ? { start: this.range.offset, end: this.range.offset } : piece.source(index - piece.at);
	}
}

const rangeOfNode = (node: MarkdownNode): CharacterSource => ({
	start: node.position.start.offset,
	end: node.position.end.offset,
});

/** What a document, a container or a list item holds. */
type Block = MarkdownDocument.MarkdownDocument["root"]["children"][number];

/** Accumulates one paragraph's text with its way back to the source. */
class TextBuilder {
	text = "";
	readonly pieces: Array<Piece> = [];
	readonly code = { opens: new Set<number>(), spans: new Map<number, number>() };
	/** Something was left out since the last text. */
	private seam = false;
	/** The last thing left out was code. */
	private skippedCode = false;
	/** The end of the last node whose text is also its target. Nodes are added in source order. */
	private targetEnd = 0;
	private inTarget = false;

	constructor(
		private readonly source: string,
		private readonly skip: ReadonlySet<Skip>,
	) {}

	private push(value: string, source: (index: number) => CharacterSource): void {
		// One space at a seam: a skipped span between two spaces would leave both.
		const doubled = this.seam && value.startsWith(" ") && (this.text === "" || this.text.endsWith(" "));
		const from = doubled ? 1 : 0;
		if (value.length > from) {
			if (this.skippedCode) this.code.opens.add(this.text.length + (value[from] === " " ? 1 : 0));
			this.pieces.push({
				at: this.text.length,
				source: from === 0 ? source : (index) => source(index + from),
				target: this.inTarget,
			});
			this.text += value.slice(from);
			this.seam = false;
			this.skippedCode = false;
		}
	}

	/** Iterative: an image's description nests past the depth the parser caps the tree at. */
	add(content: ReadonlyArray<PhrasingContent>): void {
		const pending = [...content].reverse();
		const enter = (nodes: ReadonlyArray<PhrasingContent>): void => {
			for (let index = nodes.length - 1; index >= 0; index -= 1) pending.push(nodes[index] as PhrasingContent);
		};
		for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
			this.addNode(node, enter);
		}
	}

	/** Whether new text in `node` would change what it points to: `[label]`, `[label][]`, `<url>`, a bare URL. */
	private isTarget(node: PhrasingContent): boolean {
		if (node.type === "link") return this.source[node.position.start.offset] !== "[";
		return (node.type === "linkReference" || node.type === "imageReference") && node.referenceType !== "full";
	}

	private addNode(node: PhrasingContent, enter: (nodes: ReadonlyArray<PhrasingContent>) => void): void {
		const { start, end } = node.position;
		if (this.isTarget(node)) this.targetEnd = Math.max(this.targetEnd, end.offset);
		this.inTarget = start.offset < this.targetEnd;
		switch (node.type) {
			case "text":
				this.push(node.value.replace(/\n/g, " "), (index) => characterSource(node, index));
				break;
			case "inlineCode": {
				if (this.skip.has("inlineCode")) {
					this.seam = true;
					this.skippedCode = true;
					break;
				}
				const start = this.text.length;
				this.code.opens.add(start);
				this.push(node.value, (index) => characterSource(node, index));
				// After the push, which can drop a space at a seam.
				this.code.spans.set(start, this.text.length);
				break;
			}
			case "break":
				this.push(" ", () => rangeOfNode(node));
				break;
			case "html":
				if (/^<br\s*\/?>$/i.test(node.value)) this.push(" ", () => rangeOfNode(node));
				else this.seam = true;
				break;
			case "image":
			case "imageReference": {
				if (this.skip.has("image")) {
					this.seam = true;
					break;
				}
				const description = imageDescriptionOf(node);
				if (description === undefined) this.push(node.alt ?? "", () => rangeOfNode(node));
				else enter(description);
				break;
			}
			case "footnoteReference":
			case "mdxTextExpression":
				this.seam = true;
				break;
			default:
				enter(node.children);
				break;
		}
	}
}

// Assigned in the class body, which alone can reach the private constructor.
let makeProse: (paragraphs: ReadonlyArray<Paragraph>) => MarkdownProse;

/**
 * A document read as prose: its paragraphs, headings, list items and table
 * cells as plain text, split into sentences, each with its source range.
 *
 * @remarks
 * Code blocks, HTML, frontmatter, link definitions and MDX expressions hold no
 * prose and never appear. `skip` leaves out more. A skipped code span or image
 * does not split its sentence: the text closes over it, with one space where
 * there was one on each side. A block with no text left is left out.
 *
 * Sentences are split by rules for English:
 *
 * - A sentence ends at `.`, `!`, `?` or an ellipsis, with any closing quotes or
 *   brackets, when a space or the end of the block follows.
 * - It goes on when the next word starts in lower case, unless that word is
 *   code, follows skipped code or is one that `names` allows.
 * - It goes on after common abbreviations (`e.g.`, `Dr.`, `Fig. 2`), an initial
 *   (`J. Smith`), a dotted acronym (`U.S.`) and a leading number (`1. Install`).
 *   So a sentence that ends in one of these joins the next.
 * - Decimals, versions and file names have no space after the period and split
 *   nothing.
 * - Nothing spans two blocks, and a line break ends no sentence.
 * - A sentence with no letter or digit is left out, such as the `, .` that
 *   skipped code can leave.
 *
 * Other languages are not handled. Text in one that ends sentences with other
 * marks comes back as a single sentence per block.
 *
 * @example
 * ```ts
 * import { MarkdownDocument, MarkdownProse } from "@effected/markdown";
 * import { Result } from "effect";
 *
 * const source = "Use the [build *tool*](./tool.md), e.g. `pnpm`. It is fast.\n";
 * const prose = MarkdownProse.fromDocument(Result.getOrThrow(MarkdownDocument.parseResult(source)));
 * const [paragraph] = prose.paragraphs;
 * console.log(paragraph?.sentences.map((sentence) => sentence.text));
 * // => ["Use the build tool, e.g. pnpm.", "It is fast."]
 *
 * const at = paragraph?.text.indexOf("tool") ?? -1;
 * const range = paragraph?.sourceRange({ offset: at, length: 4 });
 * console.log(source.slice(range?.offset, (range?.offset ?? 0) + (range?.length ?? 0))); // => tool
 * ```
 *
 * @public
 */
export class MarkdownProse {
	/** The blocks of running text, in document order. */
	readonly paragraphs: ReadonlyArray<Paragraph>;

	static {
		makeProse = (paragraphs) => new MarkdownProse(paragraphs);
	}

	private constructor(paragraphs: ReadonlyArray<Paragraph>) {
		this.paragraphs = paragraphs;
	}
}

/**
 * Read a parsed document as prose. Pure and synchronous.
 *
 * @param document - The document to read.
 * @param options - What to leave out.
 * @returns The prose view.
 *
 * @public
 */
export function fromDocument(document: MarkdownDocument.MarkdownDocument, options?: Options): MarkdownProse {
	const skip = new Set(options?.skip);
	const paragraphs: Array<Paragraph> = [];

	const { names } = options ?? {};
	const listed = new Set(typeof names === "function" ? [] : names);
	const mayOpen =
		typeof names === "function"
			? names
			: (word: string): boolean => listed.has(word) || listed.has(/^[^/#@.:+]*/.exec(word)?.[0] ?? "");

	const read = (node: Heading | ParagraphNode | TableCell, within: ReadonlyArray<Container>, kind: Kind): void => {
		const builder = new TextBuilder(document.source, skip);
		builder.add(node.children);
		if (builder.text.trim() === "") return;
		const { text, pieces, code } = builder;
		const codeSpans = Array.from(code.spans, ([offset, end]) => ({ offset, length: end - offset }));
		paragraphs.push(
			makeParagraph({
				source: document.source,
				kind,
				within,
				node,
				text,
				pieces,
				codeSpans,
				hints: { ...code, mayOpen },
			}),
		);
	};

	interface Pending {
		readonly node: Block;
		readonly within: ReadonlyArray<Container>;
	}
	const pending: Array<Pending> = [];
	const enter = (nodes: ReadonlyArray<Block>, within: ReadonlyArray<Container>): void => {
		for (let index = nodes.length - 1; index >= 0; index -= 1) {
			pending.push({ node: nodes[index] as Block, within });
		}
	};
	enter(document.root.children, []);
	for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
		const { node, within } = next;
		switch (node.type) {
			case "paragraph":
				read(node, within, within[within.length - 1] ?? "paragraph");
				break;
			case "heading":
				if (!skip.has("heading")) read(node, within, "heading");
				break;
			case "blockquote":
			case "footnoteDefinition":
				if (!skip.has(node.type)) enter(node.children, [...within, node.type]);
				break;
			case "list": {
				if (skip.has("list")) break;
				const inside = [...within, node.ordered === true ? "orderedListItem" : "unorderedListItem"] as const;
				for (let index = node.children.length - 1; index >= 0; index -= 1) {
					enter(node.children[index]?.children ?? [], inside);
				}
				break;
			}
			case "table":
				if (skip.has("table")) break;
				for (const row of node.children) {
					for (const cell of row.children) read(cell, within, "tableCell");
				}
				break;
			case "mdxJsxFlowElement":
				enter(node.children, within);
				break;
			default:
				break;
		}
	}
	return makeProse(paragraphs);
}
