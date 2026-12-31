/**
 * A document's structure as a value: its heading tree, what each section holds, a shape that stays equal when only prose
 * changes, and the edit that inserts a missing section.
 *
 * @packageDocumentation
 */

// A document's structure as a value: the heading tree, what each section
// holds, and where a missing section would go. A reading of the parsed tree —
// it adds no section rule of its own: boundaries come from
// `rootHeadingBounds`, slugs from `MarkdownDocument.MarkdownDocument.headingSlugs`.

import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { isHtmlBlockUnclosed } from "./internal/blocks/htmlBlock.js";
import { dialectOfDocument } from "./internal/documentDialect.js";
import { phrasingText, walkTree } from "./internal/navigation.js";
import type { Code, HeadingDepth, Root } from "./internal/node.js";
import { Heading, Text } from "./internal/node.js";
import type { Dialect } from "./internal/parsePass.js";
import { ParseOptions, parsePassResult } from "./internal/parsePass.js";
import { rootHeadingBounds } from "./internal/sectionBounds.js";
import type * as MarkdownDocument from "./MarkdownDocument.js";
import * as MarkdownEdit from "./MarkdownEdit.js";
import * as MarkdownStringify from "./MarkdownStringify.js";

/**
 * What a section holds, as flags: each is `true` when at least one such node
 * sits in the section's own content.
 *
 * @remarks
 * Own content is the blocks between the section's heading and the next
 * root-level heading, so a subsection's content never counts for its parent.
 * The heading itself does not count either. A node nested in a list item or a
 * block quote counts.
 *
 * @public
 */
export interface Content {
	/** A numbered list. */
	readonly orderedList: boolean;
	/** A bulleted list, task lists included. */
	readonly unorderedList: boolean;
	/** A GFM table. */
	readonly table: boolean;
	/** A fenced code block. Indented code does not count. */
	readonly codeFence: boolean;
	/** A link: inline, reference or autolink. Images and link definitions do not count. */
	readonly link: boolean;
	/**
	 * Nothing that shows when the document is rendered: no blocks at all, or
	 * only link definitions and HTML comments.
	 */
	readonly empty: boolean;
}

/**
 * How many of each {@link MarkdownOutline.Content} node a section's own content holds.
 *
 * @public
 */
export interface Counts {
	readonly orderedLists: number;
	readonly unorderedLists: number;
	readonly tables: number;
	readonly codeFences: number;
	readonly links: number;
}

/**
 * What precedes the first root-level heading, after any frontmatter.
 *
 * @public
 */
export interface Preamble {
	/** From the end of the frontmatter, or the start of the document, to the first heading or the end. */
	readonly contentRange: MarkdownEdit.Range;
	readonly content: Content;
	readonly counts: Counts;
}

/**
 * One section of a {@link MarkdownOutline.MarkdownOutline}: a root-level heading, what its own
 * content holds and its subsections.
 *
 * @public
 */
export interface Section {
	readonly depth: HeadingDepth;
	/**
	 * The heading's plain text, exactly `MarkdownDocument.Heading.text` and
	 * `MarkdownDocument.plainText`: markup is dropped, escapes and character
	 * references are decoded, an image gives its `alt` and a hard break is a
	 * space. Nothing else is normalized: case stays, and a line ending inside
	 * a setext heading stays. To find a section, compare `slug`.
	 */
	readonly text: string;
	/** The heading's unique anchor slug, the one `MarkdownDocument.MarkdownDocument.headingSlugs` gives it. */
	readonly slug: string;
	/** The whole section: heading, own content and subsections. */
	readonly range: MarkdownEdit.Range;
	/** The heading alone. */
	readonly headingRange: MarkdownEdit.Range;
	/** The section without its heading, subsections included, as `MarkdownDocument.Section.bodyRange`. */
	readonly bodyRange: MarkdownEdit.Range;
	/** The section's own content: from the heading's end to the next root-level heading of any depth. */
	readonly contentRange: MarkdownEdit.Range;
	readonly content: Content;
	readonly counts: Counts;
	/** The subsections, in document order. */
	readonly children: ReadonlyArray<Section>;
}

