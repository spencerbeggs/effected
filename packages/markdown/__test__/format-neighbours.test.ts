// What `MarkdownFormat` does where a rewritten block meets its neighbours. A block means what the lines around it let
// it mean, so each case here is one shape in which the obvious text changes another block or the block itself.
// `format.property.test.ts` holds the general rule over the corpora.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import * as Markdown from "../src/Markdown.js";
import * as MarkdownDocument from "../src/MarkdownDocument.js";
import * as MarkdownFormat from "../src/MarkdownFormat.js";
import * as MarkdownNode from "../src/MarkdownNode.js";
import * as Mdast from "../src/Mdast.js";

type FormatStyle = Extract<Parameters<typeof MarkdownFormat.FormatOptions.make>[0], object>;

/** The document as plain mdast without positions. */
const blocksOf = (source: string, { frontmatter = false }: FormatStyle): string => {
	const root = Result.getOrThrow(Markdown.parseResult(source, Markdown.ParseOptions.make({ frontmatter })));
	return JSON.stringify(Mdast.toMdast(root), (key, value) => (key === "position" ? undefined : value));
};

const SEPARATED: ReadonlyArray<readonly [name: string, style: FormatStyle, source: string, expected: string]> = [
	["a setext heading from a paragraph", { headingStyle: "setext" }, "text\n# B\n", "text\n\nB\n===\n"],
	["a setext heading from a list", { headingStyle: "setext" }, "- a\n# B\n", "- a\n\nB\n===\n"],
	["a setext heading from a quote", { headingStyle: "setext" }, "> q\n# B\n", "> q\n\nB\n===\n"],
	["a setext heading from a footnote", { headingStyle: "setext" }, "[^1]: note\n# B\n", "[^1]: note\n\nB\n===\n"],
	["a setext heading from a table", { headingStyle: "setext" }, "|a|\n|-|\n# B\n", "|a|\n|-|\n\nB\n===\n"],
	["a title-like heading from a definition", { headingStyle: "setext" }, '[f]: /u\n# "t"\n', '[f]: /u\n\n"t"\n===\n'],
	["with the document's own line ending", { headingStyle: "setext" }, "text\r\n# B\r\n", "text\r\n\r\nB\n===\r\n"],
];

const RESPELLED: ReadonlyArray<readonly [name: string, style: FormatStyle, source: string, expected: string]> = [
	["a tab-indented heading under a definition", { headingStyle: "atx" }, "[f]: /u\n\tB\n===\n", "[f]: /u\n# B\n"],
	["a code-indented heading under a definition", { headingStyle: "atx" }, "[f]: /u\n    B\n===\n", "[f]: /u\n# B\n"],
	["a heading that starts outside its quote", { headingStyle: "atx" }, "> [f]: /u\nB\n> ===\n", "> [f]: /u\n> # B\n"],
	["a heading that starts outside its item", { headingStyle: "atx" }, "- [f]: /u\nB\n  ===\n", "- [f]: /u\n  # B\n"],
	[
		"an underline that would close frontmatter",
		{ headingStyle: "setext", frontmatter: true },
		"---\n## abc\n",
		"---\nabc\n----\n",
	],
	["a heading together with its emphasis", { headingStyle: "atx", emphasisChar: "*" }, "_a_ b\n===\n", "# *a* b\n"],
	["only the opening of a fence that never closes", { fenceChar: "`" }, "~~~\nx\n    ~~~\n", "```\nx\n    ~~~\n"],
	["the bullet and not the break", { bulletChar: "-", thematicBreakChar: "-" }, "* ___\n", "- ___\n"],
	["bullets that can form no break", { bulletChar: "+" }, "+ - -\n", "+ + +\n"],
	[
		"no break that opens frontmatter",
		{ thematicBreakChar: "-", frontmatter: true },
		"***\na\n\n***\n",
		"***\na\n\n---\n",
	],
];

