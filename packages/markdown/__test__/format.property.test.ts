// @module-tag property
// MarkdownFormat over the vendored conformance corpora, pairs of short blocks and random joins of corpus examples:
// formatting changes how a document is spelled and nothing else, and replacing one block or inline node leaves every
// other block as it was. The fixed cases are in `format-neighbours.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Effect, Exit, Result, Schema } from "effect";
import { planReplacement } from "../src/internal/replacement.js";
import * as Markdown from "../src/Markdown.js";
import * as MarkdownDocument from "../src/MarkdownDocument.js";
import * as MarkdownEdit from "../src/MarkdownEdit.js";
import * as MarkdownFormat from "../src/MarkdownFormat.js";
import * as MarkdownNode from "../src/MarkdownNode.js";
import * as MarkdownTransform from "../src/MarkdownTransform.js";
import * as Mdast from "../src/Mdast.js";
import { corpus, joinExamples, joins } from "./e2e/support/joins.js";

const DIALECTS = ["gfm", "commonmark"] as const;

interface Plain {
	readonly type: string;
	spread?: boolean | undefined;
	readonly children?: Array<Plain>;
}

const parse = (
	source: string,
	options: Parameters<typeof Markdown.ParseOptions.make>[0],
): MarkdownDocument.MarkdownDocument =>
	Result.getOrThrow(MarkdownDocument.parseResult(source, Markdown.ParseOptions.make(options)));

const withoutPositions = (tree: unknown): Plain =>
	JSON.parse(JSON.stringify(tree, (key, value) => (key === "position" ? undefined : value)));

/** A tree as plain mdast with no positions: what the document says, without how it is spelled. */
const mdastOf = (root: MarkdownNode.Root): Plain => withoutPositions(Mdast.toMdast(root));

/**
 * A tree with no positions and no record of its spelling. Unlike {@link mdastOf} it says of a list whether it is
 * loose, and not between which of its items the blank lines are, and it leaves out the indentation in front of raw HTML.
 */
const plainOf = (root: MarkdownNode.Root): Plain =>
	JSON.parse(
		JSON.stringify(
			withoutPositions(MarkdownTransform.canonicalize(root)),
			function (this: { readonly type?: string }, key, value) {
				return key === "value" && this.type === "html" ? String(value).trimStart() : value;
			},
		),
	);

// Short blocks that read differently beside each other. Every ordered pair of them is a document.
const BLOCKS = [
	"text",
	"# B",
	"## B",
	"B\n===",
	"\tB\n===",
	"a #\n===",
	"# <div>",
	"# [x]: /u",
	'# "t"',
	"## |a|",
	"# _a_",
	"[foo]: /u",
	"[foo]",
	"- a",
	"* a",
	"+",
	"2. x",
	"- a\n  # C\n- b",
	"- # A\n\n  text",
	"- a\n\n# B\n\n- c",
	"+ - -",
	"+ ***",
	"* ___",
	"> q",
	"> # Q",
	"> q\n> |a|\n> |-|",
	"> -",
	"> -\n>",
	"> 1.\n> ",
	"- > -\n  >",
	"[^1]: -\n    ",
	">text",
	"> q\n>\n>    <div>",
	"> [foo]: /u\nB\n> ===",
	"- [foo]: /u\n      B\n  ===",
	"|a|\n|-|",
	"***",
	"---",
	"    code",
	"    ---",
	"```\ncode\n```",
	"~~~\n    ~~~",
	"<div>",
	"   <div>",
	"</div>",
	"<a>",
	"<!-- c -->",
	"[^1]: note",
	"foo __*__ *_b_*",
	"[*foo*]\n\n[*foo*]: /u",
	"   -",
	"* b\n\n  c",
	"* b\n  * c",
	"```\n  x\n```",
	"|\\|\\||c|\n|-|-|\n|\\|*x*||",
	"a \\| b",
	"\\` \\| <a> **b**",
	"a\\\n|x **b**",
	"> a  \n> b",
	"> a\n>  *b*",
	"a  \n    > b",
	"> a\n> - b\nlazy",
];
const pairsOf = (blocks: ReadonlyArray<string>): ReadonlyArray<string> =>
	blocks.flatMap((first) => blocks.map((second) => `${first}\n${second}\n`));
const pairs = pairsOf(BLOCKS);

