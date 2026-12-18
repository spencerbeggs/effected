// @module-tag hostile
// The prose view's cost in the length of one paragraph and in the number of them.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Result } from "effect";
import { MarkdownDocument, MarkdownProse } from "../../src/index.js";

const shapes: ReadonlyArray<readonly [string, (size: number) => string]> = [
	["one paragraph of escapes and links", (size) => `${"a \\* [b *c*](d) &amp; `e`. F ".repeat(size)}\n`],
	["one paragraph of email addresses", (size) => `${"a\\+ b@c.de. F ".repeat(size)}\n`],
	["one paragraph of terminators and no space", (size) => `${".!?)a".repeat(size)}\n`],
	["one paragraph of a long word", (size) => `${"a.".repeat(size)} b\n`],
	["one paragraph of openers", (size) => `${'a. (("'.repeat(size)}\n`],
	["many paragraphs", (size) => "> - one. Two\n\npara\n\n".repeat(size)],
];

describe("MarkdownProse.of cost", () => {
	it.each(shapes)("grows in proportion to %s", (label, shape) => {
		Growth.assertOrder(
			(size) => {
				const document = Result.getOrThrow(MarkdownDocument.parseResult(shape(size)));
				return () => MarkdownProse.of(document, { names: ["a"] });
			},
			{ from: 500, order: 1, label },
		);
	});
});