const LEFT: ReadonlyArray<readonly [name: string, style: FormatStyle, source: string]> = [
	["a heading whose text is raw HTML", { headingStyle: "setext" }, "# <div>\n"],
	["a heading whose text is a definition", { headingStyle: "setext" }, "# [x]: /u\n"],
	["a heading that ends in number signs", { headingStyle: "atx" }, "a #\n===\n"],
	["bullets that would form a break", { bulletChar: "-" }, "+ - -\n"],
	["a bullet that would join a break", { bulletChar: "*" }, "+ ***\n"],
	["a break that would join a bullet", { thematicBreakChar: "-" }, "- ***\n"],
	["a break that would close frontmatter", { thematicBreakChar: "-", frontmatter: true }, "---\na: 1\n\n***\n"],
	["a break under a paragraph and a bare \\r", { thematicBreakChar: "-" }, "text\r***\r"],
	["emphasis whose text is the target marker", { emphasisChar: "*" }, "foo _*_\n"],
	["emphasis that would pair with a literal marker", { emphasisChar: "_" }, "*foo _bar* baz_\n"],
	["emphasis that is part of a reference's label", { emphasisChar: "_" }, "[*foo*]\n\n[*foo*]: /u\n"],
];

/** Formatting only `part`, whose neighbours keep their spelling. */
const RANGED: ReadonlyArray<
	readonly [name: string, style: FormatStyle, source: string, part: string, expected: string]
> = [
	["sets a heading apart on both sides", { headingStyle: "setext" }, "a\n# B\n# C\n", "# B", "a\n\nB\n===\n# C\n"],
	["leaves a list where both would take the bullet", { bulletChar: "+" }, "* a\n\n- b\n", "* a", "* a\n\n- b\n"],
	["leaves a list whose neighbour has the bullet", { bulletChar: "-" }, "* a\n\n- b\n", "* a", "* a\n\n- b\n"],
	["leaves a break under a paragraph", { thematicBreakChar: "-" }, "a\n***\n\n___\n", "***", "a\n***\n\n___\n"],
	[
		"fences code above a fence",
		{ codeBlockStyle: "fenced" },
		"    a\n\n~~~\nb\n~~~\n",
		"    a",
		"```\na\n```\n\n~~~\nb\n~~~\n",
	],
	["rewrites one emphasis of two", { emphasisChar: "_" }, "*a* *b*\n", "*a*", "_a_ *b*\n"],
];

describe("MarkdownFormat.format: neighbouring blocks", () => {
	const check = (style: FormatStyle, source: string, expected: string): void => {
		const options = MarkdownFormat.FormatOptions.make(style);
		assert.strictEqual(MarkdownFormat.formatToString(source, undefined, options), expected);
		assert.strictEqual(MarkdownFormat.formatToString(expected, undefined, options), expected);
		assert.strictEqual(blocksOf(expected, style), blocksOf(source, style));
	};
	describe("sets apart", () => {
		it.each(SEPARATED)("%s", (_, style, source, expected) => check(style, source, expected));
	});
	describe("rewrites", () => {
		it.each(RESPELLED)("%s", (_, style, source, expected) => check(style, source, expected));
	});
	describe("leaves", () => {
		it.each(LEFT)("%s", (_, style, source) => check(style, source, source));
	});
	describe("in a range", () => {
		it.each(RANGED)("%s", (_, style, source, part, expected) => {
			const range = { offset: source.indexOf(part), length: part.length };
			const options = MarkdownFormat.FormatOptions.make(style);
			assert.strictEqual(MarkdownFormat.formatToString(source, range, options), expected);
			assert.strictEqual(blocksOf(expected, style), blocksOf(source, style));
		});
	});
});

const text = (value: string): MarkdownNode.Text => MarkdownNode.Text.make({ value });
const paragraph = MarkdownNode.Paragraph.make({ children: [text("n")] });
const item = MarkdownNode.ListItem.make({ children: [paragraph] });
const bullets = MarkdownNode.List.make({ ordered: false, children: [item] });
const numbers = (start: number): MarkdownNode.List =>
	MarkdownNode.List.make({ ordered: true, start, children: [item] });
const code = MarkdownNode.Code.make({ value: "n" });
const tag = MarkdownNode.Html.make({ value: "<a>" });
const comment = MarkdownNode.Html.make({ value: "<!-- c -->" });
const openComment = MarkdownNode.Html.make({ value: "<!-- c" });
const heading = MarkdownNode.Heading.make({ depth: 2, children: [text("n")] });
const pipe = MarkdownNode.InlineCode.make({ value: "a|b" });
const escapedPipe = MarkdownNode.InlineCode.make({ value: "a\\|b" });
const twoBackslashes = MarkdownNode.InlineCode.make({ value: "a\\\\|b" });
const escapedPipeTag = MarkdownNode.Html.make({ value: '<a t="\\|">' });
const twoItems = MarkdownNode.List.make({ ordered: false, children: [item, item] });
const dashes = MarkdownNode.ThematicBreak.make({ markerChar: "-" });

