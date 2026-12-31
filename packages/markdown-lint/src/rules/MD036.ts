// MD036 `no-emphasis-as-heading`: a port of markdownlint's lib/md036.mjs
// over the kit tree. markdownlint reads micromark tokens: a top-level
// paragraph, or one at the top of a top-level HTML block's re-parse, whose
// one meaningful child (not inline HTML, not a blank `data` token) is an
// emphasis or strong whose text is one `data` token. The kit's text nodes
// merge what micromark splits, so the split is read from the source: a line
// ending, and trailing whitespace (micromark's `lineSuffix`), are tokens of
// their own, and the emphasis's content is one `data` token when micromark's
// cuts (see `splitData`: escapes, character references, an unmatched `[`,
// inline math) leave it whole. markdownlint parses no strikethrough, so the
// kit's `delete` of plain text is part of the `data`, tildes and all.

import type * as MarkdownNode from "@effected/markdown/MarkdownNode";
import type * as Lint from "@effected/markdown-lint";
import { sourceColumn } from "../internal/html-reread.js";
import { isHtmlFlowComment } from "../internal/html-text.js";
import type { DataSegment, TokenView } from "../internal/inline.js";
import { documentDataView, rereadDataView, splitData } from "../internal/inline.js";
import { errorContext } from "../internal/lines.js";
import { mathFlowLines } from "../internal/math-flow.js";
import type { Span } from "../internal/math-text.js";
import { stringSettingUnlessAbsent } from "../internal/settings.js";
import type { LintContext } from "../LintContext.js";
import { LintRule } from "../LintRule.js";

const allPunctuation = ".,;:!?。，；：！？";

const lineBreak = /[\r\n]/;
const trailingWhitespace = /[ \t]$/;

const childrenOf = (node: MarkdownNode.MarkdownNode): ReadonlyArray<MarkdownNode.MarkdownNode> =>
	(node as { readonly children?: ReadonlyArray<MarkdownNode.MarkdownNode> }).children ?? [];

// How many of micromark's meaningful paragraph children the part of a kit child inside `window` stands for, as far
// as one or more matters.
const meaningful = (text: string, node: MarkdownNode.MarkdownNode, window: Span): number => {
	const start = Math.max(node.position.start.offset, window.start);
	const end = Math.min(node.position.end.offset, window.end);
	if (start >= end || node.type === "html") return 0;
	if (node.type !== "text") return 1;
	const slice = text.slice(start, end);
	return (slice.trim().length > 0 ? 1 : 0) + (lineBreak.test(slice) ? 1 : 0);
};

// Whether `node` is plain text: a `text`, or a `delete` of nothing but plain text (markdownlint parses no
// strikethrough, so its tildes are data).
const plainText = (node: MarkdownNode.MarkdownNode): boolean =>
	node.type === "text" || (node.type === "delete" && childrenOf(node).every(plainText));

// The emphasis's text when micromark reads it as one `data` token: its plain content is one token whole.
const singleDataText = (view: TokenView, node: MarkdownNode.MarkdownNode): string | undefined => {
	const children = childrenOf(node);
	const first = children[0];
	const last = children.at(-1);
	if (first === undefined || last === undefined || !children.every(plainText)) return undefined;
	const start = first.position.start.offset;
	const end = last.position.end.offset;
	const tokens: Array<DataSegment> = [];
	splitData(view, start, end, (token) => tokens.push(token));
	const [only] = tokens;
	return tokens.length === 1 && only?.start === start && only.end === end ? view.source.slice(start, end) : undefined;
};

/**
 * The emphasis or strong a paragraph is made of, and its text, when
 * markdownlint reads the part of `paragraph` inside `window` (of `text`) as a
 * one-child paragraph; `trailing` is whether its line ends in whitespace.
 */
const emphasisHeading = (
	view: TokenView,
	paragraph: MarkdownNode.MarkdownNode,
	window: Span,
	trailing: boolean,
): { readonly node: MarkdownNode.MarkdownNode; readonly text: string } | undefined => {
	const text = view.source;
	const children = childrenOf(paragraph);
	const count = children.reduce((sum, child) => sum + meaningful(text, child, window), trailing ? 1 : 0);
	if (count !== 1) return undefined;
	const node = children.find(
		(child) =>
			(child.type === "emphasis" || child.type === "strong") &&
			child.position.start.offset >= window.start &&
			child.position.end.offset <= window.end,
	);
	if (node === undefined) return undefined;
	const emphasized = singleDataText(view, node);
	return emphasized === undefined ? undefined : { node, text: emphasized };
};

