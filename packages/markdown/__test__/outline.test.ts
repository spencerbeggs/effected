import { assert, describe, it } from "@effect/vitest";
import { Equal, Result } from "effect";
import * as Markdown from "../src/Markdown.js";
import * as MarkdownDocument from "../src/MarkdownDocument.js";
import * as MarkdownEdit from "../src/MarkdownEdit.js";
import * as MarkdownOutline from "../src/MarkdownOutline.js";

const parse = (source: string, options?: Markdown.ParseOptions): MarkdownDocument.MarkdownDocument =>
	Result.getOrThrow(MarkdownDocument.parseResult(source, options));
const outlineOf = (source: string, options?: Markdown.ParseOptions): MarkdownOutline.MarkdownOutline =>
	MarkdownOutline.fromDocument(parse(source, options));

/** The tree as nested `[slug, children]` pairs. */
type Tree = ReadonlyArray<readonly [string, Tree]>;
const tree = (sections: ReadonlyArray<MarkdownOutline.Section>): Tree =>
	sections.map((section) => [section.slug, tree(section.children)]);

const NOTHING = {
	orderedList: false,
	unorderedList: false,
	table: false,
	codeFence: false,
	link: false,
	empty: false,
};

const insert = (source: string, insertion: MarkdownOutline.Insertion, options?: Markdown.ParseOptions): string =>
	MarkdownEdit.applyAll(source, [Result.getOrThrow(outlineOf(source, options).insertSectionResult(insertion))]);

describe("MarkdownOutline.fromDocument", () => {
	it("nests each heading under the nearest shallower one, across skipped depths", () => {
		assert.deepStrictEqual(tree(outlineOf("### c\n\n# a\n\n### a3\n\n## a2\n\n### a23\n\n# b\n").sections), [
			["c", []],
			[
				"a",
				[
					["a3", []],
					["a2", [["a23", []]]],
				],
			],
			["b", []],
		]);
	});

	it("reads setext headings, and gives repeated headings the slugs headingSlugs gives them", () => {
		const document = parse("Dup\n===\n\n> # Dup\n\nDup\n---\n\n# Dup\n");
		const outline = MarkdownOutline.fromDocument(document);
		assert.deepStrictEqual(document.headingSlugs, ["dup", "dup-1", "dup-2", "dup-3"]);
		assert.deepStrictEqual(tree(outline.sections), [
			["dup", [["dup-2", []]]],
			["dup-3", []],
		]);
	});

	it("carries the ranges MarkdownDocument.Section does, and the section's own content apart", () => {
		const source = "intro\n\n# A\n\nown\n\n## B\n\nsub\n";
		const document = parse(source);
		const { sections, preamble } = MarkdownOutline.fromDocument(document);
		const [a] = sections;
		const [b] = a?.children ?? [];
		assert.deepStrictEqual(
			[a, b].map((section) => [section?.range, section?.bodyRange]),
			document.sections.map((section) => [section.range, section.bodyRange]),
		);
		const text = (range: { readonly offset: number; readonly length: number } | undefined) =>
			source.slice(range?.offset, (range?.offset ?? 0) + (range?.length ?? 0));
		assert.strictEqual(text(a?.contentRange), "\n\nown\n\n");
		assert.strictEqual(text(a?.headingRange), "# A");
		assert.strictEqual(text(b?.contentRange), "\n\nsub\n");
		assert.strictEqual(text(preamble.contentRange), "intro\n\n");
	});

	it("summarizes a section's own content, nested nodes included and subsections left out", () => {
		const [section] = outlineOf(
			"# A [x](y)\n\n- a\n\n  1. b\n\n> ```sh\n> ls\n> ```\n\n[r] and <https://a.b>\n\n[r]: /r\n\n## B\n\n| a |\n| - |\n| b |\n",
		).sections;
		assert.deepStrictEqual(section?.content, {
			...NOTHING,
			orderedList: true,
			unorderedList: true,
			codeFence: true,
			link: true,
		});
		assert.deepStrictEqual(section?.counts, {
			orderedLists: 1,
			unorderedLists: 1,
			tables: 0,
			codeFences: 1,
			links: 2,
		});
		assert.deepStrictEqual(section?.children[0]?.content, { ...NOTHING, table: true });
	});

	it("does not count indented code as a fence or an image as a link", () => {
		assert.deepStrictEqual(outlineOf("# A\n\n    code\n\n![a](b)\n").sections[0]?.content, NOTHING);
	});

	it.each([
		["nothing", "# A\n\n# B\n", true],
		["a link definition", "# A\n\n[r]: /r\n", true],
		["HTML comments", "# A\n\n<!-- one --> <!-- two -->\n\n<!-->\n", true],
		["a comment then text", "# A\n\n<!-- one --> text\n", false],
		["a subsection only", "# A\n\n## B\n\ntext\n", true],
		["a thematic break", "# A\n\n***\n", false],
	])("a section holding %s", (_, source, empty) => {
		assert.strictEqual(outlineOf(source).sections[0]?.content.empty, empty);
	});

	it("reads the preamble after the frontmatter, and a byte order mark the parse skipped", () => {
		const source = "\uFEFF---\na: 1\n---\n1. x\n";
		const { preamble, sections } = outlineOf(source, Markdown.ParseOptions.make({ frontmatter: true, bom: "skip" }));
		assert.deepStrictEqual(sections, []);
		assert.deepStrictEqual(preamble.content, { ...NOTHING, orderedList: true });
		assert.include(source.slice(preamble.contentRange.offset), "1. x");
		assert.notInclude(source.slice(preamble.contentRange.offset), "a: 1");
		assert.isTrue(outlineOf("").preamble.content.empty);
	});
});