type Replacement = MarkdownNode.MarkdownNode | string;
type Path = ReadonlyArray<number>;

const WRITTEN: ReadonlyArray<
	readonly [name: string, source: string, path: Path, replacement: Replacement, expected: string]
> = [
	["a paragraph above a paragraph", "# A\ntext\n", [0], paragraph, "n\n\ntext\n"],
	["a paragraph below a paragraph", "text\n# A\n", [1], paragraph, "text\n\nn\n"],
	["a paragraph in a quote", "> # A\n> text\n", [0, 0], paragraph, "> n\n>\n> text\n"],
	["with the document's own line ending", "# A\r\ntext\r\n", [0], "n", "n\r\n\r\ntext\r\n"],
	["a list that starts at 2 below a definition", "[f]: /u\n# A\n", [1], numbers(2), "[f]: /u\n\n2. n\n"],
	["indented code below a definition", "[f]: /u\n# A\n", [1], code, "[f]: /u\n\n    n\n"],
	["raw HTML below a definition", "[f]: /u\n# A\n", [1], tag, "[f]: /u\n\n<a>\n"],
	["raw HTML above a paragraph", "# A\ntext\n", [0], tag, "<a>\n\ntext\n"],
	["a break below a paragraph", "text\n# A\n", [1], dashes, "text\n\n---\n"],
	["a paragraph above a table", "text\n|a|\n|-|\n", [0], "n", "n\n|a|\n|-|\n"],
	["a list with another bullet", "- a\n\n# B\n", [1], bullets, "- a\n\n* n\n"],
	["a list with another delimiter", "1. a\n\n# B\n", [1], numbers(1), "1. a\n\n1) n\n"],
	["code fenced below a list", "- a\n\n# B\n", [1], code, "- a\n\n```\nn\n```\n"],
	["a break of another character in an item", "- a\n", [0, 0, 0], dashes, "- ___\n"],
	["code without the target's own indentation", "  # C\n", [0], code, "    n\n"],
	["text in an item whose last child ends the line", "+ - -\n+\n", [0, 0, 0], "n", "+ n\n+\n"],
	["text where the target starts inside a tab", "-\t\tfoo\n", [0, 0, 0], "n", "- n\n"],
	["a pipe in a cell", "|a|\n|-|\n", [0, 0, 0], pipe, "|`a\\|b`|\n|-|\n"],
	["text for a list with an empty item in a quote", "> -\n>\n", [0, 0], "n", "> n\n>\n"],
	["a list for one with an empty item in a quote", "> -\n>\n> # H\n", [0, 0], bullets, "> - n\n>\n> # H\n"],
	["text for a numbered list with an empty item", "> # H\n>\n> 1.\n> \n", [0, 1], "n", "> # H\n>\n> n\n> \n"],
	["text for a list in a quote in an item", "- > -\n  >\n", [0, 0, 0, 0], "n", "- > n\n  >\n"],
	["a list above indented code, further in than the code", "# A\n\n    code\n", [0], bullets, "   - n\n\n    code\n"],
	["a list above indented raw HTML", "text\n\n   <div>\n", [0], bullets, "- n\n<div>\n"],
	["indented code behind a bare quote marker", ">text\n", [0, 0], code, ">     n\n"],
	["nothing for the first block of an item", "- # A\n\n  text\n<a>\n", [0, 0, 0], "", "- \n  text\n<a>\n"],
	["nothing for an indented empty list above an item", "   -\n* b\n\n  c\n", [0], "", "   \n* b\n\n  c\n"],
	["nothing for an indented empty list above a nested one", "  -\n* b\n  * c\n", [0], "", "  \n* b\n  * c\n"],
	["nothing for an indented empty list above a fence", "   -\n```\n  x\n```\n", [0], "", "   \n```\n  x\n```\n"],
	["a cell that starts with a pipe", "|a|b|\n|-|-|\n|\\|\\||c|\n", [0, 1, 0], "n", "|a|b|\n|-|-|\n|n|c|\n"],
	["a cell that is one pipe", "|a|\n|-|\n|\\||\n", [0, 1, 0], "n", "|a|\n|-|\n|n|\n"],
	["nothing for a cell that starts with a pipe", "|a|\n|-|\n|\\|*q*|\n", [0, 1, 0], "", "|a|\n|-|\n||\n"],
	["text under a break above a pipe", "a\\\n|x **b**\n", [0, 3], "n", "a\\\n|x n\n"],
	["text for a list that ends in a lazy line", "> a\n> - b\nlazy\n", [0, 1], "n", "> a\n>\n> n\n"],
	["text for a break in a quote", "> a  \n> b\n", [0, 0, 1], "n", "> anb\n"],
	["nothing for a break in a quote", "> a\\\n> b\n", [0, 0, 1], "", "> ab\n"],
	["text for a break in a quote with CRLF", "> a  \r\n> b\r\n", [0, 0, 1], "n", "> anb\r\n"],
	["text for a break with CRLF", "a\\\r\nb\r\n", [0, 1], "n", "anb\r\n"],
	["text for a break above a literal quote marker", "> > a  \n>     > b\n", [0, 0, 0, 1], "n", "> > an> b\n"],
	["text for a break above an indented line", "a  \n    > b\n", [0, 1], "n", "an> b\n"],
	["nothing for a break behind a dash", "[f]: /u\n-   \n  a\n", [1, 1], "", "[f]: /u\n-a\n"],
	["text that ends its line in a quote", "> a\n> *b*\n", [0, 0, 0], "n", "> n*b*\n"],
	["text that ends its line in a quote with CRLF", "> a\r\n> *b*\r\n", [0, 0, 0], "n", "> n*b*\r\n"],
	["text that ends its line above an indented one", "a\n   *b*\n", [0, 0], "n", "n*b*\n"],
	[
		"nothing for a line above indented code marks",
		"a\\\nb\n    ```\n    c\n    ```\n",
		[0, 2],
		"",
		"a\\\n    ```\n    c\n    ```\n",
	],
	["nothing for the line between a pipe and a table", "a \\| b\n<a>\n|x|\n|-|\n", [0, 1], "", "a \\| b\n\n|x|\n|-|\n"],
	["text with a pipe above a table", "x\n|a|\n|-|\n", [0, 0], "a | b", "a \\| b\n|a|\n|-|\n"],
	["text with a pipe for markup above a table", "see **y**\n|a|\n|-|\n", [0, 1], "a|b", "see a\\|b\n|a|\n|-|\n"],
	["a pipe above a table in a quote", "> x\n> |a|\n> |-|\n", [0, 0, 0], "|", "> \\|\n> |a|\n> |-|\n"],
	["a backslash and a pipe above a table", "x\n|a|\n|-|\n", [0, 0], "\\|", "\\\\\\|\n|a|\n|-|\n"],
	["text with a pipe beside code above a table", "x `y`\n|a|\n|-|\n", [0, 0], "a | b", "a \\| b`y`\n|a|\n|-|\n"],
	["text with a pipe in a link above a table", "[x](/u)\n|a|\n|-|\n", [0, 0, 0], "a|b", "[a\\|b](/u)\n|a|\n|-|\n"],
	["text for a line that is a literal quote marker", "see\n    >\n\nnext\n", [0, 0], "n", "n\n\nnext\n"],
	["text for a table under a pipe", "a \\| b\n|x|\n|-|\n", [1], "n", "a \\| b\n\nn\n"],
	[
		"text for a table under a pipe and an escaped code mark",
		"a \\| \\` \\[b\n|x|\n|-|\n",
		[1],
		"n",
		"a \\| \\` \\[b\n\nn\n",
	],
	["text for a table under a pipe and a link", "a \\| [b](/u)\n|x|\n|-|\n", [1], "n", "a \\| [b](/u)\n\nn\n"],
	["text with a backslash and a pipe in a cell", "|a|\n|-|\n|x|\n", [0, 1, 0, 0], "\\|", "|a|\n|-|\n|\\\\\\||\n"],
	[
		"code with two backslashes and a pipe in a cell",
		"|a|\n|-|\n|x|\n",
		[0, 1, 0, 0],
		twoBackslashes,
		"|a|\n|-|\n|`a\\\\\\|b`|\n",
	],
	[
		"a pipe between two links in a cell",
		"|a|\n|-|\n|www.a.b www.c.d|\n",
		[0, 1, 0, 1],
		"|",
		"|a|\n|-|\n|www.a.b\\|www.c.d|\n",
	],
	["text with a pipe for a cell", "|a|\n|-|\n|x|\n", [0, 1, 0], "a|b", "|a|\n|-|\n|a\\|b|\n"],
	["a pipe in a one-column row", "|a|\n|-|\ntext\n", [0, 1, 0, 0], pipe, "|a|\n|-|\n`a\\|b`\n"],
	["text for an escaped pipe in a cell", "|a|\n|-|\n|**\\|**|\n", [0, 1, 0, 0, 0], "n", "|a|\n|-|\n|**n**|\n"],
	["nothing for one of two blocks, which tightens the item", "- a\n\n  b\n", [0, 0, 1], "", "- a\n\n  \n"],
];

