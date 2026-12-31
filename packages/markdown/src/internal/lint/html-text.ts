// markdownlint's `htmlText` tokens: the kit's inline HTML, and the tags
// inside each HTML block (through the re-read in html-reread.ts), less any
// inside math, with the tag readers MD033 and MD045 share.

import type * as LintContext from "../../LintContext.js";
import type * as MarkdownNode from "../../MarkdownNode.js";
import { flowNodes, isContainer } from "./containers.js";
import { rereadHtmlBlock, sourceColumn } from "./html-reread.js";
import { mathFlowLines } from "./math-flow.js";
import { inSpans, mathTextSpans } from "./math-text.js";
import { perReading, unmaskedSource } from "./memo.js";

/** One `htmlText` token: where its text starts, the text, and whether a table holds it. @internal */
export interface HtmlText {
	readonly offset: number;
	readonly text: string;
	readonly inTable: boolean;
}

// Every inline `html` node under `node` (none an HTML block), with whether a table holds it.
const inlineHtml = (
	node: MarkdownNode.MarkdownNode,
	inTable: boolean,
	found: Array<{ node: MarkdownNode.MarkdownNode; inTable: boolean }>,
) => {
	const tabled = inTable || node.type === "table";
	if ("children" in node) {
		for (const child of node.children as ReadonlyArray<MarkdownNode.MarkdownNode>) {
			if (child.type === "html" && node.type !== "root" && !isContainer(node))
				found.push({ node: child, inTable: tabled });
			inlineHtml(child, tabled, found);
		}
	}
	return found;
};

/**
 * markdownlint's `isHtmlFlowComment`: an HTML block that is one comment,
 * read from its unmasked source span.
 * @internal
 */
export const isHtmlFlowComment = (context: LintContext.LintContext, node: MarkdownNode.MarkdownNode): boolean => {
	if (node.type !== "html") return false;
	// markdownlint reads the comment before masking it, so `<!-- a --->` still ends in `-`.
	const text = unmaskedSource(context).slice(node.position.start.offset, node.position.end.offset);
	if (!text.startsWith("<!--") || !text.endsWith("-->")) return false;
	const comment = text.slice(4, -3);
	return !comment.startsWith(">") && !comment.startsWith("->") && !comment.endsWith("-");
};

const rereads: (
	context: LintContext.LintContext,
) => Map<MarkdownNode.MarkdownNode, ReturnType<typeof rereadHtmlBlock>> = perReading(() => new Map());

/**
 * markdownlint's re-parse of an HTML block's lines (see
 * {@link rereadHtmlBlock}), re-read once per reading however many rules ask.
 * @internal
 */
export const rereadBlock = (
	context: LintContext.LintContext,
	block: MarkdownNode.MarkdownNode,
): ReturnType<typeof rereadHtmlBlock> => {
	const cache = rereads(context);
	const cached = cache.get(block);
	if (cached !== undefined) return cached;
	const blockLines = context.lines.slice(block.position.start.line - 1, block.position.end.line);
	const reread = rereadHtmlBlock(blockLines, block.position.start.line);
	cache.set(block, reread);
	return reread;
};

// The `htmlText` tokens markdownlint's re-parse of an HTML block's lines gives, at their offsets in `source`.
const blockHtmlText = (context: LintContext.LintContext, block: MarkdownNode.MarkdownNode) => {
	const { document, lines } = rereadBlock(context, block);
	if (document === undefined) return [];
	const text = lines.map((line) => line.text).join("\n");
	const math = mathTextSpans(document, text);
	const found: Array<HtmlText> = [];
	for (const { node, inTable } of inlineHtml(document.root as MarkdownNode.MarkdownNode, false, [])) {
		const line = lines[node.position.start.line - 1];
		if (line === undefined || line.origin === 0 || inSpans(math, node.position.start.offset)) continue;
		const column = sourceColumn(
			line,
			node.position.start.offset - document.lineIndex.lineStart(node.position.start.line - 1),
		);
		found.push({
			offset: context.mapping.lineStart(line.origin) + column,
			text: text.slice(node.position.start.offset, node.position.end.offset),
			inTable,
		});
	}
	return found;
};

/**
 * markdownlint's `htmlText` tokens, at their offsets in `source`, in order:
 * the kit's inline `html` nodes, less any inside inline math, and the tags
 * inside each HTML block that is not one comment, which markdownlint
 * re-parses as Markdown with HTML blocks and indented code turned off (see
 * {@link rereadHtmlBlock}), mapped back to the block's own lines. The nodes
 * the kit reads inside a math block are dropped. Computed once per reading
 * (each HTML block is re-read once, however many rules ask) and shared.
 * @internal
 */
export const htmlTextTokens: (context: LintContext.LintContext) => ReadonlyArray<HtmlText> = perReading((context) => {
	const math = mathFlowLines(context);
	const mathText = mathTextSpans(context.document, context.source);
	const tokens: Array<HtmlText> = [];
	for (const { node, inTable } of inlineHtml(context.root as MarkdownNode.MarkdownNode, false, [])) {
		// Inclusive: on a math opener line, this is the fence's meta (see `mathFlowLines`).
		if (math.has(node.position.start.line) || inSpans(mathText, node.position.start.offset)) continue;
		tokens.push({
			offset: node.position.start.offset,
			text: context.source.slice(node.position.start.offset, node.position.end.offset),
			inTable,
		});
	}
	for (const block of flowNodes(context, new Set(["html"]))) {
		// Inclusive: on a math opener line, this is the fence's meta (see `mathFlowLines`).
		if (math.has(block.position.start.line) || isHtmlFlowComment(context, block)) continue;
		for (const token of blockHtmlText(context, block)) tokens.push(token);
	}
	tokens.sort((a, b) => a.offset - b.offset);
	return tokens;
});

/**
 * An `htmlText` token's range as markdownlint measures it: from its start to
 * the end of its first line.
 * @internal
 */
export const htmlTextRange = (token: HtmlText): { readonly offset: number; readonly length: number } => ({
	offset: token.offset,
	length: token.text.replace(/[\r\n][\s\S]*$/, "").length,
});

/**
 * markdownlint's `getHtmlTagInfo`: an `htmlText` token's element name, and
 * whether it is a closing tag; `undefined` for a comment, declaration or
 * CDATA.
 * @internal
 */
export const htmlTagInfo = (text: string): { readonly name: string; readonly close: boolean } | undefined => {
	const name = /^<([^!>][^/\s>]*)/.exec(text)?.[1];
	if (name === undefined) return undefined;
	const close = name.startsWith("/");
	return { name: close ? name.slice(1) : name, close };
};
