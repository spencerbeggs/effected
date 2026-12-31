// The container model: flow-level nodes and their container ancestors, and
// each line's text inside the blockquotes, list items and footnote
// definitions the kit places it in, read from raw lines.

import type * as LintContext from "../../LintContext.js";
import type * as MarkdownNode from "../../MarkdownNode.js";
import { perReading } from "./memo.js";

const CONTAINER_TYPES: ReadonlySet<string> = new Set(["blockquote", "listItem", "footnoteDefinition"]);

/** Whether `node` is a container: a blockquote, a list item or a footnote definition. @internal */
export const isContainer = (node: MarkdownNode.MarkdownNode): boolean => CONTAINER_TYPES.has(node.type);

/** The node types a flow-level walk descends into: the root, the containers, and lists. @internal */
export const CONTAINERS: ReadonlySet<string> = new Set(["root", "list", ...CONTAINER_TYPES]);

/**
 * Every flow-level node of one of `types` — a block in the document, a
 * blockquote, a list item or a footnote definition, never inside a
 * paragraph, heading or table, where the same node type is inline.
 * @internal
 */
export const flowNodes = (
	context: LintContext.LintContext,
	types: ReadonlySet<string>,
): Array<MarkdownNode.MarkdownNode> => flowNodesWithAncestors(context, types).map(({ node }) => node);

/**
 * The 0-based column a list item's content starts at: its first child's,
 * when that starts on the item's line; otherwise past a one-character marker
 * and its space.
 * @internal
 */
export const itemContentColumn = (item: MarkdownNode.ListItem): number => {
	const first = item.children[0] as MarkdownNode.MarkdownNode | undefined;
	return first !== undefined && first.position.start.line === item.position.start.line
		? first.position.start.column - 1
		: item.position.start.column + 1;
};

/**
 * One container's step through a line: from 0-based `at`, past the
 * containers outside it, to past this one — a blockquote's marker and its
 * optional space, or a list item's or footnote's indentation (on its first
 * line, its marker). `undefined` when the line is lazy to it: it lacks the
 * marker or the indentation.
 * @internal
 */
export const containerStep = (
	line: string,
	lineNumber: number,
	container: MarkdownNode.MarkdownNode,
	at: number,
): number | undefined => {
	if (container.type === "blockquote") {
		const marker = /^[ \t]{0,3}>[ \t]?/.exec(line.slice(at));
		return marker === null ? undefined : at + marker[0].length;
	}
	const column =
		container.type === "listItem"
			? itemContentColumn(container as MarkdownNode.ListItem)
			: container.position.start.column - 1 + 4;
	if (lineNumber === container.position.start.line) {
		return container.type === "listItem"
			? Math.max(at, column)
			: at + (/^\[\^[^\]]*\]:[ \t]*/.exec(line.slice(at))?.[0].length ?? 0);
	}
	if (line.slice(at, column).trim() !== "") return undefined;
	return Math.min(Math.max(at, column), line.length);
};

// A line's text inside its containers, each one's step taken in turn, with the blockquote markers (and the
// indentation before each) collected as `quotes`. `text` is `undefined` for a lazy line, one that does not carry
// them all; `quotes` then holds the markers it does carry.
const containerParts = (
	line: string,
	lineNumber: number,
	chain: ReadonlyArray<MarkdownNode.MarkdownNode>,
): { readonly text: string | undefined; readonly quotes: string } => {
	let at = 0;
	let quotes = "";
	for (const container of chain) {
		const next = containerStep(line, lineNumber, container, at);
		if (next === undefined) return { text: undefined, quotes };
		if (container.type === "blockquote") quotes += line.slice(at, next);
		at = next;
	}
	return { text: line.slice(at), quotes };
};

// A line's text inside `chain`'s containers; `undefined` for a lazy line.
const contentOf = (
	line: string,
	lineNumber: number,
	chain: ReadonlyArray<MarkdownNode.MarkdownNode>,
): string | undefined => containerParts(line, lineNumber, chain).text;