const LOSES_TEXT = "would lose some of its text to its markup";

const REFUSED: ReadonlyArray<
	readonly [name: string, source: string, path: Path, replacement: Replacement, reason: string]
> = [
	["nothing between two like lists", "- a\n\n# B\n\n- c\n", [1], "", "the list on line 5 would no longer be a block"],
	["nothing between two like numbered lists", "1. a\n\nb\n\n2. c\n", [1], "", "the list on line 5 would no longer be"],
	["nothing between indented code", "    a\n\nb\n\n    c\n", [1], "", "the code on line 5 would no longer be a block"],
	[
		"nothing between a footnote and indented code",
		"[^1]: a\n\nb\n\n    c\n",
		[1],
		"",
		"the code on line 5 would no longer be a block",
	],
	[
		"two items above indented code",
		"# A\n\n    code\n",
		[0],
		twoItems,
		"the code on line 3 would no longer be a block",
	],
	["a second paragraph in a tight item", "- a\n  # C\n", [0, 0, 1], paragraph, "the paragraph on line 1 would take in"],
	["a heading beside a checkbox", "- [x] a\n", [0, 0, 0], heading, "it would not be read there as what it is"],
	[
		"a definition that keeps a line text",
		"[f]: /u\n<a>\n",
		[0],
		heading,
		"the paragraph on line 2 would be read as html",
	],
	["no text above a line of dashes", "B\n---\n", [0, 0], "", "the heading that holds the target would no longer be"],
	[
		"no text between indented code, above a heading of two lines",
		"    a\n\nb\n\n    c\n\nH\n--\nd\n",
		[1, 0],
		"",
		"the paragraph that holds the target would no longer be",
	],
	["text for a cell the row ends before", "a | b\n-|-\nx", [0, 1, 1], "q", "the row ends before the tableCell"],
	[
		"a tag as the only text",
		"text\n",
		[0, 0],
		tag,
		"the paragraph that holds the target would be read as an HTML block",
	],
	["a comment with text behind it", "text **b**\n", [0, 0], comment, "would be read as an HTML block"],
	[
		"a comment above a heading of two lines",
		"# [x]: /u\n\nB\n===\n",
		[0],
		openComment,
		"the heading on line 3 would no longer",
	],
	[
		"nothing for the line between code with a pipe and a table",
		"`a\\|b`\n<a>\n|x|\n|-|\n",
		[0, 2],
		"",
		"would lose some of its text",
	],
	["code with a backslash and a pipe in a cell", "|a|\n|-|\n|x|\n", [0, 1, 0, 0], escapedPipe, LOSES_TEXT],
	["code with a backslash and a pipe for a cell", "|a|\n|-|\n|x|\n", [0, 1, 0], escapedPipe, LOSES_TEXT],
	["a tag with a backslash and a pipe in a cell", "|a|\n|-|\n|x|\n", [0, 1, 0, 0], escapedPipeTag, LOSES_TEXT],
	["a tag with a backslash and a pipe for a cell", "|a|\n|-|\n|x|\n", [0, 1, 0], escapedPipeTag, LOSES_TEXT],
	[
		"code with a backslash and a pipe above a line of code marks and a table",
		"*x*\n``\ny\n``\n|a|\n|-|\n",
		[0, 0],
		escapedPipe,
		LOSES_TEXT,
	],
	[
		"code with a backslash and a pipe above a table",
		"x\n|a|\n|-|\n",
		[0, 0],
		escapedPipe,
		"would lose some of its text",
	],
	[
		"a pipe in a label that is defined, above a table",
		"[x][]\n|a|\n|-|\n\n[x]: /u\n[a\\|b]: /u\n",
		[0, 0, 0],
		"a|b",
		"would lose some of its text",
	],
	["text for a table under code with a pipe", "`a\\|b`\n|x|\n|-|\n", [1], "n", "the paragraph on line 1 would take in"],
	[
		"text for a table under a label with a pipe",
		"[a\\|b]\n|x|\n|-|\n",
		[1],
		"n",
		"the paragraph on line 1 would take in",
	],
	["several lines in a quote", "> a\n", [0, 0], twoItems, "a multi-line replacement cannot be spliced"],
];