/** {@link BLOCKS} and a paragraph that holds two pieces of indented code apart, which is refused for what is below it. */
const NEAR_BLOCKS = [...BLOCKS, "    a\n\nb\n\n    c"];

type FormatStyle = Parameters<typeof MarkdownFormat.FormatOptions.make>[0];

const STYLES: ReadonlyArray<FormatStyle> = [
	{ headingStyle: "setext" },
	{ headingStyle: "atx" },
	{ bulletChar: "-" },
	{ bulletChar: "*" },
	{ bulletChar: "+" },
	{ emphasisChar: "*" },
	{ emphasisChar: "_" },
	{ fenceChar: "`" },
	{ fenceChar: "~" },
	{ thematicBreakChar: "*" },
	{ thematicBreakChar: "-" },
	{ thematicBreakChar: "_" },
	{ codeBlockStyle: "fenced" },
	{ codeBlockStyle: "indented" },
	{
		headingStyle: "setext",
		bulletChar: "*",
		emphasisChar: "_",
		fenceChar: "~",
		thematicBreakChar: "*",
		codeBlockStyle: "indented",
	},
	{
		headingStyle: "atx",
		bulletChar: "-",
		emphasisChar: "*",
		fenceChar: "`",
		thematicBreakChar: "-",
		codeBlockStyle: "fenced",
	},
];

/** Returns how many styles changed the text, after asserting that none changed the document. */
const checkFormat = (source: string): number => {
	let changed = 0;
	for (const dialect of DIALECTS) {
		for (const reading of [{ dialect }, { dialect, frontmatter: true, bom: "skip" as const }]) {
			const before = mdastOf(parse(source, reading).root);
			for (const style of STYLES) {
				const options = MarkdownFormat.FormatOptions.make({ ...style, ...reading });
				const formatted = MarkdownFormat.formatToString(source, undefined, options);
				if (formatted === source) continue;
				changed += 1;
				const context = JSON.stringify({ source, style, reading, formatted });
				assert.deepStrictEqual(mdastOf(parse(formatted, reading).root), before, context);
				const again = MarkdownFormat.formatToString(formatted, undefined, options);
				assert.strictEqual(again, formatted, `${context}: formatting is not a fixed point`);
			}
		}
	}
	return changed;
};

/** {@link checkFormat} over the range of each root block alone. */
const checkRanges = (source: string): number => {
	let changed = 0;
	for (const dialect of DIALECTS) {
		const { root } = parse(source, { dialect });
		const before = mdastOf(root);
		for (const { position } of root.children) {
			const offset = position.start.offset;
			const range = { offset, length: position.end.offset - offset };
			for (const style of STYLES) {
				const formatted = MarkdownFormat.formatToString(
					source,
					range,
					MarkdownFormat.FormatOptions.make({ ...style, dialect }),
				);
				if (formatted === source) continue;
				changed += 1;
				const context = JSON.stringify({ source, style, dialect, range, formatted });
				assert.deepStrictEqual(mdastOf(parse(formatted, { dialect }).root), before, context);
			}
		}
	}
	return changed;
};

const text = (value: string): MarkdownNode.Text => MarkdownNode.Text.make({ value });
const paragraph = MarkdownNode.Paragraph.make({ children: [text("n")] });
const item = MarkdownNode.ListItem.make({ children: [paragraph] });

const FLOW: ReadonlyArray<MarkdownNode.FlowContent | string> = [
	"n",
	"",
	"- n\n# n",
	paragraph,
	MarkdownNode.Heading.make({ depth: 2, children: [text("n")] }),
	MarkdownNode.Heading.make({ depth: 1, headingStyle: "setext", children: [text("n")] }),
	MarkdownNode.List.make({ ordered: false, children: [item] }),
	MarkdownNode.List.make({ ordered: true, start: 1, children: [item] }),
	MarkdownNode.List.make({ ordered: true, start: 2, children: [item] }),
	MarkdownNode.Code.make({ value: "n" }),
	MarkdownNode.Code.make({ value: "  n\nn", fenceChar: "`" }),
	MarkdownNode.Html.make({ value: "<a>" }),
	MarkdownNode.Html.make({ value: "<div>" }),
	MarkdownNode.Blockquote.make({ children: [paragraph] }),
	MarkdownNode.ThematicBreak.make({ markerChar: "-" }),
	MarkdownNode.Definition.make({ identifier: "zz", label: "zz", url: "/z" }),
	MarkdownNode.FootnoteDefinition.make({ identifier: "zz", label: "zz", children: [paragraph] }),
	MarkdownNode.Table.make({
		align: [null],
		children: [MarkdownNode.TableRow.make({ children: [MarkdownNode.TableCell.make({ children: [text("n")] })] })],
	}),
];

