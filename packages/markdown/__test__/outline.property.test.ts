// @module-tag property
// insertSectionResult over the vendored conformance corpora and random joins of
// them: the edited document re-parses to the old blocks with the new heading
// in the promised place, and nothing else moves. The fixed cases are in
// `outline.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Equal, Result, Schema } from "effect";
import * as Markdown from "../src/Markdown.js";
import * as MarkdownDocument from "../src/MarkdownDocument.js";
import * as MarkdownEdit from "../src/MarkdownEdit.js";
import type * as MarkdownNode from "../src/MarkdownNode.js";
import * as MarkdownOutline from "../src/MarkdownOutline.js";
import * as Mdast from "../src/Mdast.js";
import { loadGfmExtensionsExamples, loadGfmSpecExtensionExamples, loadSpecExamples } from "./e2e/support/corpus.js";

const corpus = [...loadSpecExamples(), ...loadGfmSpecExtensionExamples(), ...loadGfmExtensionsExamples()].map(
	(example) => example.markdown,
);
const NEW = "Zz new section";

/** A document's root blocks as plain mdast with no positions. */
const blocksOf = (document: MarkdownDocument.MarkdownDocument): ReadonlyArray<string> =>
	(Mdast.toMdast(document.root).children as ReadonlyArray<unknown>).map((block) =>
		JSON.stringify(block, (key, value: unknown) => (key === "position" ? undefined : value)),
	);

const DIALECTS = ["gfm", "commonmark"] as const;

const parse = (source: string, dialect: Markdown.Dialect): MarkdownDocument.MarkdownDocument =>
	Result.getOrThrow(MarkdownDocument.parseResult(source, Markdown.ParseOptions.make({ dialect })));

/** The index of the section `at` names, among the root-level headings. */
const targetOf = (document: MarkdownDocument.MarkdownDocument, wanted: string): number => {
	const root = new Set(document.sections.map(({ heading }) => heading));
	const slugs = document.headingSlugs;
	return document.headings
		.map(({ node }, position) => ({ node, slug: slugs[position] }))
		.filter(({ node }) => root.has(node))
		.findIndex(({ slug }) => slug === wanted);
};

/** The root-level heading the section has to go before, by the operation's documented rule for `at`. */
const goesBefore = (
	document: MarkdownDocument.MarkdownDocument,
	at: MarkdownOutline.Place,
	depth: MarkdownNode.HeadingDepth,
): MarkdownNode.Heading | undefined => {
	if (at === "end") return undefined;
	const { sections } = document;
	const target = targetOf(document, "after" in at ? at.after : at.before);
	const own = sections[target]?.depth ?? 0;
	if ("after" in at) return sections.slice(target + 1).find((next) => next.depth <= Math.min(own, depth))?.heading;
	if (own <= depth) return sections[target]?.heading;
	return sections.slice(0, target).findLast((earlier) => earlier.depth === depth)?.heading;
};

/**
 * Asserts that a refused insertion had no place: spliced by hand, in front of the heading's line and in front of its
 * text, it damages the document. Nothing here asks what kind of line the heading has.
 */
const checkRefused = (
	document: MarkdownDocument.MarkdownDocument,
	at: MarkdownOutline.Place,
	depth: MarkdownNode.HeadingDepth,
	dialect: Markdown.Dialect,
	context: string,
): void => {
	const { source, root } = document;
	const heading = goesBefore(document, at, depth);
	assert(heading !== undefined, `${context}: refused for a heading that is not there`);
	const above = root.children[root.children.indexOf(heading) - 1];
	assert.strictEqual(above?.type, "definition", `${context}: the heading continues nothing`);
	const old = blocksOf(document).join("\n");
	const start = heading.position.start.offset;
	const line = Math.max(source.lastIndexOf("\n", start - 1), source.lastIndexOf("\r", start - 1)) + 1;
	const text = line + source.slice(line).search(/[^ \t]/);
	for (const offset of new Set([line, text])) {
		const edited = parse(`${source.slice(0, offset)}\n\n# ${NEW}\n\n${source.slice(offset)}`, dialect);
		const rest = blocksOf(edited).filter((block) => !block.includes(NEW));
		assert.notStrictEqual(rest.join("\n"), old, `${context}: refused, though offset ${offset} is a place`);
	}
};