/**
 * Every blockquote, list item and footnote definition in the document, in
 * document order. Computed once per reading and shared: read-only.
 * @internal
 */
export const containerNodes: (context: LintContext.LintContext) => ReadonlyArray<MarkdownNode.MarkdownNode> =
	perReading((context) => context.document.findAll(isContainer));

// Every line's containers, outermost first, built in one pass over the containers: each is added to the lines it
// spans, in document order, then each line's are sorted by start offset as `containersAt` reads them.
const containersByLine: (context: LintContext.LintContext) => ReadonlyArray<ReadonlyArray<MarkdownNode.MarkdownNode>> =
	perReading((context) => {
		const byLine: Array<Array<MarkdownNode.MarkdownNode>> = [];
		for (const node of containerNodes(context)) {
			for (let line = node.position.start.line; line <= node.position.end.line; line++) {
				const nodes = byLine[line];
				if (nodes === undefined) byLine[line] = [node];
				else nodes.push(node);
			}
		}
		for (const nodes of byLine) nodes?.sort((a, b) => a.position.start.offset - b.position.start.offset);
		return byLine;
	});

/**
 * The containers (blockquotes, list items, footnote definitions) the kit
 * places line `lineNumber` in, outermost first. Indexed once per reading
 * and shared: read-only.
 * @internal
 */
export const containersAt = (
	context: LintContext.LintContext,
	lineNumber: number,
): ReadonlyArray<MarkdownNode.MarkdownNode> => containersByLine(context)[lineNumber] ?? [];

/**
 * markdownlint's `getBlockQuotePrefixText` for one line, from its raw text:
 * the blockquote markers its containers carry on it, with the indentation
 * before each (micromark's `blockQuotePrefix` and `linePrefix` tokens; a
 * list item's or footnote's own indentation is neither), trailing space
 * trimmed.
 * @internal
 */
export const blockQuotePrefixText = (context: LintContext.LintContext, lineNumber: number): string =>
	containerParts(context.lines[lineNumber - 1] ?? "", lineNumber, containersAt(context, lineNumber)).quotes.trimEnd();

/**
 * Line `lineNumber`'s text inside the containers the kit places it in, their
 * markers and indentation removed; `undefined` for a lazy line.
 * @internal
 */
export const contentInContainers = (context: LintContext.LintContext, lineNumber: number): string | undefined =>
	contentOf(context.lines[lineNumber - 1] ?? "", lineNumber, containersAt(context, lineNumber));

/**
 * Whether line `lineNumber` is lazy: it lacks a marker or the indentation
 * of one of the containers the kit places it in.
 * @internal
 */
export const isLazyLine = (context: LintContext.LintContext, lineNumber: number): boolean =>
	contentInContainers(context, lineNumber) === undefined;

/**
 * Every flow-level node of one of `types` with its container ancestors
 * (blockquotes, lists, list items, footnote definitions), outermost first.
 * @internal
 */
export const flowNodesWithAncestors = (
	context: LintContext.LintContext,
	types: ReadonlySet<string>,
): Array<{
	readonly node: MarkdownNode.MarkdownNode;
	readonly ancestors: ReadonlyArray<MarkdownNode.MarkdownNode>;
}> => {
	const found: Array<{
		readonly node: MarkdownNode.MarkdownNode;
		readonly ancestors: ReadonlyArray<MarkdownNode.MarkdownNode>;
	}> = [];
	const visit = (node: MarkdownNode.MarkdownNode, ancestors: ReadonlyArray<MarkdownNode.MarkdownNode>): void => {
		if (types.has(node.type)) found.push({ node, ancestors });
		if (CONTAINERS.has(node.type) && "children" in node) {
			const inner = node.type === "root" ? ancestors : [...ancestors, node];
			for (const child of node.children as ReadonlyArray<MarkdownNode.MarkdownNode>) visit(child, inner);
		}
	};
	visit(context.document.root as MarkdownNode.MarkdownNode, []);
	return found;
};