const INLINE: ReadonlyArray<MarkdownNode.PhrasingContent | string> = [
	"n",
	"",
	". n",
	"a | b",
	"===",
	MarkdownNode.InlineCode.make({ value: "a|b" }),
	MarkdownNode.InlineCode.make({ value: "a\\|b" }),
	MarkdownNode.Html.make({ value: '<a t="\\|">' }),
	MarkdownNode.Html.make({ value: "<a>" }),
	MarkdownNode.Emphasis.make({ children: [text("n")] }),
];

const INLINE_HOSTS: ReadonlySet<string> = new Set(["paragraph", "heading", "tableCell"]);
const FLOW_PARENTS: ReadonlySet<string> = new Set(["root", "blockquote", "listItem", "footnoteDefinition"]);

/** Where a block sits: the index to take at each level under the root. */
type BlockPath = ReadonlyArray<number>;

interface Target {
	readonly node: MarkdownNode.MarkdownNode;
	/** The block that is replaced, or that holds the replaced inline node. */
	readonly path: BlockPath;
	readonly inline: boolean;
}

const childrenOf = (node: MarkdownNode.MarkdownNode): ReadonlyArray<MarkdownNode.MarkdownNode> =>
	"children" in node ? node.children : [];

/** Every node of the document that `modify` can replace. */
const targetsOf = (root: MarkdownNode.Root): ReadonlyArray<Target> => {
	const targets: Array<Target> = [];
	const visit = (parent: MarkdownNode.MarkdownNode, path: BlockPath, host: BlockPath | undefined): void => {
		for (const [index, node] of childrenOf(parent).entries()) {
			const here = [...path, index];
			const isBlock = FLOW_PARENTS.has(parent.type);
			if (isBlock) targets.push({ node, path: here, inline: false });
			else if (node.type === "tableCell") targets.push({ node, path: here, inline: true });
			else if (host !== undefined) targets.push({ node, path: host, inline: true });
			visit(node, here, host ?? (INLINE_HOSTS.has(node.type) ? here : undefined));
		}
	};
	visit(root, [], undefined);
	return targets;
};

/** A document's blocks without the one at `path`, which is returned beside them. */
const without = (root: MarkdownNode.Root, path: BlockPath, count: number): readonly [Plain, Plain | undefined] => {
	const plain = plainOf(root);
	const parent = path.slice(0, -1).reduce<Plain | undefined>((node, index) => node?.children?.[index], plain);
	return [plain, parent?.children?.splice(path.at(-1) ?? 0, count)[0]];
};

const definesLabels = (node: MarkdownNode.MarkdownNode): boolean =>
	node.type === "definition" || node.type === "footnoteDefinition" || childrenOf(node).some(definesLabels);

/** Every block without its inline content, for a document whose references an edit was asked to change. */
const blocksOf = ({ children, ...own }: Plain): Plain =>
	children === undefined || INLINE_HOSTS.has(own.type) ? own : { ...own, children: children.map(blocksOf) };

/** Drops `spread` from the ancestors of a removed block that are tight after it: its blank line went with it. */
const allowTightened = (was: Plain, now: Plain, path: BlockPath): void => {
	const [index, ...rest] = path;
	if (now.spread === false) now.spread = was.spread = undefined;
	const [wasChild, nowChild] = [was, now].map((node) => node.children?.[index ?? 0]);
	if (rest.length > 0 && wasChild !== undefined && nowChild !== undefined) allowTightened(wasChild, nowChild, rest);
};

/** Source text without white space, the quote markers that start its lines and the backslash of a pipe. */
const squash = (source: string, prefix: string): string =>
	source
		.replace(new RegExp(`(?:\\r\\n|\\r|\\n)${prefix}`, "g"), "")
		.replace(/\\\|/g, "|")
		.replace(/\s+/g, "");

/** What of the next line the pattern `prefix` covers, when `offset` is where a line starts. */
const prefixAfter = (source: string, offset: number, prefix: string): string => {
	const before = source[offset - 1] ?? "";
	if (!/[\r\n]/.test(before)) return "";
	// A position can end inside a CRLF.
	const lineFeed = before === "\r" ? "\\n?" : "";
	return new RegExp(`^${lineFeed}${prefix}`).exec(source.slice(offset))?.[0] ?? "";
};