describe("MarkdownOutline.shape", () => {
	const base = "# A\n\npara\n\n## B\n\n- one [l](u)\n";

	it.each([
		["longer prose", "# A\n\npara, and a good deal more of it\n\n## B\n\n- one [l](u)\n"],
		["another item and another link", "# A\n\npara\n\n## B\n\n- one [l](u)\n- two [l](u)\n"],
		["only offsets", "\n\n\n# A\n\npara\n\n## B\n\n- one [l](u)\n"],
	])("is equal across an edit that changes %s", (_, source) => {
		assert.isTrue(Equal.equals(outlineOf(base).shape, outlineOf(source).shape));
	});

	it.each([
		["a numbered list", "# A\n\npara\n\n1. x\n\n## B\n\n- one [l](u)\n"],
		["a heading's text", "# A\n\npara\n\n## C\n\n- one [l](u)\n"],
		["a heading's depth", "# A\n\npara\n\n# B\n\n- one [l](u)\n"],
		["an emptied section", "# A\n\n## B\n\n- one [l](u)\n"],
		["a removed link", "# A\n\npara\n\n## B\n\n- one\n"],
	])("differs after an edit to %s", (_, source) => {
		assert.isFalse(Equal.equals(outlineOf(base).shape, outlineOf(source).shape));
	});

	it("holds no range and no count", () => {
		assert.notMatch(JSON.stringify(outlineOf(base).shape), /offset|length|links|Range/);
	});
});

