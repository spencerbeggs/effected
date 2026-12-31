// @module-tag property
// insertSectionResult over the vendored conformance corpora and random joins of
// them: the edited document re-parses to the old blocks with the new heading
// in the promised place, and nothing else moves. The fixed cases are in
// `outline.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Equal, Result, Schema } from "effect";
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

const parse = (source: string): MarkdownDocument.MarkdownDocument =>
	Result.getOrThrow(MarkdownDocument.parseResult(source));

/** Returns whether a place existed, after asserting that the insertion there kept its promise. */
const check = (
	document: MarkdownDocument.MarkdownDocument,
	at: MarkdownOutline.Place,
	depth: MarkdownNode.HeadingDepth,
): boolean => {
	const { source } = document;
	const edit = MarkdownOutline.fromDocument(document).insertSectionResult({ heading: NEW, depth, at });
	if (Result.isFailure(edit)) return false;
	const context = JSON.stringify({ source, at, depth });
	assert.strictEqual(edit.success.length, 0, context);
	const edited = parse(MarkdownEdit.applyAll(source, [edit.success]));

	const sections = edited.sections;
	const index = sections.findIndex((section) => section.text === NEW);
	const inserted = sections[index];
	assert.strictEqual(inserted?.depth, depth, context);
	assert.deepStrictEqual(inserted?.children, [], `${context}: it takes nothing over`);
	const old = document.sections;
	const slugOf = (wanted: string) => {
		const root = new Set(old.map(({ heading }) => heading));
		const slugs = document.headingSlugs;
		return document.headings
			.map(({ node }, position) => ({ node, slug: slugs[position] }))
			.filter(({ node }) => root.has(node))
			.findIndex(({ slug }) => slug === wanted);
	};
	if (at === "end") assert.strictEqual(index, old.length, context);
	else if ("after" in at) assert.isAbove(index, slugOf(at.after), context);
	else {
		const target = slugOf(at.before);
		assert.isAtMost(index, target, context);
		const passed = old.slice(index, target);
		assert.isTrue(
			passed.every((section) => section.depth >= depth),
			`${context}: it stays under the target's parent`,
		);
	}

	const heading = edited.root.children.findIndex((block) => block === inserted?.heading);
	const rest = blocksOf(edited).filter((_, position) => position !== heading);
	assert.deepStrictEqual(rest, blocksOf(document), `${context}: every other block is unchanged`);
	return true;
};

const checkEverywhere = (source: string): number => {
	const document = parse(source);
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
	for (const at of places) for (const depth of [1, 2, 6] as const) if (check(document, at, depth)) found += 1;
	return found;
};

describe("MarkdownOutline.insertSectionResult — property", () => {
	it("holds at every place of every corpus example", { timeout: 60_000 }, () => {
		let found = 0;
		let none = 0;
		for (const source of corpus) {
			const here = checkEverywhere(source);
			found += here;
			if (here === 0) none += 1;
		}
		assert.isAbove(corpus.length, 600);
		assert.isAbove(found, 2_000);
		// Only an unclosed HTML block at the end leaves no place at all.
		assert.isBelow(none, 10);
	});

	it("holds at every place of every corpus example that continues a definition's paragraph", {
		timeout: 60_000,
	}, () => {
		let continued = 0;
		for (const example of corpus) {
			const source = `[zz]: /u\n${example.replace(/\n+$/, "")}\n===\n`;
			checkEverywhere(source);
			if (parse(source).root.children[1]?.type === "heading") continued += 1;
		}
		assert.isAbove(continued, 100);
	});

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
			checkEverywhere(text.replace(/\r\n|\r|\n/g, lineEnding));
			return true;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 150, full: 2_000 }) }, timeout: 300_000 },
	);

	it("keeps the shape when only prose is added to a paragraph", () => {
		let compared = 0;
		for (const source of corpus) {
			const document = parse(source);
			const paragraph = document.root.children.find(
				(block) => block.type === "paragraph" && block.children[0]?.type === "text",
			);
			if (paragraph === undefined) continue;
			const { offset } = paragraph.position.start;
			const longer = `${source.slice(0, offset)}Plain words. ${source.slice(offset)}`;
			const before = MarkdownOutline.fromDocument(document).shape;
			assert.isTrue(Equal.equals(before, MarkdownOutline.fromDocument(parse(longer)).shape), JSON.stringify(source));
			compared += 1;
		}
		assert.isAbove(compared, 200);
	});
});