const nodeAt = (root: MarkdownNode.MarkdownNode, path: BlockPath): MarkdownNode.MarkdownNode | undefined =>
	path.reduce<MarkdownNode.MarkdownNode | undefined>((node, index) => node && childrenOf(node)[index], root);

/**
 * The pattern of what stands in front of a line's own text in the block at `path`: a marker of each block quote around
 * it, which a lazy line can leave out from the inside, and indentation. A further `>` is text. So is one four columns
 * in, unless a list item or a footnote around the quote is what indents it.
 */
const prefixOf = (root: MarkdownNode.Root, path: BlockPath): string => {
	const around = path.map((_, depth) => nodeAt(root, path.slice(0, depth))?.type);
	const markers = around.flatMap((type, depth) => {
		if (type !== "blockquote") return [];
		const isIndented = around.slice(0, depth).some((outer) => outer === "listItem" || outer === "footnoteDefinition");
		return [`${isIndented ? "[ \\t]*" : " {0,3}"}>[ \\t]?`];
	});
	return `${markers.reduceRight((inner, marker) => `(?:${marker}${inner})?`, "")}[ \\t]*`;
};

/** Whether the block that holds an inline target covers its old text in `edited`, the target's swapped for `rendered`. */
const readsAsAsked = (
	{ source, root }: MarkdownDocument.MarkdownDocument,
	target: Target,
	rendered: string,
	edited: string,
	now: MarkdownNode.MarkdownNode | undefined,
): boolean => {
	const was = nodeAt(root, target.path);
	if (was === undefined || now === undefined) return false;
	const { start, end } = target.node.position;
	// The text of an escaped pipe starts behind its backslash.
	const isEscapedPipe = was.type === "tableCell" && source.startsWith("\\|", start.offset - 1);
	const head = source.slice(was.position.start.offset, start.offset - (isEscapedPipe ? 1 : 0));
	const prefix = prefixOf(root, target.path);
	const tail = source.slice(end.offset + prefixAfter(source, end.offset, prefix).length, was.position.end.offset);
	const expected = head + rendered + tail;
	return squash(edited.slice(now.position.start.offset, now.position.end.offset), prefix) === squash(expected, prefix);
};

/** The values of the code and raw HTML in `node`, where a backslash is no escape. */
const verbatimIn = (node: MarkdownNode.MarkdownNode): ReadonlyArray<string> =>
	node.type === "inlineCode" || node.type === "html" ? [node.value] : childrenOf(node).flatMap(verbatimIn);

/** Whether code or raw HTML of `rendered` stands in `now` without the backslash of a pipe. */
const losesBackslash = (rendered: string, now: MarkdownNode.MarkdownNode, dialect: Markdown.Dialect): boolean => {
	const values = verbatimIn(now);
	return verbatimIn(parse(rendered, { dialect }).root).some(
		(value) => value.includes("\\|") && !values.includes(value) && values.includes(value.replace(/\\\|/g, "|")),
	);
};

/** Whether `edited` holds the code and raw HTML of `rendered` with every backslash of its pipes. */
const holdsBackslashes = (target: Target, rendered: string, edited: string, dialect: Markdown.Dialect): boolean => {
	const asked = verbatimIn(parse(rendered, { dialect }).root).filter((value) => value.includes("\\|"));
	if (asked.length === 0) return true;
	const now = nodeAt(parse(edited, { dialect }).root, target.path);
	const values = now === undefined ? [] : verbatimIn(now);
	return asked.every((value) => values.includes(value));
};