const nodeAt = (root: MarkdownNode.MarkdownNode, path: Path): MarkdownNode.MarkdownNode => {
	let node = root;
	for (const index of path) {
		const child = "children" in node ? node.children[index] : undefined;
		if (child === undefined) throw new Error(`no node at ${path.join(".")}`);
		node = child;
	}
	return node;
};

describe("MarkdownFormat.modify: neighbouring blocks", () => {
	describe("writes", () => {
		it.effect.each(WRITTEN)("%s", ([, source, path, replacement, expected]) =>
			Effect.gen(function* () {
				const document = yield* MarkdownDocument.parse(source);
				const modified = yield* MarkdownFormat.modifyToString(document, nodeAt(document.root, path), replacement);
				assert.strictEqual(modified, expected);
			}),
		);
	});

	// The rule compares the other blocks. That the paragraph is no paragraph is the caller's to see, by the TSDoc.
	it.effect("writes a paragraph that starts with raw HTML, which is read as an HTML block", () =>
		Effect.gen(function* () {
			const document = yield* MarkdownDocument.parse("x\n\ny\n");
			const replacement = MarkdownNode.Paragraph.make({
				children: [MarkdownNode.Html.make({ value: "<div>" }), text(" text")],
			});
			const modified = yield* MarkdownFormat.modifyToString(document, nodeAt(document.root, [0]), replacement);
			assert.strictEqual(modified, "<div> text\n\ny\n");
			const { root } = yield* MarkdownDocument.parse(modified);
			assert.deepStrictEqual(
				root.children.map(({ type }) => type),
				["html", "paragraph"],
			);
		}),
	);

	describe("refuses", () => {
		it.effect.each(REFUSED)("%s", ([, source, path, replacement, reason]) =>
			Effect.gen(function* () {
				const document = yield* MarkdownDocument.parse(source);
				const target = nodeAt(document.root, path);
				const error = yield* Effect.flip(MarkdownFormat.modify(document, target, replacement));
				assert.strictEqual(error.code, "UnsupportedTarget");
				assert.strictEqual(error.offset, target.position.start.offset);
				assert.include(error.detail, reason);
			}),
		);
	});

	it.effect.each([
		["gfm", "n\n|a|\n|-|\n"],
		["commonmark", "n\n\n|a|\n|-|\n"],
	] as const)("judges by the dialect the document was parsed in: %s", ([dialect, expected]) =>
		Effect.gen(function* () {
			const options = Markdown.ParseOptions.make({ dialect });
			const document = yield* MarkdownDocument.parse("# A\n|a|\n|-|\n", options);
			assert.strictEqual(yield* MarkdownFormat.modifyToString(document, nodeAt(document.root, [0]), "n"), expected);
		}),
	);

	it.effect("writes code with a backslash and a pipe where the dialect has no table", () =>
		Effect.gen(function* () {
			const document = yield* MarkdownDocument.parse(
				"|a|\n|-|\n**x**\n",
				Markdown.ParseOptions.make({ dialect: "commonmark" }),
			);
			const modified = yield* MarkdownFormat.modifyToString(document, nodeAt(document.root, [0, 1]), escapedPipe);
			assert.strictEqual(modified, "|a|\n|-|\n`a\\|b`\n");
		}),
	);

	it.effect("modifies a document that was built and not parsed", () =>
		Effect.gen(function* () {
			const parsed = yield* MarkdownDocument.parse("# A\ntext\n");
			const { source, root, diagnostics, definitions } = parsed;
			const built = MarkdownDocument.MarkdownDocument.make({ source, root, diagnostics, definitions });
			const modified = yield* MarkdownFormat.modifyToString(built, nodeAt(built.root, [0]), paragraph);
			assert.strictEqual(modified, "n\n\ntext\n");
		}),
	);
});