/** Returns whether a place existed, after asserting that the insertion there kept its promise. */
const check = (
	document: MarkdownDocument.MarkdownDocument,
	at: MarkdownOutline.Place,
	depth: MarkdownNode.HeadingDepth,
	dialect: Markdown.Dialect,
): boolean => {
	const { source } = document;
	const edit = MarkdownOutline.fromDocument(document).insertSectionResult({ heading: NEW, depth, at });
	const context = JSON.stringify({ source, at, depth, dialect });
	if (Result.isFailure(edit)) {
		assert.notStrictEqual(edit.failure.reason, "section-not-found", context);
		if (edit.failure.reason === "continues-definition") checkRefused(document, at, depth, dialect, context);
		return false;
	}
	assert.strictEqual(edit.success.length, 0, context);
	const edited = parse(MarkdownEdit.applyAll(source, [edit.success]), dialect);

	const sections = edited.sections;
	const index = sections.findIndex((section) => section.text === NEW);
	const inserted = sections[index];
	assert.strictEqual(inserted?.depth, depth, context);
	assert.deepStrictEqual(inserted?.children, [], `${context}: it takes nothing over`);
	const old = document.sections;
	if (at === "end") assert.strictEqual(index, old.length, context);
	else if ("after" in at) assert.isAbove(index, targetOf(document, at.after), context);
	else {
		const target = targetOf(document, at.before);
		assert.isAtMost(index, target, context);
		const passed = old.slice(index, target);
		assert.isTrue(
			passed.every((section) => section.depth >= depth),
			`${context}: it stays under the target's parent`,
		);
	}

	const heading = (edited.root.children as ReadonlyArray<unknown>).indexOf(inserted?.heading);
	const rest = blocksOf(edited).filter((_, position) => position !== heading);
	assert.deepStrictEqual(rest, blocksOf(document), `${context}: every other block is unchanged`);
	return true;
};

const checkEverywhere = (source: string, dialect: Markdown.Dialect): number => {
	const document = parse(source, dialect);
	const slugs = MarkdownOutline.fromDocument(document);
	const places: Array<MarkdownOutline.Place> = ["end"];
	const visit = (sections: MarkdownOutline.MarkdownOutline["sections"]): void => {
		for (const { slug, children } of sections) {
			places.push({ after: slug }, { before: slug });
			visit(children);
		}
	};
	visit(slugs.sections);
	let found = 0;
	for (const at of places) for (const depth of [1, 2, 6] as const) if (check(document, at, depth, dialect)) found += 1;
	return found;
};

describe("MarkdownOutline.insertSectionResult — property", () => {
	it.each(DIALECTS)("holds at every place of every corpus example: %s", { timeout: 60_000 }, (dialect) => {
		let found = 0;
		let none = 0;
		for (const source of corpus) {
			const here = checkEverywhere(source, dialect);
			found += here;
			if (here === 0) none += 1;
		}
		assert.isAbove(corpus.length, 600);
		assert.isAbove(found, 2_000);
		// Only an unclosed HTML block at the end leaves no place at all.
		assert.isBelow(none, 10);
	});

	it.each(DIALECTS)(
		"holds at every place of every corpus example that continues a definition's paragraph: %s",
		{
			timeout: 60_000,
		},
		(dialect) => {
			let continued = 0;
			for (const example of corpus) {
				const source = `[zz]: /u\n${example.replace(/\n+$/, "")}\n===\n`;
				checkEverywhere(source, dialect);
				if (parse(source, dialect).root.children[1]?.type === "heading") continued += 1;
			}
			assert.isAbove(continued, 100);
		},
	);

	const Index = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: corpus.length - 1 }));
	const joins = Arbitrary.schema(
		Schema.Tuple([
			Schema.Array(Index).check(Schema.isBetweenLength(2, 5)),
			Schema.Literals(["\n", "\n\n", "\n# H\n", "\n\nH\n--\n"]),
			Schema.Literals(["\n", "\r\n", "\r"]),
			Schema.Boolean,
		]),
	);

	it.prop(
		"holds at every place of random joins of corpus examples",
		[joins],
		([[indexes, joiner, lineEnding, final]]) => {
			const text = indexes.map((index) => (corpus[index] ?? "").replace(/\n$/, "")).join(joiner) + (final ? "\n" : "");
			for (const dialect of DIALECTS) checkEverywhere(text.replace(/\r\n|\r|\n/g, lineEnding), dialect);
			return true;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 150, full: 2_000 }) }, timeout: 300_000 },
	);

	it("keeps the shape when only prose is added to a paragraph", () => {
		let compared = 0;
		for (const source of corpus) {
			const document = parse(source, "gfm");
			const paragraph = document.root.children.find(
				(block) => block.type === "paragraph" && block.children[0]?.type === "text",
			);
			if (paragraph === undefined) continue;
			const { offset } = paragraph.position.start;
			const longer = `${source.slice(0, offset)}Plain words. ${source.slice(offset)}`;
			const before = MarkdownOutline.fromDocument(document).shape;
			assert.isTrue(
				Equal.equals(before, MarkdownOutline.fromDocument(parse(longer, "gfm")).shape),
				JSON.stringify(source),
			);
			compared += 1;
		}
		assert.isAbove(compared, 200);
	});
});
