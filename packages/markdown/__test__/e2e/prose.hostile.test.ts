// @module-tag hostile
// The prose view's cost in the length of one paragraph and in the number of them.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Result } from "effect";
import { wordBounds } from "../../src/internal/words.js";
import * as MarkdownDocument from "../../src/MarkdownDocument.js";
import * as MarkdownProse from "../../src/MarkdownProse.js";

const shapes: ReadonlyArray<readonly [string, (size: number) => string]> = [
	["one paragraph of escapes and links", (size) => `${"a \\* [b *c*](d) &amp; `e`. F ".repeat(size)}\n`],
	["one paragraph of email addresses", (size) => `${"a\\+ b@c.de. F ".repeat(size)}\n`],
	["one paragraph of terminators and no space", (size) => `${".!?)a".repeat(size)}\n`],
	["one paragraph of a long word", (size) => `${"a.".repeat(size)} b\n`],
	["one paragraph of openers", (size) => `${'a. (("'.repeat(size)}\n`],
	["many paragraphs", (size) => "> - one. Two\n\npara\n\n".repeat(size)],
];

describe("MarkdownProse.fromDocument cost", () => {
	it.each(shapes)("grows in proportion to %s", (label, shape) => {
		Growth.assertOrder(
			(size) => {
				const document = Result.getOrThrow(MarkdownDocument.parseResult(shape(size)));
				return () => MarkdownProse.fromDocument(document, { names: ["a"] });
			},
			{ from: 500, order: 1, label },
		);
	});
});

const words: ReadonlyArray<readonly [string, (size: number) => string]> = [
	["prose and code", (size) => "a `b`'s don't c. ".repeat(size)],
	["one long word", (size) => "a.".repeat(size)],
	["unfinished joins", (size) => "a+-".repeat(size)],
	["unfinished URLs", (size) => "a://".repeat(size)],
	["URLs that end in punctuation", (size) => `${"a://b)) ".repeat(size)}a://${")".repeat(size)}`],
	["one URL of many parts", (size) => `a://${"b/?".repeat(size)}`],
	["underscores", (size) => "_://".repeat(size)],
];

describe("MarkdownProse.Paragraph cost", () => {
	const paragraphOf = (source: string) =>
		MarkdownProse.fromDocument(Result.getOrThrow(MarkdownDocument.parseResult(`${source}\n`))).paragraphs[0];

	it.each(words)("words grows in proportion to %s", (label, shape) => {
		Growth.assertOrder(
			(size) => {
				const paragraph = paragraphOf(shape(size));
				return () => paragraph?.words();
			},
			{ from: 2_000, order: 1, label },
		);
	});

	it("isVerbatim grows in proportion to the span", () => {
		Growth.assertOrder(
			(size) => {
				const paragraph = paragraphOf("a [b](c) ".repeat(size));
				const length = paragraph?.text.length ?? 0;
				return () => paragraph?.isVerbatim({ offset: 0, length });
			},
			{ from: 2_000, order: 1, label: "isVerbatim" },
		);
	});

	it("reads a word of ten million joined letters", () => {
		const size = 20_000_000;
		assert.deepStrictEqual(wordBounds("a.".repeat(size / 2), []), [{ offset: 0, length: size - 1, code: false }]);
	});
});
