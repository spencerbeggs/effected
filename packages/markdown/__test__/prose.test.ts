import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import type { MarkdownProseOptions, MarkdownRange } from "../src/index.js";
import { MarkdownDocument, MarkdownParseOptions, MarkdownProse, Paragraph, Root, Text } from "../src/index.js";

const proseOf = (source: string, options?: MarkdownProseOptions): MarkdownProse =>
	MarkdownProse.of(Result.getOrThrow(MarkdownDocument.parseResult(source)), options);
const slice = (source: string, range: MarkdownRange | undefined): string =>
	source.slice(range?.offset, (range?.offset ?? 0) + (range?.length ?? 0));
const sentencesOf = (source: string, options?: MarkdownProseOptions): ReadonlyArray<string> =>
	proseOf(source, options).paragraphs.flatMap(({ sentences }) => sentences.map(({ text }) => text));

/** The source range of the first match of `needle` in the first paragraph that holds it. */
const find = (source: string, needle: string, options?: MarkdownProseOptions): string => {
	for (const paragraph of proseOf(source, options).paragraphs) {
		const offset = paragraph.text.indexOf(needle);
		if (offset !== -1) return slice(source, paragraph.sourceRange({ offset, length: needle.length }));
	}
	return assert.fail(`no paragraph holds ${JSON.stringify(needle)}`);
};

describe("MarkdownProse.of — blocks", () => {
	const source = [
		"# Title",
		"para",
		"1. step\n\n   more\n\n   - nested",
		"> quoted\n>\n> 1. deep",
		"| h |\n| - |\n| c |",
		"see[^n]",
		"[^n]: note",
		"```\ncode.\n```",
		"    indented",
		"<div>\nhtml\n</div>",
		"[r]: /r",
		"***",
	].join("\n\n");

	it("gives each block's kind and containers, and reads no code, HTML or definition", () => {
		assert.deepStrictEqual(
			proseOf(source).paragraphs.map(({ text, kind, within }) => [text, kind, within.join(">")]),
			[
				["Title", "heading", ""],
				["para", "paragraph", ""],
				["step", "orderedListItem", "orderedListItem"],
				["more", "orderedListItem", "orderedListItem"],
				["nested", "unorderedListItem", "orderedListItem>unorderedListItem"],
				["quoted", "blockquote", "blockquote"],
				["deep", "orderedListItem", "blockquote>orderedListItem"],
				["h", "tableCell", ""],
				["c", "tableCell", ""],
				["see", "paragraph", ""],
				["note", "footnoteDefinition", "footnoteDefinition"],
			],
		);
	});

	it.each([
		["heading", "Title"],
		["list", "step more nested deep"],
		["blockquote", "quoted deep"],
		["table", "h c"],
		["footnoteDefinition", "note"],
	] as const)("leaves out %s", (kind, gone) => {
		const all = proseOf(source).paragraphs.map(({ text }) => text);
		const kept = proseOf(source, { skip: [kind] }).paragraphs.map(({ text }) => text);
		assert.deepStrictEqual(
			all.filter((text) => !kept.includes(text)),
			gone.split(" "),
		);
	});

	it("reads no frontmatter and leaves out a block with no text", () => {
		const document = Result.getOrThrow(
			MarkdownDocument.parseResult(
				"---\na: b\n---\n![](x.png)\n\n`code`\n",
				MarkdownParseOptions.make({ frontmatter: true }),
			),
		);
		assert.deepStrictEqual(MarkdownProse.of(document, { skip: ["inlineCode"] }).paragraphs, []);
	});
});

describe("MarkdownProse.of — text", () => {
	it("drops markup, and reads line endings and hard breaks as spaces", () => {
		const [paragraph] = proseOf("A *b* **c** ~~d~~ [e](f) ![g *h*](i)\nj  \nk<br>l<b>m</b>\n").paragraphs;
		assert.strictEqual(paragraph?.text, "A b c d e g h j k lm");
	});

	it("closes over skipped spans with one space and keeps the sentence whole", () => {
		const skip = { skip: ["inlineCode", "image"] } as const;
		assert.deepStrictEqual(sentencesOf("Run `npm ci` now. Use `x`. `npm` runs it. Then `a. B` ends.\n", skip), [
			"Run now.",
			"Use .",
			"runs it.",
			"Then ends.",
		]);
		assert.deepStrictEqual(sentencesOf("See ![a. B](c) here.\n", skip), ["See here."]);
	});
});

