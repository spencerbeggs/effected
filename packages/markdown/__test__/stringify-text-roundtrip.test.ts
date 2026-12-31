// The text round trip (#1646): serialize a text node, parse the output, and
// get back one text node holding the same value. Two faults broke it — a bare
// carriage return, which the parser reads as a line ending, escaped as if it
// were content; and whitespace at the end of a line, which the parser strips
// or reads as a hard break. Each case here asserts the VALUE survives, not
// the bytes, so the spelling stays an implementation detail; the few byte
// pins at the end document the escape form chosen.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Markdown from "../src/Markdown.js";
import * as MarkdownNode from "../src/MarkdownNode.js";

const span = (): MarkdownNode.Position =>
	MarkdownNode.Position.make({
		start: MarkdownNode.Point.make({ line: 1, column: 1, offset: 0 }),
		end: MarkdownNode.Point.make({ line: 1, column: 1, offset: 0 }),
	});

const text = (value: string, literal = false): MarkdownNode.Text =>
	MarkdownNode.Text.make({ value, position: span(), ...(literal ? { escapeStyle: "literal" as const } : {}) });

const rootOf = (...children: ReadonlyArray<MarkdownNode.Root["children"][number]>): MarkdownNode.Root =>
	MarkdownNode.Root.make({ children, position: span() });

const paragraph = (...children: MarkdownNode.Paragraph["children"][number][]): MarkdownNode.Paragraph =>
	MarkdownNode.Paragraph.make({ children, position: span() });

const emit = (root: MarkdownNode.Root): string => {
	const result = Markdown.stringifyResult(root);
	if (Result.isFailure(result)) {
		assert.fail(`stringify failed: ${result.failure.message}`);
	}
	return result.success;
};

const parse = (source: string): MarkdownNode.Root => {
	const result = Markdown.parseResult(source);
	if (Result.isFailure(result)) {
		assert.fail(`parse failed: ${result.failure.message}`);
	}
	return result.success;
};

/**
 * Emit `children` as the only block and re-parse it: the block must come back
 * as `type`, and its phrasing must be exactly `expected` (types and values).
 */
const roundTrip = (
	block: MarkdownNode.Root["children"][number],
	read: (root: MarkdownNode.Root) => ReadonlyArray<{ readonly type: string; readonly value?: string }> | undefined,
	expected: ReadonlyArray<{ readonly type: string; readonly value?: string }>,
): void => {
	const emitted = emit(rootOf(block));
	const reparsed = parse(emitted);
	const label = `emitted: ${JSON.stringify(emitted)}`;
	assert.strictEqual(reparsed.children.length, 1, label);
	const phrasing = read(reparsed);
	assert.isDefined(phrasing, label);
	assert.deepStrictEqual(
		phrasing?.map((node) => (node.value === undefined ? { type: node.type } : { type: node.type, value: node.value })),
		expected.map((node) => (node.value === undefined ? { type: node.type } : { type: node.type, value: node.value })),
		label,
	);
};

const paragraphPhrasing = (root: MarkdownNode.Root) => {
	const block = root.children[0];
	return block?.type === "paragraph" ? block.children : undefined;
};

const headingPhrasing = (root: MarkdownNode.Root) => {
	const block = root.children[0];
	return block?.type === "heading" ? block.children : undefined;
};

const cellPhrasing = (root: MarkdownNode.Root) => {
	const block = root.children[0];
	return block?.type === "table" ? block.children[0]?.children[0]?.children : undefined;
};

const textOnly = (value: string) => [{ type: "text", value }];

/** One text node in a paragraph comes back as one text node with the same value. */
const paragraphText = (value: string): void => roundTrip(paragraph(text(value)), paragraphPhrasing, textOnly(value));

const LINE_ENDINGS = ["\r\n", "\r", "\n"] as const;
const WHITESPACE = [" ", "  ", "\t", " \t", "\t "] as const;