interface Found {
	readonly type: string;
	readonly offset: number;
	readonly text: string;
}

// The paragraphs at the top of markdownlint's re-parse of a top-level HTML block, each read on its one source line.
const fromHtmlBlock = (context: LintContext, block: MarkdownNode.MarkdownNode, found: Array<Found>): void => {
	const reread = rereadDataView(context, block);
	if (reread === undefined) return;
	const { document, lines, view } = reread;
	for (const paragraph of childrenOf(document.root as MarkdownNode.MarkdownNode)) {
		if (paragraph.type !== "paragraph") continue;
		// A stub line the re-read put before the paragraph is no part of it to markdownlint.
		const real: Array<number> = [];
		for (let row = paragraph.position.start.line; row <= paragraph.position.end.line; row++) {
			if ((lines[row - 1]?.origin ?? 0) !== 0) real.push(row);
		}
		const [row] = real;
		if (real.length !== 1 || row === undefined) continue;
		const line = lines[row - 1];
		if (line === undefined) continue;
		const lineStart = document.lineIndex.lineStart(row - 1);
		const window = { start: lineStart, end: lineStart + line.text.length };
		const trailing = trailingWhitespace.test(context.lines[line.origin - 1] ?? "");
		const heading = emphasisHeading(view, paragraph, window, trailing);
		if (heading === undefined) continue;
		const column = sourceColumn(line, heading.node.position.start.offset - lineStart);
		found.push({
			type: heading.node.type,
			offset: context.mapping.lineStart(line.origin) + column,
			text: heading.text,
		});
	}
};

const punctuationPattern = (punctuation: string): RegExp => {
	try {
		return new RegExp(`[${punctuation}]$`);
	} catch {
		// markdownlint throws on a pattern that does not compile; the kit stays total and reads the default.
		return new RegExp(`[${allPunctuation}]$`);
	}
};

/**
 * MD036 `no-emphasis-as-heading`: a one-line paragraph of nothing but
 * emphasis is a heading, written as one.
 *
 * @remarks
 * markdownlint's setting: `punctuation` (default `.,;:!?。，；：！？`): text
 * ending in one of these is not reported. markdownlint reads it as
 * `String(punctuation)` into a character class unescaped, so `""` reports
 * every ending and a leading `^` negates the class; a value that does not
 * compile, where markdownlint throws, reads as the default.
 *
 * @public
 */
export const MD036: Lint.LintRule = LintRule.make({
	names: ["MD036", "no-emphasis-as-heading"],
	description: "Emphasis used instead of a heading",
	tags: ["headings", "emphasis"],
	information: "https://github.com/DavidAnson/markdownlint/blob/v0.42.2/doc/md036.md",
	check: (context, report) => {
		const trailing = punctuationPattern(stringSettingUnlessAbsent(context.config, "punctuation", allPunctuation));
		const math = mathFlowLines(context);
		const found: Array<Found> = [];
		for (const node of context.root.children as ReadonlyArray<MarkdownNode.MarkdownNode>) {
			// Inclusive: on a math opener line, this is the fence's meta (see `mathFlowLines`).
			if (math.has(node.position.start.line)) continue;
			if (node.type === "html" && !isHtmlFlowComment(context, node)) fromHtmlBlock(context, node, found);
			if (node.type !== "paragraph") continue;
			const window = { start: node.position.start.offset, end: node.position.end.offset };
			const endsInSpace = trailingWhitespace.test(context.lines[node.position.end.line - 1] ?? "");
			const heading = emphasisHeading(documentDataView(context), node, window, endsInSpace);
			if (heading !== undefined)
				found.push({ type: heading.node.type, offset: heading.node.position.start.offset, text: heading.text });
		}
		// markdownlint reports every emphasis, then every strong.
		for (const type of ["emphasis", "strong"]) {
			for (const each of found) {
				if (each.type !== type || trailing.test(each.text)) continue;
				report(context.diagnostic({ at: { offset: each.offset, length: 0 }, context: errorContext(each.text) }));
			}
		}
	},
});