/** Why `edited` is not `document` with the target replaced by `rendered` alone, or `undefined` when it is. */
const damageOf = (
	document: MarkdownDocument.MarkdownDocument,
	target: Target,
	rendered: string,
	edited: string,
	dialect: Markdown.Dialect,
): string | undefined => {
	const { root } = parse(edited, { dialect });
	const [own] = parse(rendered, { dialect }).root.children;
	const see = definesLabels(target.node) ? blocksOf : (plain: Plain): Plain => plain;
	for (const count of rendered === "" ? [0, 1] : [1]) {
		const [rest, held] = without(document.root, target.path, 1);
		const [others, block] = without(root, target.path, count);
		if (rendered === "") allowTightened(rest, others, target.path);
		if (JSON.stringify(see(others)) !== JSON.stringify(see(rest))) continue;
		if (target.inline) {
			if (count === 0) return undefined;
			if (held?.type !== block?.type) return "the block that holds the target became another kind of block";
			const now = nodeAt(root, target.path);
			if (now !== undefined && losesBackslash(rendered, now, dialect)) return "the replacement lost a backslash";
			return readsAsAsked(document, target, rendered, edited, now) ? undefined : "text beside the target changed";
		}
		if (count === 0) return undefined;
		const asked = own === undefined ? undefined : plainOf(MarkdownNode.Root.make({ children: [own] })).children?.[0];
		// The replacement's own references resolve in the document and not alone.
		return JSON.stringify(block) === JSON.stringify(asked) ? undefined : "the replacement is not what was asked for";
	}
	return "another block changed";
};

/** What `replacement` is written as when nothing stands around it. */
const renderedOf = (replacement: MarkdownNode.MarkdownNode | string): string => {
	const child = typeof replacement === "string" ? text(replacement) : replacement;
	const isInline = typeof replacement === "string" || INLINE.includes(replacement as MarkdownNode.PhrasingContent);
	const block = isInline
		? MarkdownNode.Paragraph.make({ children: [child as MarkdownNode.PhrasingContent] })
		: (child as MarkdownNode.FlowContent);
	return Result.getOrThrow(Markdown.stringifyResult(block)).replace(/\n+$/, "");
};

const render = (block: MarkdownNode.FlowContent): string =>
	Result.getOrThrow(Markdown.stringifyResult(block)).replace(/\n+$/, "");

/** Every spelling of a block: each bullet, delimiter and break character, and both kinds of code block. */
const spellingsOf = (replacement: MarkdownNode.MarkdownNode | string): ReadonlyArray<string> => {
	if (typeof replacement === "string") return [];
	if (replacement.type === "list") {
		return replacement.ordered === true
			? MarkdownNode.ListDelimiter.literals.map((delimiter) =>
					render(MarkdownNode.List.make({ ...replacement, delimiter })),
				)
			: MarkdownNode.BulletChar.literals.map((bulletChar) =>
					render(MarkdownNode.List.make({ ...replacement, bulletChar })),
				);
	}
	if (replacement.type === "thematicBreak") {
		return MarkdownNode.ThematicBreakChar.literals.map((markerChar) =>
			render(MarkdownNode.ThematicBreak.make({ markerChar })),
		);
	}
	if (replacement.type === "code" && replacement.fenceChar === undefined) {
		return [render(MarkdownNode.Code.make({ value: replacement.value, fenceChar: "`" }))];
	}
	return [];
};

/**
 * Every plausible way to write `spellings` over `target`: from its own start or its line's, behind each prefix the lines
 * around it have, with and without blank lines, up to its end, its text's end or the next text.
 */
const writingsOf = (
	source: string,
	{ node }: Target,
	spellings: ReadonlyArray<string>,
): ReadonlyArray<MarkdownEdit.MarkdownEdit> => {
	const { start, end } = node.position;
	const line = Math.max(...["\n", "\r"].map((char) => source.lastIndexOf(char, start.offset - 1))) + 1;
	const covered = source.slice(start.offset, end.offset);
	const text = start.offset + covered.replace(/[\s>]+$/, "").length;
	const gap = /^[\s>]*/.exec(source.slice(text))?.[0] ?? "";
	const next = text + gap.length;
	const around = [
		source.slice(line),
		source.slice(source.lastIndexOf("\n", text - 1) + 1),
		gap.split(/[\r\n]/).at(-1) ?? "",
	];
	const prefixes = [...new Set(["", ...around.flatMap((rest) => /^[ \t>]*/.exec(rest) ?? [])])];
	const lines = [...new Set(prefixes.flatMap((prefix) => [`\n${prefix}`, `\n${prefix.trimEnd()}\n${prefix}`]))];
	const heads = [
		...["", " ", "  "].map((lead) => ({ from: start.offset, lead })),
		...[...prefixes, ...lines].map((lead) => ({ from: line, lead })),
	];
	const tails = [
		{ to: end.offset, trail: "" },
		{ to: text, trail: "" },
		...prefixes.map((prefix) => ({ to: text, trail: `\n${prefix.trimEnd()}` })),
		...(next < source.length ? lines.map((trail) => ({ to: next, trail })) : []),
	];
	return spellings.flatMap((spelling) =>
		heads.flatMap(({ from, lead }) =>
			tails.map(({ to, trail }) =>
				MarkdownEdit.MarkdownEdit.make({ offset: from, length: to - from, content: lead + spelling + trail }),
			),
		),
	);
};