/** A list item's prefix as micromark's `listItemPrefix` token gives it. @internal */
export interface ListItemPrefix {
	/** The offset of the item's marker. */
	readonly offset: number;
	/** The marker's length: one for a bullet, the digits and the delimiter for an ordered item. */
	readonly marker: number;
	/** The whitespace after the marker that the prefix holds (micromark's `listItemPrefixWhitespace`), in characters. */
	readonly whitespace: number;
}

/**
 * A list item's `listItemPrefix`, read from its line: the marker, then the
 * whitespace after it when text follows on the line. micromark counts that
 * whitespace in columns, a tab to the next multiple of four: up to four
 * columns are all the prefix's, five or more leave it the first character
 * (the rest is indented code). A marker with nothing but blanks after it has
 * no whitespace in its prefix.
 * @internal
 */
export const listItemPrefix = (context: LintContext.LintContext, item: MarkdownNode.ListItem): ListItemPrefix => {
	const offset = item.position.start.offset;
	const lineNumber = item.position.start.line;
	const line = context.lines[lineNumber - 1] ?? "";
	const at = offset - context.mapping.lineStart(lineNumber);
	// A list item starts at its marker, so the match always succeeds; the fallback only keeps the reading total.
	const marker = (/^(?:\d{1,9}[.)]|[-+*])/.exec(line.slice(at))?.[0] ?? "-").length;
	const rest = line.slice(at + marker);
	const spaces = /^[ \t]*/.exec(rest)?.[0] ?? "";
	if (spaces.length === 0 || spaces.length === rest.length) return { offset, marker, whitespace: 0 };
	let column = 0;
	for (const char of line.slice(0, at + marker)) column = char === "\t" ? column + 4 - (column % 4) : column + 1;
	const start = column;
	for (const char of spaces) column = char === "\t" ? column + 4 - (column % 4) : column + 1;
	return { offset, marker, whitespace: column - start <= 4 ? spaces.length : 1 };
};

/**
 * The 0-based column just past the last blockquote marker (and its optional
 * space) that `chain`'s containers (its lists are passed over) carry on line
 * `lineNumber`: micromark's
 * last `blockQuotePrefix` token on that line, as its `endColumn - 1`; 0 when
 * none of them is a blockquote, or the line is lazy to one.
 * @internal
 */
export const blockQuotePrefixEnd = (
	context: LintContext.LintContext,
	lineNumber: number,
	chain: ReadonlyArray<MarkdownNode.MarkdownNode>,
): number => {
	const line = context.lines[lineNumber - 1] ?? "";
	let at = 0;
	let end = 0;
	for (const container of chain) {
		if (!isContainer(container)) continue;
		const next = containerStep(line, lineNumber, container, at);
		if (next === undefined) return end;
		if (container.type === "blockquote") end = next;
		at = next;
	}
	return end;
};

/**
 * The line a node's last content token ends on, as micromark's token for it
 * ends: the last line holding its text, not a line break or the blank lines
 * a block the kit closes late carries (an empty list item, an indented code
 * block). A setext heading ends on its underline.
 * @internal
 */
export const lastContentLine = (node: MarkdownNode.MarkdownNode, lines: ReadonlyArray<string>): number => {
	const children = "children" in node ? (node.children as ReadonlyArray<MarkdownNode.MarkdownNode>) : [];
	const last = children.at(-1);
	if (node.type === "heading" && (node as MarkdownNode.Heading).headingStyle === "setext")
		return node.position.end.line;
	// Into a container's last block only: a paragraph or heading ends where its own source does, past a link whose
	// destination or title wraps onto a later line than its text.
	if (last !== undefined && (node.type === "root" || CONTAINERS.has(node.type))) return lastContentLine(last, lines);
	let line = node.position.end.line;
	if (node.type === "code" && (node as MarkdownNode.Code).fenceChar === undefined) {
		// An indented code block's trailing blank lines are micromark's `lineEndingBlank`, not content.
		while (line > node.position.start.line && (lines[line - 1] ?? "").trim() === "") line--;
	} else if (node.position.end.column === 1 && line > node.position.start.line) {
		line--;
	}
	return line;
};