describe("MarkdownProse.of — source ranges", () => {
	it.each([
		["plain text", "a word here\n", "word", "word"],
		["text in a link, not its URL", "see [link text](link-url) now\n", "text", "text"],
		["a whole link's text", "see [link text](u) now\n", "link text", "link text"],
		["a span across markup", "a **bold** word\n", "bold word", "bold** word"],
		["after an escape", "a \\* b word\n", "word", "word"],
		["an escape", "a \\* b\n", "*", "\\*"],
		["after a character reference", "a &amp; b &copy; word\n", "word", "word"],
		["a character reference", "a &amp; b\n", "&", "&amp;"],
		["a later line of a nested quote", "> > one\n> > two &lt; three\n", "three", "three"],
		["a later line of a list item", "- one\n  two\n   three\n", "three", "three"],
		["across a quote's line ending", "> one\n> two\n", "one two", "one\n> two"],
		["after a CRLF", "one\r\ntwo three\r\n", "three", "three"],
		["in a code span", "a `` b`c d `` e\n", "c d", "c d"],
		["in a code span over a quote's lines", "> a `b\n> c d` e\n", "c d", "c d"],
		["in an image's description", "![a \\[ *b c*](d)\n", "b c", "b c"],
		["in a table cell", "| a | b \\| c d |\n| - | - |\n", "c d", "c d"],
		["in a setext heading", "one\ntwo\n===\n", "two", "two"],
		["after a skipped span", "a `b` word\n", "word", "word"],
	])("finds %s", (_, source, needle, expected) => {
		assert.strictEqual(find(source, needle, { skip: source.includes("a `b`") ? ["inlineCode"] : [] }), expected);
	});

	it("gives a sentence the range its markup sits in", () => {
		const source = "First. See [the *docs*](./docs.md) here. Last\n";
		const [paragraph] = proseOf(source).paragraphs;
		assert.deepStrictEqual(
			paragraph?.sentences.map((sentence) => [sentence.start, sentence.text, slice(source, sentence.range)]),
			[
				[0, "First.", "First."],
				[7, "See the docs here.", "See [the *docs*](./docs.md) here."],
				[26, "Last", "Last"],
			],
		);
	});

	it("clamps offsets, and maps the text's end past its last character", () => {
		const [paragraph] = proseOf("a *b*\n").paragraphs;
		assert.strictEqual(paragraph?.toSource(-5), 0);
		assert.strictEqual(paragraph?.toSource(3), 4);
		assert.strictEqual(paragraph?.toSource(99), 4);
		assert.deepStrictEqual({ ...paragraph?.sourceRange({ offset: 99, length: 5 }) }, { offset: 4, length: 0 });
	});

	it("gives a text node no parse produced its whole range", () => {
		const position = Result.getOrThrow(MarkdownDocument.parseResult("0123456789\n")).root.children[0]?.position;
		const text = Text.make({ value: "abc", ...(position === undefined ? {} : { position }) });
		const root = Root.make({ children: [Paragraph.make({ children: [text] })] });
		const document = MarkdownDocument.make({ source: "0123456789\n", root, diagnostics: [], definitions: new Map() });
		const [paragraph] = MarkdownProse.of(document).paragraphs;
		assert.deepStrictEqual({ ...paragraph?.sourceRange({ offset: 1, length: 1 }) }, { offset: 0, length: 10 });
	});
});

