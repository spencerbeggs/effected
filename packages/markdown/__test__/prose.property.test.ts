// @module-tag property
// The way back from extracted text to source, over the vendored conformance
// corpora and random joins of them under container prefixes. The fixed cases
// are in `prose.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Result, Schema } from "effect";
import { MarkdownDocument, MarkdownProse } from "../src/index.js";
import { loadGfmExtensionsExamples, loadGfmSpecExtensionExamples, loadSpecExamples } from "./e2e/support/corpus.js";

const corpus = [...loadSpecExamples(), ...loadGfmSpecExtensionExamples(), ...loadGfmExtensionsExamples()].map(
	(example) => example.markdown,
);

/** Whether `found`, a character's source, spells `char`. */
const spells = (found: string, char: string): boolean =>
	found === char ||
	// A line ending with the prefix or indentation after it, a hard break, a tab.
	(char === " " && /^(?:[ \t]*(?:\\?(?:\r\n|\n|\r))[\s>]*|\t|<br\s*\/?>)$/i.test(found)) ||
	(char === "\uFFFD" && found === "\0") ||
	found === `\\${char}` ||
	/^&[^;\s]+;$/.test(found);

/** Checks every paragraph and returns how many characters it read. */
/** The values of the code spans under `node`, read from the tree. An image's are in its description, not the tree. */
const codeValues = (node: unknown): ReadonlyArray<string> => {
	const { type, value, children } = node as { type: string; value?: string; children?: ReadonlyArray<unknown> };
	return type === "inlineCode" ? [(value ?? "").trim()] : (children ?? []).flatMap(codeValues);
};

const check = (source: string, skip: ReadonlyArray<"inlineCode">): number => {
	const document = Result.getOrThrow(MarkdownDocument.parseResult(source));
	let read = 0;
	for (const paragraph of MarkdownProse.of(document, { skip }).paragraphs) {
		const { text, range, sentences } = paragraph;
		const end = range.offset + range.length;
		const context = JSON.stringify({ source, text });
		let last = range.offset;
		for (let index = 0; index < text.length; index += 1) {
			const at = paragraph.toSource(index);
			assert.isAtLeast(at, last, `${context} at ${index}: offsets never decrease`);
			last = at;
			const found = paragraph.sourceRange({ offset: index, length: 1 });
			assert.isAtMost(found.offset + found.length, end, `${context} at ${index}: inside the block`);
			const spelled = source.slice(found.offset, found.offset + found.length);
			assert.isTrue(spells(spelled, text[index] ?? ""), `${context} at ${index}: ${JSON.stringify(spelled)}`);
			read += 1;
		}
		let covered = 0;
		let sourceEnd = range.offset;
		for (const sentence of sentences) {
			assert.notMatch(text.slice(covered, sentence.start), /[\p{L}\p{N}]/u, `${context}: no word between sentences`);
			assert.match(sentence.text, /[\p{L}\p{N}]/u, `${context}: a sentence holds a word`);
			assert.strictEqual(text.slice(sentence.start, sentence.start + sentence.text.length), sentence.text, context);
			assert.isAtLeast(sentence.range.offset, sourceEnd, `${context}: sentences do not overlap`);
			covered = sentence.start + sentence.text.length;
			sourceEnd = sentence.range.offset + sentence.range.length;
		}
		assert.notMatch(text.slice(covered), /[\p{L}\p{N}]/u, context);
		assert.deepStrictEqual(
			paragraph.codeSpans.map(({ offset, length }) => text.slice(offset, offset + length).trim()),
			skip.length > 0 ? [] : codeValues(paragraph.node),
			`${context}: code spans`,
		);
		assert.isAtMost(sourceEnd, end, context);
	}
	return read;
};

describe("MarkdownProse — property", () => {
	it("maps every character of every corpus example back to its own source", () => {
		let read = 0;
		for (const source of corpus) {
			read += check(source, []);
			check(source, ["inlineCode"]);
		}
		assert.isAbove(read, 5_000);
	});

	const Index = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: corpus.length - 1 }));
	const joins = Arbitrary.schema(
		Schema.Tuple([
			Schema.Array(Index).check(Schema.isBetweenLength(2, 4)),
			Schema.Literals([" ", "\n", ". A", "\n\n"]),
			Schema.Literals(["\n", "\r\n", "\r"]),
			Schema.Literals(["", "> ", "> > ", "  "]),
			Schema.Boolean,
		]),
	);

	it.prop(
		"maps every character of random joins under a container prefix",
		[joins],
		([[indexes, joiner, lineEnding, prefix, skipCode]]) => {
			const text = indexes
				.map((index) => (corpus[index] ?? "").replace(/\n$/, ""))
				.join(joiner)
				.split("\n")
				.map((line) => prefix + line)
				.join(lineEnding);
			check(text, skipCode ? ["inlineCode"] : []);
			return true;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 300, full: 5_000 }) }, timeout: 300_000 },
	);
});
