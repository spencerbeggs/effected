// @module-tag hostile
// How the cost of `MarkdownFormat` grows with the document. Both operations read text again to judge an edit: `format`
// the block it rewrites, once per block, and `modify` those around its target, a fixed number of times. Where no line
// below the target stands apart from it, that is the whole document. Four times the document must cost about four times
// the CPU time. `format-neighbours.test.ts` holds the answers.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Effect, Result } from "effect";
import * as MarkdownDocument from "../src/MarkdownDocument.js";
import * as MarkdownFormat from "../src/MarkdownFormat.js";
import * as MarkdownNode from "../src/MarkdownNode.js";

type FormatStyle = Parameters<typeof MarkdownFormat.FormatOptions.make>[0];

const DOCUMENTS: ReadonlyArray<readonly [name: string, style: FormatStyle, block: string, from: number]> = [
	["setext headings under paragraphs", { headingStyle: "setext" }, "text\n# B\n", 1_000],
	["setext headings under definitions", { headingStyle: "setext" }, "[f]: /u\n# B\n", 1_000],
	["atx headings under definitions", { headingStyle: "atx" }, "[f]: /u\n\tB\n===\n", 1_000],
	["bullets and breaks on one line", { bulletChar: "-", thematicBreakChar: "-" }, "+ + ***\n\ntext\n\n", 1_000],
	["emphasis in many paragraphs", { emphasisChar: "_" }, "a *b* c\n\n", 1_000],
	["emphasis in one paragraph", { emphasisChar: "_" }, "a *b* c\n", 1_000],
	["emphasis that must stay, in one paragraph", { emphasisChar: "_" }, "*foo _bar* baz_\n", 1_000],
	["breaks after an open frontmatter fence", { thematicBreakChar: "-", frontmatter: true }, "---\n\n***\n\n", 1_000],
];

describe("MarkdownFormat.format: growth", () => {
	it.each(DOCUMENTS)("formats %s in linear time", (_, style, block, from) => {
		const options = MarkdownFormat.FormatOptions.make(style);
		Growth.assertOrder(
			(count) => {
				const source = block.repeat(count);
				return () => MarkdownFormat.format(source, undefined, options);
			},
			{ from, order: 1 },
		);
	});
});

describe("MarkdownFormat.modify: growth", () => {
	const paragraph = MarkdownNode.Paragraph.make({ children: [MarkdownNode.Text.make({ value: "n" })] });
	const list = MarkdownNode.List.make({
		ordered: false,
		children: [1, 2].map(() => MarkdownNode.ListItem.make({ children: [paragraph] })),
	});

	it.each([
		["a replacement that needs a blank line", "text\n\n", paragraph, "Success"],
		["a replacement that is refused", "    code\n\n", list, "Failure"],
		["a replacement above an unbroken run", "[f]: /u\n", paragraph, "Success"],
	] as const)("judges %s in linear time", (_, block, replacement, outcome) => {
		Growth.assertOrder(
			(count) => {
				const document = Result.getOrThrow(MarkdownDocument.parseResult(`# A\n${block.repeat(count)}`));
				const [heading] = document.root.children;
				assert.isDefined(heading);
				const modify = () => Effect.runSyncExit(MarkdownFormat.modify(document, heading, replacement));
				assert.strictEqual(modify()._tag, outcome);
				return modify;
			},
			{ from: 1_000, order: 1 },
		);
	});
});