/**
 * One section of an {@link MarkdownOutline.Shape}: an {@link MarkdownOutline.Section} without its
 * ranges and counts.
 *
 * @public
 */
export interface SectionShape {
	readonly depth: HeadingDepth;
	readonly text: string;
	readonly slug: string;
	readonly content: Content;
	readonly children: ReadonlyArray<SectionShape>;
}

/**
 * A document's structure with nothing in it that moves when only prose
 * changes: plain data, compared with `Equal.equals`.
 *
 * @remarks
 * It holds no range and no count. A rule such as "at least two links" depends
 * on {@link MarkdownOutline.Section.counts}, so it must read the outline, not the shape.
 *
 * @public
 */
export interface Shape {
	readonly preamble: Content;
	readonly sections: ReadonlyArray<SectionShape>;
}

/**
 * Where {@link MarkdownOutline.MarkdownOutline.insertSectionResult} puts a section: after the section
 * with a slug, before it, or at the end of the document.
 *
 * @public
 */
export type Place = "end" | { readonly after: string } | { readonly before: string };

/**
 * The section {@link MarkdownOutline.MarkdownOutline.insertSectionResult} inserts.
 *
 * @public
 */
export interface Insertion {
	/** The heading's text. It is plain text: markdown syntax in it is escaped. */
	readonly heading: string;
	readonly depth: HeadingDepth;
	readonly at: Place;
	/** Markdown to put under the heading, inserted as written. */
	readonly body?: string;
}

/**
 * Why {@link MarkdownOutline.MarkdownOutline.insertSectionResult} has no edit.
 *
 * - `"section-not-found"`: no section has the slug that `at` names.
 * - `"takes-over-section"`: a section of that depth there would become the
 *   parent of sections that already have one.
 * - `"unclosed-html-block"`: the section goes last and the document ends inside
 *   an HTML block that never closes, such as an unfinished comment.
 * - `"continues-definition"`: the section goes before a setext heading that sits
 *   directly under a link definition, and whose first line would open another
 *   block after a blank line. The line is text only where it is: `2. Setup` would
 *   open a list there, and a `> Setup` indented by four or more spaces would open
 *   indented code, or a block quote once that indentation is removed.
 *
 * @public
 */
export const InsertionReason = Schema.Literals([
	"section-not-found",
	"takes-over-section",
	"unclosed-html-block",
	"continues-definition",
]);
/** @public */
export type InsertionReason = typeof InsertionReason.Type;

/**
 * Fails {@link MarkdownOutline.MarkdownOutline.insertSectionResult} when the section has no place.
 *
 * @public
 */
export class OutlineInsertionError extends Schema.TaggedError<OutlineInsertionError>()("OutlineInsertionError", {
	reason: InsertionReason,
	/** The heading that was to be inserted. */
	heading: Schema.String,
	/** The slug `at` named; absent for `"end"`. */
	slug: Schema.optionalKey(Schema.String),
}) {
	override get message(): string {
		const why = {
			"section-not-found": `no section has the slug "${this.slug}"`,
			"takes-over-section": `before "${this.slug}" it would become the parent of sections that already have one`,
			"unclosed-html-block": "the document ends inside an unclosed HTML block",
			"continues-definition":
				"the heading it goes before is one only as a continuation of a link definition's paragraph",
		}[this.reason];
		return `Cannot insert the section "${this.heading}": ${why}`;
	}
}

/** A root-level heading's facts in document order, which is what placement searches. */
interface FlatSection {
	readonly depth: HeadingDepth;
	readonly slug: string;
	/** The heading's index in `root.children`. */
	readonly index: number;
}

type RootBlock = Root["children"][number];

/** Whether an HTML block is nothing but comments. An unclosed one runs to the block's end. */
const isCommentOnly = (html: string): boolean => {
	let at = 0;
	for (;;) {
		while (at < html.length && /\s/.test(html[at] ?? "")) at += 1;
		if (at >= html.length) return true;
		if (!html.startsWith("<!--", at)) return false;
		// `<!-->` is a complete comment, so the close may overlap the open.
		const close = html.indexOf("-->", at + 2);
		if (close === -1) return true;
		at = close + 3;
	}
};