/** A block in the target's own place, and at the root with a blank line on both sides too. */
const plainWritingsOf = ({ node, path }: Target, rendered: string): ReadonlyArray<MarkdownEdit.MarkdownEdit> => {
	const { start, end } = node.position;
	const contents = path.length === 1 ? [rendered, `\n${rendered}\n`] : [rendered];
	return contents.map((content) =>
		MarkdownEdit.MarkdownEdit.make({ offset: start.offset, length: end.offset - start.offset, content }),
	);
};

/** An inline target's own place, with and without a backslash in front of it and the prefix of a line behind it. */
const inlineWritingsOf = (
	{ source, root }: MarkdownDocument.MarkdownDocument,
	{ node, path }: Target,
	rendered: string,
): ReadonlyArray<MarkdownEdit.MarkdownEdit> => {
	const { start, end } = node.position;
	const starts = source[start.offset - 1] === "\\" ? [start.offset, start.offset - 1] : [start.offset];
	const ends = new Set([end.offset, end.offset + prefixAfter(source, end.offset, prefixOf(root, path)).length]);
	// A second spelling to try, with each pipe behind a backslash: a candidate text, not an escaping of input.
	const contents = new Set([rendered, rendered.split("|").join("\\|")]);
	return starts.flatMap((offset) =>
		[...ends].flatMap((to) =>
			[...contents].map((content) => MarkdownEdit.MarkdownEdit.make({ offset, length: to - offset, content })),
		),
	);
};

/** Returns whether the replacement was made, after asserting what it did, or that nothing could have been written. */
const checkModify = (
	document: MarkdownDocument.MarkdownDocument,
	target: Target,
	replacement: MarkdownNode.MarkdownNode | string,
	dialect: Markdown.Dialect,
	searches: boolean,
): boolean => {
	const { source } = document;
	const rendered = renderedOf(replacement);
	const exit = Effect.runSyncExit(MarkdownFormat.modifyToString(document, target.node, replacement));
	const context = JSON.stringify({ source, target: target.path, type: target.node.type, rendered, dialect });
	if (Exit.isSuccess(exit)) {
		const damage = damageOf(document, target, rendered, exit.value, dialect);
		assert.strictEqual(damage, undefined, `${context} => ${JSON.stringify(exit.value)}`);
		return true;
	}
	// A replacement of several lines is refused in a container whatever it does.
	if (target.path.length > 1 && rendered.includes("\n")) return false;
	const spellings = [rendered, ...spellingsOf(replacement)].filter(
		(spelling) => target.path.length === 1 || !spelling.includes("\n"),
	);
	const writings = target.inline
		? inlineWritingsOf(document, target, rendered)
		: [...plainWritingsOf(target, rendered), ...(searches ? writingsOf(source, target, spellings) : [])];
	for (const edit of writings) {
		const edited = MarkdownEdit.applyAll(source, [edit]);
		if (target.inline && !holdsBackslashes(target, rendered, edited, dialect)) continue;
		const damage = damageOf(document, target, rendered, edited, dialect);
		assert.isDefined(damage, `${context}: refused, though ${JSON.stringify(edited)} is right`);
	}
	return false;
};

/** Every replacement of every target of `source`; `pick` thins the targets. Returns how many were made and refused. */
const checkEveryModify = (
	source: string,
	searches: boolean,
	pick: (index: number) => boolean = () => true,
): readonly [number, number] => {
	let made = 0;
	let refused = 0;
	for (const dialect of DIALECTS) {
		const document = parse(source, { dialect });
		for (const [index, target] of targetsOf(document.root).entries()) {
			if (!pick(index)) continue;
			for (const replacement of target.inline ? INLINE : FLOW) {
				if (checkModify(document, target, replacement, dialect, searches)) made += 1;
				else refused += 1;
			}
		}
	}
	return [made, refused];
};

/**
 * Asserts that every replacement of every target gets the same splice, or the same refusal, from the lines around it as
 * from the whole document. Returns how many it compared.
 */