describe("MarkdownProse.of — sentences", () => {
	it.each<[string, ReadonlyArray<string>]>([
		["One. Two! Three? Four", ["One.", "Two!", "Three?", "Four"]],
		['He said "stop." Then left. (It rained.) Done.', ['He said "stop."', "Then left.", "(It rained.)", "Done."]],
		["Use a tool, e.g. Vite, i.e. a bundler. Next.", ["Use a tool, e.g. Vite, i.e. a bundler.", "Next."]],
		["Ask Dr. Smith or J. R. Jones. So did I. Then go.", ["Ask Dr. Smith or J. R. Jones.", "So did I.", "Then go."]],
		[
			"See Fig. 2 and No. 5. The answer is no. Then stop.",
			["See Fig. 2 and No. 5.", "The answer is no.", "Then stop."],
		],
		["It costs 3.5 or v1.2.3 in foo.md today. Yes.", ["It costs 3.5 or v1.2.3 in foo.md today.", "Yes."]],
		["Wait... and then go. Wait... Then go… Now", ["Wait... and then go.", "Wait...", "Then go…", "Now"]],
		["The U.S. Government met at 5 p.m. The end.", ["The U.S. Government met at 5 p.m.", "The end."]],
		[
			"Cats, dogs, etc. The list ends. Cats etc. are fine.",
			["Cats, dogs, etc.", "The list ends.", "Cats etc. are fine."],
		],
		["1\\. Install it. 2\\. Run it.", ["1. Install it.", "2. Run it."]],
		[
			"See [the docs.](u) Then `go`. `npm` runs it. Use `a? B` here.",
			["See the docs.", "Then go.", "npm runs it.", "Use a? B here."],
		],
		["Really?! Yes.", ["Really?!", "Yes."]],
		["One line.\nTwo lines  \nstill two.", ["One line.", "Two lines still two."]],
		["Visit https://a.b/c?d=1. Then stop.", ["Visit https://a.b/c?d=1.", "Then stop."]],
		["これは文です。次の文です。", ["これは文です。次の文です。"]],
	])("splits %s", (source, expected) => {
		assert.deepStrictEqual(sentencesOf(`${source}\n`), expected);
	});

	it("opens a sentence at a lower-case name only when it is passed", () => {
		const source = "It ends. okfit's rule holds, e.g. okfit here. okfitter goes on.\n";
		assert.lengthOf(sentencesOf(source), 1);
		assert.deepStrictEqual(sentencesOf(source, { names: ["okfit"] }), [
			"It ends.",
			"okfit's rule holds, e.g. okfit here. okfitter goes on.",
		]);
	});

	it("reads a listed name up to a path or version mark, and not up to a hyphen", () => {
		const names = ["npm"];
		assert.lengthOf(sentencesOf("One. npm/cli is two. npm, three. npm's four.\n", { names }), 4);
		assert.lengthOf(sentencesOf("One. npm-check is not.\n", { names }), 1);
	});

	it("asks a function about the whole word that opens a sentence", () => {
		const asked: Array<string> = [];
		const names = (word: string): boolean => {
			asked.push(word);
			return /[-/#\d]/.test(word);
		};
		assert.deepStrictEqual(
			sentencesOf("Done. savvy-web/systems#657 carries it. sha256, then. okfit's goes on. (reactive-vscode) ends.\n", {
				names,
			}),
			["Done.", "savvy-web/systems#657 carries it.", "sha256, then. okfit's goes on.", "(reactive-vscode) ends."],
		);
		assert.deepStrictEqual(asked, ["savvy-web/systems#657", "sha256", "okfit", "reactive-vscode"]);
	});

	it("leaves out a sentence with no letter or digit", () => {
		const [paragraph, ...rest] = proseOf("`a`, `b`. Then `c`. ... 7.\n", { skip: ["inlineCode"] }).paragraphs;
		assert.deepStrictEqual(rest, []);
		assert.deepStrictEqual(
			paragraph?.sentences.map(({ text }) => text),
			["Then .", "7."],
		);
		assert.deepStrictEqual(proseOf("| a |\n| - |\n| — |\n").paragraphs[1]?.sentences, []);
	});
});

describe("ProseParagraph.codeSpans", () => {
	const spansOf = (source: string, options?: MarkdownProseOptions): ReadonlyArray<string> =>
		proseOf(source, options).paragraphs.flatMap(({ text, codeSpans }) =>
			codeSpans.map(({ offset, length }) => text.slice(offset, offset + length)),
		);

	it("gives each code span's place in the text, and none when code is skipped", () => {
		const source = "Run `npm ci` and *then `b`*.\n\n- `c`\n";
		assert.deepStrictEqual(spansOf(source), ["npm ci", "b", "c"]);
		assert.deepStrictEqual(spansOf(source, { skip: ["inlineCode"] }), []);
	});

	it("stays exact when a space is dropped after something left out", () => {
		assert.deepStrictEqual(spansOf("a <b>` c`d. E\n"), ["c"]);
		assert.deepStrictEqual(sentencesOf("a <b>` c`. E\n"), ["a c.", "E"]);
	});
});

describe("MarkdownProse.of — nesting", () => {
	it("reads every depth the parser accepts", () => {
		const deep = `${"> ".repeat(200)}${"*a **b ".repeat(100)}x${"** c*".repeat(100)}\n`;
		assert.include(proseOf(deep).paragraphs[0]?.text, "b x c");
		const images = `${"![a ".repeat(2_000)}x${"](u)".repeat(2_000)}\n`;
		assert.strictEqual(proseOf(images).paragraphs[0]?.text, `${"a ".repeat(2_000)}x`);
	});
});