describe("MarkdownOutline.insertSectionResult", () => {
	const doc = "# T\n\n## A\n\na\n\n### A1\n\n## B\n\nb\n";

	it.each<[string, MarkdownOutline.Insertion, Tree]>([
		[
			"after a section and its subsections",
			{ heading: "N", depth: 2, at: { after: "a" } },
			[
				[
					"t",
					[
						["a", [["a1", []]]],
						["n", []],
						["b", []],
					],
				],
			],
		],
		[
			"as the last child, when deeper",
			{ heading: "N", depth: 3, at: { after: "a" } },
			[
				[
					"t",
					[
						[
							"a",
							[
								["a1", []],
								["n", []],
							],
						],
						["b", []],
					],
				],
			],
		],
		[
			"past the sections a shallower one would take over",
			{ heading: "N", depth: 2, at: { after: "a1" } },
			[
				[
					"t",
					[
						["a", [["a1", []]]],
						["n", []],
						["b", []],
					],
				],
			],
		],
		[
			"at the end, when shallower than everything after it",
			{ heading: "N", depth: 1, at: { after: "a" } },
			[
				[
					"t",
					[
						["a", [["a1", []]]],
						["b", []],
					],
				],
				["n", []],
			],
		],
		[
			"before a section",
			{ heading: "N", depth: 2, at: { before: "a" } },
			[
				[
					"t",
					[
						["n", []],
						["a", [["a1", []]]],
						["b", []],
					],
				],
			],
		],
		[
			"before the ancestor, when shallower than the target",
			{ heading: "N", depth: 2, at: { before: "a1" } },
			[
				[
					"t",
					[
						["n", []],
						["a", [["a1", []]]],
						["b", []],
					],
				],
			],
		],
		[
			"at the end of the document",
			{ heading: "N", depth: 2, at: "end" },
			[
				[
					"t",
					[
						["a", [["a1", []]]],
						["b", []],
						["n", []],
					],
				],
			],
		],
	])("puts a section %s", (_, insertion, expected) => {
		assert.deepStrictEqual(tree(outlineOf(insert(doc, insertion)).sections), expected);
	});

	it.each<[string, string, MarkdownOutline.Insertion, MarkdownOutline.InsertionReason]>([
		["an unknown slug", "# a\n", { heading: "N", depth: 3, at: { after: "x" } }, "section-not-found"],
		[
			"orphans it would adopt",
			"### a\n\n### b\n",
			{ heading: "N", depth: 2, at: { before: "b" } },
			"takes-over-section",
		],
		[
			"a place only outside the parent",
			"# a\n\n### c\n",
			{ heading: "N", depth: 2, at: { before: "c" } },
			"takes-over-section",
		],
		[
			"a sibling only under another parent",
			"# a\n\n## b\n\n# c\n\n### d\n",
			{ heading: "N", depth: 2, at: { before: "d" } },
			"takes-over-section",
		],
		[
			"an unclosed HTML block at the end",
			"# a\n\n<!-- b\n",
			{ heading: "N", depth: 1, at: "end" },
			"unclosed-html-block",
		],
	])("gives the reason for %s", (_, source, insertion, reason) => {
		const error = Result.getOrThrow(Result.flip(outlineOf(source).insertSectionResult(insertion)));
		assert.instanceOf(error, MarkdownOutline.OutlineInsertionError);
		const { at } = insertion;
		assert.strictEqual(error.reason, reason);
		assert.strictEqual(error.heading, "N");
		assert.strictEqual(error.slug, at === "end" ? undefined : "after" in at ? at.after : at.before);
		assert.notInclude(error.message, "undefined");
	});

	it.each([
		["a final line ending", "# A\n\na\n", "# A\n\na\n\n## N\n"],
		["no final line ending", "# A\n\na", "# A\n\na\n\n## N"],
		["trailing blank lines", "# A\n\na\n\n\n", "# A\n\na\n\n\n## N\n"],
		["a trailing line of spaces", "a\n  ", "a\n  \n## N"],
		["CRLF line endings", "# A\r\n\r\na\r\n", "# A\r\n\r\na\r\n\r\n## N\r\n"],
		["nothing in it", "", "## N\n"],
		["an unclosed fence", "# A\n\n```sh\nls\n", "# A\n\n```sh\nls\n```\n\n## N\n"],
		["a fence closed by a longer one", "```sh\nls\n`````\n", "```sh\nls\n`````\n\n## N\n"],
		["a closing fence indented too far", "~~~\nls\n    ~~~", "~~~\nls\n    ~~~\n~~~\n\n## N"],
	])("pads the end of a document with %s", (_, source, expected) => {
		assert.strictEqual(insert(source, { heading: "N", depth: 2, at: "end" }), expected);
	});

	it.each([
		["no blank line before the heading", "a\n## B\n", "a\n\n## N\n\n## B\n"],
		["an indented heading", "a\n\n  ## B\n", "a\n\n## N\n\n  ## B\n"],
		["a setext heading", "B\n---\n", "## N\n\nB\n---\n"],
	])("pads an insertion before %s", (_, source, expected) => {
		assert.strictEqual(insert(source, { heading: "N", depth: 2, at: { before: "b" } }), expected);
	});

	it("keeps the byte order mark first and goes after the frontmatter", () => {
		const options = Markdown.ParseOptions.make({ frontmatter: true, bom: "skip" });
		assert.strictEqual(
			insert("\uFEFF## B\n", { heading: "N", depth: 2, at: { before: "b" } }, options),
			"\uFEFF## N\n\n## B\n",
		);
		assert.strictEqual(insert("\uFEFF", { heading: "N", depth: 2, at: "end" }, options), "\uFEFF## N\n");
		assert.strictEqual(
			insert("---\na: 1\n---", { heading: "N", depth: 2, at: "end" }, options),
			"---\na: 1\n---\n\n## N",
		);
	});

	it("has a place before an unclosed HTML block", () => {
		const outline = outlineOf("# A\n\n<!-- unfinished\n");
		assert.isTrue(Result.isSuccess(outline.insertSectionResult({ heading: "N", depth: 1, at: { before: "a" } })));
	});

	describe("before a setext heading that continues a definition's paragraph", () => {
		// Under a definition the heading's first line can only be text, whatever it looks like. After the blank line that
		// ends the new section it could open a block of its own.
		const headingsOf = (source: string): ReadonlyArray<string> => parse(source).headings.map(({ text }) => text);

		it.each([
			["a tab", "[foo]: /u\n", "\t", "B\n===\n"],
			["four spaces", "[foo]: /u\n", "    ", "B\n===\n"],
			["two definitions", "[foo]: /u\n[bar]: /v\n", "\t", "B\n===\n"],
			["a definition over three lines", "[foo]:\n/u\n'title'\n", "\t", "B\n===\n"],
			["a title over two lines", "[foo]: /u 'one\ntwo'\n", "\t", "B\n===\n"],
			["a heading over two lines", "[foo]: /u\n", "\t", "B\n\tC\n===\n"],
		])("goes behind the indentation: %s", (_name, definitions, indent, heading) => {
			const source = `# A\n\n${definitions}${indent}${heading}`;
			const old = headingsOf(source);
			assert.lengthOf(old, 2, "the control: the block is a heading to begin with");
			const edited = insert(source, { heading: "New", depth: 1, at: { after: "a" } });
			assert.deepStrictEqual(headingsOf(edited), [old[0], "New", old[1]]);
			assert.strictEqual(edited, `# A\n\n${definitions}${indent}\n# New\n\n${heading}`);
		});

		it("the document the property test found", () => {
			const source = '[foo]\r\r[foo]: /bar\\* "ti\\*tle"\r\tfoo\tbaz\t\tbim\r===';
			const [old] = headingsOf(source);
			const edited = insert(source, { heading: "New", depth: 1, at: { before: "foobazbim" } });
			assert.deepStrictEqual(headingsOf(edited), ["New", old]);
			assert.strictEqual(edited, '[foo]\r\r[foo]: /bar\\* "ti\\*tle"\r\t\r# New\r\rfoo\tbaz\t\tbim\r===');
		});

		it.each([
			["an open tag alone on its line", "<a>\nB\n===\n"],
			["a closing tag alone on its line", "</a>\nB\n===\n"],
			["a list marker that does not start at 1", "2. B\n===\n"],
			["an indented list marker", "\t2. B\n===\n"],
			["an empty bullet", "*\n===\n"],
			["an empty numbered item", "1.\n===\n"],
			["list markers nested past the parser's cap", `${"2. ".repeat(300)}B\n===\n`],
		])("has no place: %s", (_name, heading) => {
			const source = `# A\n\n[foo]: /u\n${heading}`;
			assert.lengthOf(headingsOf(source), 2, "the control: the block is a heading to begin with");
			const outline = outlineOf(source);
			const error = Result.getOrThrow(
				Result.flip(outline.insertSectionResult({ heading: "New", depth: 1, at: { after: "a" } })),
			);
			assert.strictEqual(error.reason, "continues-definition");
			assert.strictEqual(
				error.message,
				'Cannot insert the section "New": the heading it goes before is one only as a continuation of a link definition\'s paragraph',
			);
			assert.isTrue(Result.isSuccess(outline.insertSectionResult({ heading: "New", depth: 1, at: "end" })));
		});

		it.each([
			["a footnote-like line", "[foo]: /u\n", "[^1]: B c\n---\n"],
			["a footnote-like line after a blank one", "[foo]: /u\n\n", "[^1]: B c\n---\n"],
			["table-like lines after a blank one", "[foo]: /u\n\n", "| a |\n| - |\n===\n"],
		])("reads the line in the document's own dialect: %s", (_name, definition, heading) => {
			const source = definition + heading;
			const commonmark = Markdown.ParseOptions.make({ dialect: "commonmark" });
			const document = parse(source, commonmark);
			const slug = document.headingSlugs[0] ?? "";
			const edited = insert(source, { heading: "New", depth: 2, at: { before: slug } }, commonmark);
			assert.strictEqual(edited, `[foo]: /u\n\n## New\n\n${heading}`);
			assert.deepStrictEqual(
				parse(edited, commonmark).headings.map(({ text }) => text),
				["New", ...document.headings.map(({ text }) => text)],
			);
			// Under GFM the same text holds a footnote definition or a table and no heading, so nothing can go before it.
			assert.lengthOf(parse(source, Markdown.ParseOptions.make({ dialect: "gfm" })).headings, 0);
		});

		it("goes behind the indentation of a footnote-like line in commonmark, and has no place there in GFM", () => {
			const source = "[foo]: /u\n\t[^1]: B c\n---\n";
			const before = (dialect: Markdown.Dialect) =>
				outlineOf(source, Markdown.ParseOptions.make({ dialect })).insertSectionResult({
					heading: "New",
					depth: 2,
					at: { before: parse(source, Markdown.ParseOptions.make({ dialect })).headingSlugs[0] ?? "" },
				});
			assert.strictEqual(
				MarkdownEdit.applyAll(source, [Result.getOrThrow(before("commonmark"))]),
				"[foo]: /u\n\t\n## New\n\n[^1]: B c\n---\n",
			);
			assert.strictEqual(Result.getOrThrow(Result.flip(before("gfm"))).reason, "continues-definition");
		});

		it.each(["commonmark", "gfm"] as const)("a blank line under the definition ends its paragraph: %s", (dialect) => {
			for (const blank of ["\n", "\t\n", "  \n\n"]) {
				for (const heading of ["B\n===\n", "   B\n===\n", "# B\n"]) {
					const source = `[foo]: /u\n${blank}${heading}`;
					assert.strictEqual(
						insert(source, { heading: "New", depth: 1, at: { before: "b" } }, Markdown.ParseOptions.make({ dialect })),
						`[foo]: /u\n${blank}# New\n\n${heading}`,
					);
				}
			}
		});

		it("goes between the two when the heading's line reads the same on its own", () => {
			assert.strictEqual(
				insert("[foo]: /u\nB\n===\n", { heading: "New", depth: 1, at: { before: "b" } }),
				"[foo]: /u\n\n# New\n\nB\n===\n",
			);
			assert.strictEqual(
				insert("[foo]: /u\n# B\n", { heading: "New", depth: 1, at: { before: "b" } }),
				"[foo]: /u\n\n# New\n\n# B\n",
			);
		});
	});

	it("inserts the body as written and the heading as plain text", () => {
		assert.strictEqual(
			insert("# A\n", { heading: "N", depth: 2, at: "end", body: "\n\n1. one\n2. two\n\n" }),
			"# A\n\n## N\n\n1. one\n2. two\n",
		);
		for (const heading of ["*a* [b](c) `d`", "a #", "a ##", "#", "- x", "1. x", "a_b & c &amp; d", "www.a.com <b>"]) {
			const sections = outlineOf(insert("# A\n", { heading, depth: 1, at: "end" })).sections;
			assert.strictEqual(sections[1]?.text, heading);
		}
		assert.strictEqual(
			outlineOf(insert("", { heading: " a\n## b ", depth: 1, at: "end" })).sections[0]?.text,
			"a ## b",
		);
	});
});

describe("MarkdownDocument.plainText", () => {
	it("is the derivation heading text uses", () => {
		const [heading] = parse("# a *b* `c` ![d](e) [f](g)<br>\n").headings;
		assert.strictEqual(MarkdownDocument.plainText(heading?.node.children ?? []), heading?.text);
		assert.strictEqual(heading?.text, "a b c d f");
	});
});