// Each node's next sibling, read once per reading.
const nextSiblings: (
	context: LintContext.LintContext,
) => ReadonlyMap<MarkdownNode.MarkdownNode, MarkdownNode.MarkdownNode> = perReading((context) => {
	const next = new Map<MarkdownNode.MarkdownNode, MarkdownNode.MarkdownNode>();
	const visit = (node: MarkdownNode.MarkdownNode): void => {
		if (!("children" in node)) return;
		const children = node.children as ReadonlyArray<MarkdownNode.MarkdownNode>;
		children.forEach((child, index) => {
			const sibling = children[index + 1];
			if (sibling !== undefined) next.set(child, sibling);
			visit(child);
		});
	};
	visit(context.document.root as MarkdownNode.MarkdownNode);
	return next;
});

// The blocks whose start micromark reads only after exiting the list before them: new containers.
const followingContainers: ReadonlySet<string> = new Set(["list", "blockquote", "footnoteDefinition"]);

/**
 * The line micromark's list token ends on. In the document, as in a list
 * item, it is the list's last content line. Inside a blockquote or a
 * footnote definition micromark exits the list only once the next line's
 * container prefix is read, so the token runs on:
 *
 * - past the blank lines after the list that stay inside its innermost
 *   blockquote (a quoted blank line always extends it; in a footnote alone a
 *   blank line needs no marker, and extends it only on the way to a
 *   container), then
 * - to the line after them, when a container (a list, a blockquote or a
 *   footnote definition) starts there inside one of the list's own
 *   ancestors, not at the document's top level.
 *
 * Pinned against markdownlint by a grid of nestings, separators and
 * following blocks in the MD030 test.
 * @internal
 */
export const listTokenEndLine = (
	context: LintContext.LintContext,
	list: MarkdownNode.MarkdownNode,
	ancestors: ReadonlyArray<MarkdownNode.MarkdownNode>,
): number => {
	const last = lastContentLine(list, context.lines);
	if (!ancestors.some((node) => node.type === "blockquote" || node.type === "footnoteDefinition")) return last;
	const quote = ancestors.findLast((node) => node.type === "blockquote");
	// The run of blank lines that continue the list's containers. In a footnote with no blockquote around the list
	// the run is bounded only by the next line with content, not the footnote's end: an unquoted blank line extends
	// the token only on the way to a container (below), otherwise the end falls back to `lastQuoted`.
	let runEnd = last;
	let lastQuoted = last;
	while (runEnd < context.lines.length) {
		const text = context.lines[runEnd] ?? "";
		const lineNumber = runEnd + 1;
		if (!/^[ \t>]*$/.test(text)) break;
		if (quote !== undefined && (lineNumber > quote.position.end.line || !text.includes(">"))) break;
		runEnd = lineNumber;
		if (text.includes(">")) lastQuoted = lineNumber;
	}
	// The next block after the list, at any depth, and whether its parent is one of the list's ancestors.
	const siblings = nextSiblings(context);
	let next = siblings.get(list);
	let inside = ancestors.length > 0;
	for (let index = ancestors.length - 1; index >= 0 && next === undefined; index--) {
		next = siblings.get(ancestors[index] as MarkdownNode.MarkdownNode);
		inside = index > 0;
	}
	if (next !== undefined && inside && followingContainers.has(next.type) && next.position.start.line === runEnd + 1) {
		return next.position.start.line;
	}
	return lastQuoted;
};