const isInvisible = (block: RootBlock): boolean =>
	block.type === "frontmatter" ||
	block.type === "mdxjsEsm" ||
	block.type === "definition" ||
	(block.type === "html" && isCommentOnly(block.value));

const summarize = (blocks: ReadonlyArray<RootBlock>): { readonly content: Content; readonly counts: Counts } => {
	let orderedLists = 0;
	let unorderedLists = 0;
	let tables = 0;
	let codeFences = 0;
	let links = 0;
	for (const block of blocks) {
		walkTree(block, 1, (node) => {
			switch (node.type) {
				case "list":
					if (node.ordered === true) orderedLists += 1;
					else unorderedLists += 1;
					break;
				case "table":
					tables += 1;
					break;
				case "code":
					if (node.fenceChar !== undefined) codeFences += 1;
					break;
				case "link":
				case "linkReference":
					links += 1;
					break;
				default:
					break;
			}
		});
	}
	return {
		content: {
			orderedList: orderedLists > 0,
			unorderedList: unorderedLists > 0,
			table: tables > 0,
			codeFence: codeFences > 0,
			link: links > 0,
			empty: blocks.every(isInvisible),
		},
		counts: { orderedLists, unorderedLists, tables, codeFences, links },
	};
};

const rangeBetween = (start: number, end: number): MarkdownEdit.Range =>
	MarkdownEdit.Range.make({ offset: start, length: Math.max(0, end - start) });

const shapeOf = (section: Section): SectionShape => ({
	depth: section.depth,
	text: section.text,
	slug: section.slug,
	content: section.content,
	children: section.children.map(shapeOf),
});

/** The document's own line ending: its first one, or `\n` when it has none. */
const lineEndingOf = (source: string): string => /\r\n|\n|\r/.exec(source)?.[0] ?? "\n";

/** The offset at which the line holding `offset` starts, not before `floor`. */
const lineStartOf = (source: string, offset: number, floor: number): number => {
	let at = offset;
	while (at > floor && source[at - 1] !== "\n" && source[at - 1] !== "\r") at -= 1;
	return at;
};

/** Whether `source` is one heading and nothing else when it opens a document of that dialect. */
const isHeadingAlone = (source: string, dialect: Dialect): boolean => {
	const parsed = parsePassResult(source, ParseOptions.make({ dialect }));
	if (Result.isFailure(parsed)) return false;
	const { children } = parsed.success.root;
	return children.length === 1 && children[0]?.type === "heading";
};

/**
 * The offset in front of the root-level heading `blocks[index]` where a section can go, or `undefined` for none.
 *
 * The section ends in a blank line, so what follows it has to start the same block after one. A heading's line does,
 * except in a setext heading directly under a link definition: there it continues the definition's paragraph and can only
 * be text, while after a blank line the same line can open another block of the document's dialect. Behind its
 * indentation the line can no longer be indented code, and the indentation left in front is a blank line. Nothing
 * inserted turns any other block back into text.
 */
const insertionPointOf = (
	document: MarkdownDocument.MarkdownDocument,
	index: number,
	floor: number,
): number | undefined => {
	const { source } = document;
	const blocks = document.root.children;
	const heading = blocks[index];
	if (heading === undefined) return source.length;
	const { start, end } = heading.position;
	const line = lineStartOf(source, start.offset, floor);
	if (blocks[index - 1]?.type !== "definition") return line;
	// Nothing to pad means that a blank line is there already, so the heading continues nothing.
	if (paddingAfter(source.slice(floor, line), "\n") === "") return line;
	const dialect = dialectOfDocument(document);
	if (isHeadingAlone(source.slice(line, end.offset), dialect)) return line;
	const text = line + (/^[ \t]*/.exec(source.slice(line, end.offset))?.[0].length ?? 0);
	return isHeadingAlone(source.slice(text, end.offset), dialect) ? text : undefined;
};