describe("Markdown.stringify — the text round trip (#1646)", () => {
	describe("line endings", () => {
		for (const eol of LINE_ENDINGS) {
			const name = JSON.stringify(eol);
			it(`${name} before a heading marker`, () => paragraphText(`a${eol}# b`));
			it(`${name} before a bullet marker`, () => paragraphText(`a${eol}- b`));
			it(`${name} before an ordered marker`, () => paragraphText(`a${eol}1. b`));
			it(`${name} before a blockquote marker`, () => paragraphText(`a${eol}> b`));
			it(`${name} before a setext underline`, () => paragraphText(`a${eol}===`));
			it(`${name} before a fence`, () => paragraphText(`a${eol}\`\`\`b`));
			it(`${name} doubled`, () => paragraphText(`a${eol}${eol}b`));
			it(`${name} alone`, () => paragraphText(eol));
			it(`${name} at the value's start`, () => paragraphText(`${eol}a`));
			it(`${name} at the value's end`, () => paragraphText(`a${eol}`));
		}
		it("a lone \\r between two \\n", () => paragraphText("a\n\r\nb"));
		it("a \\r\\r pair", () => paragraphText("a\r\rb"));
	});

	describe("whitespace around interior line endings", () => {
		for (const eol of LINE_ENDINGS) {
			for (const ws of WHITESPACE) {
				const name = `${JSON.stringify(ws)} + ${JSON.stringify(eol)}`;
				it(`${name}: trailing before the line ending`, () => paragraphText(`a${ws}${eol}b`));
				it(`${name}: leading after the line ending`, () => paragraphText(`a${eol}${ws}b`));
				it(`${name}: on both sides`, () => paragraphText(`a${ws}${eol}${ws}b`));
			}
		}
		it("two trailing spaces and a newline do not become a hard break", () => paragraphText("a  \nb"));
		it("a value holding only spaces and a newline", () => paragraphText("  \n"));
	});

	describe("whitespace at the node's edges", () => {
		for (const ws of WHITESPACE) {
			const name = JSON.stringify(ws);
			it(`${name} leading`, () => paragraphText(`${ws}a`));
			it(`${name} trailing`, () => paragraphText(`a${ws}`));
			it(`${name} on both edges`, () => paragraphText(`${ws}a${ws}`));
			it(`${name} as the whole value`, () => paragraphText(ws));
		}
		it("a value of every whitespace kind and line ending", () => paragraphText(" \t\r\n \t\n\r "));
	});

	describe("whitespace at a sibling's edge", () => {
		it("trailing spaces before a newline in the next text sibling", () =>
			roundTrip(paragraph(text("a  "), text("\nb")), paragraphPhrasing, textOnly("a  \nb")));
		it("trailing spaces before a hard break", () =>
			roundTrip(paragraph(text("a  "), MarkdownNode.Break.make({ position: span() }), text("b")), paragraphPhrasing, [
				{ type: "text", value: "a  " },
				{ type: "break" },
				{ type: "text", value: "b" },
			]));
		it("trailing spaces before a spaces hard break", () =>
			roundTrip(
				paragraph(text("a  "), MarkdownNode.Break.make({ breakStyle: "spaces", position: span() }), text("b")),
				paragraphPhrasing,
				[{ type: "text", value: "a  " }, { type: "break" }, { type: "text", value: "b" }],
			));
		it("a newline before a spaces hard break", () =>
			roundTrip(
				paragraph(text("a\n"), MarkdownNode.Break.make({ breakStyle: "spaces", position: span() }), text("b")),
				paragraphPhrasing,
				[{ type: "text", value: "a\n" }, { type: "break" }, { type: "text", value: "b" }],
			));
		it("a trailing space before a newline in a sibling after a non-text inline", () =>
			roundTrip(
				paragraph(MarkdownNode.Emphasis.make({ children: [text("a")], position: span() }), text(" "), text("\nb")),
				paragraphPhrasing,
				[{ type: "emphasis" }, { type: "text", value: " \nb" }],
			));
		it("leading whitespace after a hard break", () =>
			roundTrip(paragraph(text("a"), MarkdownNode.Break.make({ position: span() }), text("  b")), paragraphPhrasing, [
				{ type: "text", value: "a" },
				{ type: "break" },
				{ type: "text", value: "  b" },
			]));
		it("whitespace before emphasis is content, not a line end", () =>
			roundTrip(
				paragraph(text("a "), MarkdownNode.Emphasis.make({ children: [text("b")], position: span() })),
				paragraphPhrasing,
				[{ type: "text", value: "a " }, { type: "emphasis" }],
			));
	});

	describe("single-line containers", () => {
		const heading = (value: string): MarkdownNode.Heading =>
			MarkdownNode.Heading.make({ depth: 2, children: [text(value)], position: span() });
		const table = (value: string): MarkdownNode.Table =>
			MarkdownNode.Table.make({
				children: [
					MarkdownNode.TableRow.make({
						children: [MarkdownNode.TableCell.make({ children: [text(value)], position: span() })],
						position: span(),
					}),
				],
				position: span(),
			});
		for (const value of [" a", "a ", "\ta\t", "  ", "a\rb", "a\r# b"]) {
			const name = JSON.stringify(value);
			it(`heading ${name}`, () => roundTrip(heading(value), headingPhrasing, textOnly(value)));
			it(`table cell ${name}`, () => roundTrip(table(value), cellPhrasing, textOnly(value)));
		}
	});

	describe("literal text keeps the block-structure defense", () => {
		for (const eol of ["\r\n", "\r"] as const) {
			it(`${JSON.stringify(eol)} before a heading marker`, () =>
				roundTrip(paragraph(text(`a${eol}# b`, true)), paragraphPhrasing, textOnly(`a${eol}# b`)));
		}
	});

	describe("the escape form", () => {
		// A carriage return has no raw spelling that keeps the value — the parser
		// normalizes every line ending to `\n` — so it is always the numeric
		// reference, the form the serializer already uses for `&#10;`, `&#9;` and
		// `&#32;`. Whitespace at a block's edge is spelled the same way, the edge
		// character only, as mdast-util-to-markdown's `unsafe` patterns do. A
		// space before a newline cannot be: a soft break strips the spaces before
		// it even when spelled `&#32;` (commonmark.js's `parseNewline` reads the
		// decoded text), so there the newline takes the reference.
		it("a bare carriage return", () => assert.strictEqual(emit(rootOf(paragraph(text("a\r# b")))), "a&#13;# b\n"));
		it("a CRLF pair", () => assert.strictEqual(emit(rootOf(paragraph(text("a\r\nb")))), "a&#13;\nb\n"));
		it("two trailing spaces before a newline", () =>
			assert.strictEqual(emit(rootOf(paragraph(text("a  \nb")))), "a  &#10;b\n"));
		it("a tab before a newline stays raw", () =>
			assert.strictEqual(emit(rootOf(paragraph(text("a\t\nb")))), "a\t\nb\n"));
		it("whitespace at a heading's edges", () =>
			assert.strictEqual(
				emit(rootOf(MarkdownNode.Heading.make({ depth: 1, children: [text(" a ")], position: span() }))),
				"# &#32;a&#32;\n",
			));
		it("a trailing tab at the paragraph end", () =>
			assert.strictEqual(emit(rootOf(paragraph(text("a\t")))), "a&#9;\n"));
		it("ordinary prose is unchanged", () =>
			assert.strictEqual(emit(rootOf(paragraph(text("a b\nc d")))), "a b\nc d\n"));
	});
});