const checkReach = (source: string): number => {
	let compared = 0;
	for (const dialect of DIALECTS) {
		const document = parse(source, { dialect });
		for (const target of targetsOf(document.root)) {
			for (const replacement of target.inline ? INLINE : FLOW) {
				const near = planReplacement(document, target.node, replacement, "near");
				const whole = planReplacement(document, target.node, replacement, "whole");
				const context = { source, target: target.path, type: target.node.type, replacement, dialect };
				assert.deepStrictEqual(near, whole, JSON.stringify(context));
				compared += 1;
			}
		}
	}
	return compared;
};

const blockJoins = Arbitrary.schema(
	Schema.Tuple([
		Schema.Array(Schema.Literals(NEAR_BLOCKS)).check(Schema.isBetweenLength(3, 6)),
		Schema.Literals(["\n", "\n\n"]),
		Schema.Literals(["\n", "\r\n"]),
	]),
);

describe("MarkdownFormat.format — property", () => {
	it("keeps every corpus example, alone and directly under a definition", { timeout: 120_000 }, () => {
		let changed = 0;
		for (const example of corpus) {
			changed += checkFormat(example);
			changed += checkFormat(`[zz]: /u\n${example.replace(/\n+$/, "")}\n===\n`);
		}
		assert.isAbove(corpus.length, 600);
		assert.isAbove(changed, 5_000);
	});

	it("keeps every pair of short blocks", { timeout: 120_000 }, () => {
		assert.isAbove(
			pairs.reduce((changed, pair) => changed + checkFormat(pair), 0),
			5_000,
		);
	});

	it("keeps every pair of short blocks when one of them is formatted", { timeout: 120_000 }, () => {
		assert.isAbove(
			pairs.reduce((changed, pair) => changed + checkRanges(pair), 0),
			5_000,
		);
	});

	it.prop(
		"keeps random joins of corpus examples",
		[joins],
		([join]) => {
			checkFormat(joinExamples(join));
			checkRanges(joinExamples(join));
			return true;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 150, full: 2_000 }) }, timeout: 300_000 },
	);
});

describe("MarkdownFormat.modify — property", () => {
	it("keeps every other block of every pair of short blocks", { timeout: 300_000 }, () => {
		let made = 0;
		let refused = 0;
		for (const [index, pair] of pairs.entries()) {
			if (index % Depth.pick({ sample: 5, full: 1 }) !== 0) continue;
			const [here, not] = checkEveryModify(pair, true);
			made += here;
			refused += not;
		}
		assert.isAbove(made, 5_000);
		assert.isAbove(refused, 100);
	});

	const picks = Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_000 })));

	it.prop(
		"keeps every other block of random joins of corpus examples",
		[joins, picks],
		([join, offset]) => {
			checkEveryModify(joinExamples(join), false, (index) => (index + offset) % 7 === 0);
			return true;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 100, full: 1_000 }) }, timeout: 600_000 },
	);

	it.prop(
		"keeps every other block of random joins of short blocks",
		[blockJoins, picks],
		([[blocks, joiner, lineEnding], offset]) => {
			const source = `${blocks.join(joiner)}\n`.replace(/\n/g, lineEnding);
			checkEveryModify(source, false, (index) => (index + offset) % 7 === 0);
			return true;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 100, full: 2_000 }) }, timeout: 600_000 },
	);

	it("judges every pair of short blocks as the whole document does", { timeout: 300_000 }, () => {
		const step = Depth.pick({ sample: 5, full: 1 });
		// Removing an indented empty list moves what is below it, so its pairs are in every run.
		const isKey = (pair: string): boolean => pair.startsWith("   -\n");
		const compared = pairsOf(NEAR_BLOCKS).reduce(
			(sum, pair, index) => sum + (index % step === 0 || isKey(pair) ? checkReach(pair) : 0),
			0,
		);
		assert.isAbove(compared, 10_000);
	});

	it.prop(
		"judges random joins of short blocks as the whole document does",
		[blockJoins],
		([[blocks, joiner, lineEnding]]) => {
			checkReach(`${blocks.join(joiner)}\n`.replace(/\n/g, lineEnding));
			return true;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 100, full: 2_000 }) }, timeout: 600_000 },
	);

	it.prop(
		"judges random joins of corpus examples as the whole document does",
		[joins],
		([join]) => {
			checkReach(joinExamples(join));
			return true;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 50, full: 1_000 }) }, timeout: 600_000 },
	);
});