/** The line endings needed after `before` so that the next line follows a blank one, or opens the text. */
const paddingAfter = (before: string, lineEnding: string): string => {
	if (before === "") return "";
	const ended = /[\r\n]/.test(before[before.length - 1] ?? "");
	const end = ended ? before.length - (before.endsWith("\r\n") ? 2 : 1) : before.length;
	const blank = /^[ \t]*$/.test(before.slice(lineStartOf(before, end, 0), end));
	if (blank) return ended ? "" : lineEnding;
	return ended ? lineEnding : lineEnding + lineEnding;
};

/** The fence that would close `code`, or `undefined` when its source already ends with one. */
const missingFence = (code: Code, source: string): string | undefined => {
	if (code.fenceChar === undefined) return undefined;
	const length = code.fenceLength ?? 3;
	const { start, end } = code.position;
	const last = source.slice(lineStartOf(source, end.offset, start.offset), end.offset);
	const closed =
		lineStartOf(source, end.offset, start.offset) > start.offset &&
		/^ {0,3}(`+|~+)[ \t]*$/.exec(last)?.[1]?.startsWith(code.fenceChar.repeat(length)) === true;
	return closed ? undefined : code.fenceChar.repeat(length);
};

/** What an outline is made of. */
interface Parts {
	readonly document: MarkdownDocument.MarkdownDocument;
	readonly sections: ReadonlyArray<Section>;
	readonly preamble: Preamble;
	readonly flat: ReadonlyArray<FlatSection>;
}

// Assigned in the class body, which alone can reach the private constructor.
let makeOutline: (parts: Parts) => MarkdownOutline;

/**
 * The structure of one parsed document: its heading tree, what each section
 * holds, and where a missing section would go.
 *
 * @remarks
 * Sections follow root-level headings only, as `MarkdownDocument.MarkdownDocument.sections`
 * does: a heading inside a block quote or a list item opens no section. A
 * heading nests under the nearest earlier heading that is shallower, so an h3
 * straight after an h1 is the h1's child, and a document may open with any
 * depth.
 *
 * `sections` and `preamble` carry source ranges and counts, for diagnostics.
 * `shape` carries neither, so it stays equal across an edit that only changes
 * prose or moves offsets. Compare shapes to skip work, but read ranges and
 * build edits from the outline of the current text. An outline belongs to the
 * document it was made from: one kept because its shape compared equal has
 * ranges, and an `insertSectionResult`, that point into the old text.
 *
 * @example
 * ```ts
 * import { MarkdownDocument, MarkdownOutline } from "@effected/markdown";
 * import { Equal, Result } from "effect";
 *
 * const outlineOf = (source: string) =>
 *   MarkdownOutline.fromDocument(Result.getOrThrow(MarkdownDocument.parseResult(source)));
 *
 * const before = outlineOf("# Deploy\n\n## Steps\n\n1. Build\n");
 * const after = outlineOf("# Deploy\n\n## Steps\n\n1. Build the image first\n");
 * console.log(before.sections[0]?.children[0]?.content.orderedList); // => true
 * console.log(Equal.equals(before.shape, after.shape)); // => true
 * ```
 *
 * @public
 */
export class MarkdownOutline {
	/** The top-level sections, each holding its subsections. */
	readonly sections: ReadonlyArray<Section>;
	/** What precedes the first heading. */
	readonly preamble: Preamble;
	/** The outline without ranges and counts, for comparison with `Equal.equals`. */
	readonly shape: Shape;

	readonly #document: MarkdownDocument.MarkdownDocument;
	readonly #flat: ReadonlyArray<FlatSection>;

	static {
		makeOutline = (parts) => new MarkdownOutline(parts);
	}

	private constructor(options: Parts) {
		this.sections = options.sections;
		this.preamble = options.preamble;
		this.shape = { preamble: options.preamble.content, sections: options.sections.map(shapeOf) };
		this.#document = options.document;
		this.#flat = options.flat;
	}

	/**
	 * The edit that inserts a section, leaving every other section as it was.
	 *
	 * @remarks
	 * The section goes as close to `at` as it can without taking over a section
	 * that is already there:
	 *
	 * - `{ after: slug }` puts it after that section and its subsections. With a
	 *   deeper `depth` it becomes the section's last child. With a shallower one
	 *   it moves past the sections that would otherwise become its children.
	 * - `{ before: slug }` puts it before that section's heading. With a
	 *   shallower `depth` it goes before the nearest earlier section of that
	 *   depth, which is the section's parent or another one it sits in: in
	 *   `# A`, `## B`, `### C`, an h2 before `c` goes before `## B` and an h1
	 *   before `# A`. With none of that depth there, as for an h2 before `c` in
	 *   `# A`, `### C`, it fails `"takes-over-section"`.
	 * - `"end"` puts it at the end of the document.
	 *
	 * A setext heading directly under a link definition can have a first line that
	 * is text only there. One indented like code loses its indentation to the
	 * blank line above it, and stays the same heading. For one that would open any
	 * other block, such as a list or raw HTML, there is no place before it, and the
	 * insertion fails `"continues-definition"`. What a line opens is judged in the
	 * dialect the document was parsed with. A document that did not come from a
	 * parse, one built by `make` or decoded from its encoded form, is judged as
	 * `gfm`.
	 *
	 * The edit uses the document's line endings and surrounds the section with
	 * blank lines. A document with no final line ending still has none after it.
	 * When the document ends inside an unclosed code fence and the section goes
	 * last, the edit closes the fence first.
	 *
	 * The failure's `reason` says why there is no such place.
	 *
	 * The new heading can take a slug an existing heading had. Inserting `Usage`
	 * before another `Usage` renames that one's slug to `usage-1`. Markdown in
	 * `body` is not checked, so headings in it add sections of their own.
	 *
	 * @example
	 * ```ts
	 * import { MarkdownDocument, MarkdownEdit, MarkdownOutline } from "@effected/markdown";
	 * import { Result } from "effect";
	 *
	 * const source = "# Deploy\n\n## Trigger\n\nA tag.\n\n## End state\n\nLive.\n";
	 * const outline = MarkdownOutline.fromDocument(Result.getOrThrow(MarkdownDocument.parseResult(source)));
	 * const edit = outline.insertSectionResult({ heading: "Steps", depth: 2, at: { after: "trigger" } });
	 * console.log(Result.getOrThrow(Result.map(edit, (found) => MarkdownEdit.applyAll(source, [found]))));
	 * // => "# Deploy\n\n## Trigger\n\nA tag.\n\n## Steps\n\n## End state\n\nLive.\n"
	 * ```
	 *
	 * @param insertion - The heading, its depth, its place and an optional body.
	 * @returns The edit against the outlined document's source, or why there is none.
	 */
	insertSectionResult(insertion: Insertion): Result.Result<MarkdownEdit.MarkdownEdit, OutlineInsertionError> {
		const { source, root, bom } = this.#document;
		const { at } = insertion;
		const fail = (reason: InsertionReason) =>
			Result.fail(
				new OutlineInsertionError({
					reason,
					heading: insertion.heading,
					...(at === "end" ? {} : { slug: "after" in at ? at.after : at.before }),
				}),
			);
		const boundary = this.#boundary(at, insertion.depth);
		if (typeof boundary === "string") return fail(boundary);

		const floor = bom === true ? 1 : 0;
		const lineEnding = lineEndingOf(source);
		const heading = Heading.make({
			depth: insertion.depth,
			children: [Text.make({ value: insertion.heading.replace(/\s+/g, " ").trim() })],
		});
		// Cannot fail: the node is one heading over one text, built just above.
		const headingLine = Result.getOrThrow(MarkdownStringify.stringifyResult(heading));
		const body = (insertion.body ?? "").replace(/^(?:[ \t]*[\r\n])+/, "").trimEnd();
		const section = headingLine.trimEnd() + (body === "" ? "" : lineEnding + lineEnding + body);

		if (boundary < this.#flat.length) {
			const index = this.#flat[boundary]?.index ?? root.children.length;
			const offset = insertionPointOf(this.#document, index, floor);
			if (offset === undefined) return fail("continues-definition");
			const padding = paddingAfter(source.slice(floor, offset), lineEnding);
			return Result.succeed(
				MarkdownEdit.MarkdownEdit.make({ offset, length: 0, content: padding + section + lineEnding + lineEnding }),
			);
		}

		let closing = "";
		const last = root.children[root.children.length - 1];
		if (last?.type === "html" && isHtmlBlockUnclosed(last.value)) return fail("unclosed-html-block");
		if (last?.type === "code") {
			const fence = missingFence(last, source);
			if (fence !== undefined) closing = (/[\r\n]$/.test(source) ? "" : lineEnding) + fence + lineEnding;
		}
		const before = source.slice(floor) + closing;
		const final = source.length === floor || /[\r\n]$/.test(source) ? lineEnding : "";
		return Result.succeed(
			MarkdownEdit.MarkdownEdit.make({
				offset: source.length,
				length: 0,
				content: closing + paddingAfter(before, lineEnding) + section + final,
			}),
		);
	}

	/**
	 * The index of the heading the new section goes before, the heading count
	 * for the end of the document, or why there is no place.
	 */
	#boundary(at: Place, depth: HeadingDepth): number | InsertionReason {
		const flat = this.#flat;
		if (at === "end") return flat.length;
		const slug = "after" in at ? at.after : at.before;
		const target = flat.findIndex((section) => section.slug === slug);
		const found = flat[target];
		if (found === undefined) return "section-not-found";
		if ("after" in at) {
			const ceiling = Math.min(found.depth, depth);
			const next = flat.findIndex((section, index) => index > target && section.depth <= ceiling);
			return next === -1 ? flat.length : next;
		}
		for (let index = target; index >= 0; index -= 1) {
			const earlier = flat[index]?.depth ?? 0;
			if (index === target ? earlier <= depth : earlier === depth) return index;
			// Past a shallower section the new one would leave the parent it was placed in.
			if (earlier < depth) break;
		}
		return "takes-over-section";
	}
}

/**
 * The outline of a parsed document. Pure and synchronous.
 *
 * @param document - The document to read.
 * @returns Its outline.
 *
 * @public
 */
export function fromDocument(document: MarkdownDocument.MarkdownDocument): MarkdownOutline {
	const { source, root } = document;
	const blocks = root.children;
	const slugs = new Map(document.headings.map(({ node }, index) => [node, index]));
	const headingSlugs = document.headingSlugs;
	const bounds = rootHeadingBounds(blocks);
	const startOf = (index: number): number => blocks[index]?.position.start.offset ?? source.length;

	const sections: Array<Section> = [];
	const flat: Array<FlatSection> = [];
	// The headings that can still take children, shallowest first.
	const open: Array<{ readonly depth: HeadingDepth; readonly children: Array<Section> }> = [];
	for (const [position, { heading, index, end }] of bounds.entries()) {
		const next = bounds[position + 1]?.index ?? blocks.length;
		const start = heading.position.start.offset;
		const headingEnd = heading.position.end.offset;
		const slug = headingSlugs[slugs.get(heading) ?? -1] ?? "";
		const children: Array<Section> = [];
		while ((open[open.length - 1]?.depth ?? 0) >= heading.depth) open.pop();
		(open[open.length - 1]?.children ?? sections).push({
			depth: heading.depth,
			text: phrasingText(heading.children),
			slug,
			range: rangeBetween(start, startOf(end)),
			headingRange: rangeBetween(start, headingEnd),
			bodyRange: rangeBetween(headingEnd, startOf(end)),
			contentRange: rangeBetween(headingEnd, startOf(next)),
			...summarize(blocks.slice(index + 1, next)),
			children,
		});
		open.push({ depth: heading.depth, children });
		flat.push({ depth: heading.depth, slug, index });
	}

	const first = bounds[0]?.index ?? blocks.length;
	const preambleStart = Option.match(document.frontmatter, {
		onNone: () => (document.bom === true ? 1 : 0),
		onSome: (frontmatter) => frontmatter.position.end.offset,
	});
	return makeOutline({
		document,
		sections,
		preamble: {
			contentRange: rangeBetween(preambleStart, startOf(first)),
			...summarize(blocks.slice(0, first)),
		},
		flat,
	});
}
