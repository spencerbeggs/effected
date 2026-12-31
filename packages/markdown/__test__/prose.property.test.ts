// @module-tag property
// The way back from extracted text to source, over the vendored conformance
// corpora and random joins of them under container prefixes. The fixed cases
// are in `prose.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Result, Schema } from "effect";
import * as MarkdownDocument from "../src/MarkdownDocument.js";
import * as MarkdownProse from "../src/MarkdownProse.js";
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

const proseOf = (source: string, skip: ReadonlyArray<"inlineCode">): MarkdownProse.MarkdownProse =>
	MarkdownProse.fromDocument(Result.getOrThrow(MarkdownDocument.parseResult(source)), { skip });

/** The values of the code spans under `node`, read from the tree. An image's are in its description, not the tree. */
const codeValues = (node: unknown): ReadonlyArray<string> => {
	const { type, value, children } = node as { type: string; value?: string; children?: ReadonlyArray<unknown> };
	return type === "inlineCode" ? [(value ?? "").trim()] : (children ?? []).flatMap(codeValues);
};

/** Checks the words of a paragraph, and that swapping a verbatim one changes that word and nothing else. */
const checkWords = (source: string, index: number, skip: ReadonlyArray<"inlineCode">, swap: boolean): number => {
	const paragraph = proseOf(source, skip).paragraphs[index] ?? assert.fail("no paragraph");
	const { text, sentences } = paragraph;
	const codeSpans = paragraph.codeSpans.flatMap(({ offset, length }) => {
		const value = text.slice(offset, offset + length);
		const trimmed = { offset: offset + value.length - value.trimStart().length, length: value.trim().length };
		return trimmed.length === 0 ? [] : [trimmed];
	});
	const context = JSON.stringify({ source, text });
	let covered = 0;
	let swapped = 0;
	for (const word of paragraph.words()) {
		const { offset, length, code } = word;
		const end = offset + length;
		assert.notMatch(
			text.slice(covered, offset),
			/[\p{L}\p{N}]/u,
			`${context} at ${offset}: nothing left between words`,
		);
		assert.isAbove(length, 0, context);
		covered = end;
		const inside = codeSpans.filter((span) => span.offset < end && span.offset + span.length > offset);
		assert.strictEqual(code, inside.length > 0, `${context} at ${offset}: code`);
		for (const span of inside) {
			assert.isTrue(
				span.offset >= offset && span.offset + span.length <= end,
				`${context}: a code span is in one word`,
			);
		}
		if (!code) assert.notMatch(text.slice(offset, end), /\s/, `${context} at ${offset}: no space in a word`);
		if (/[\p{L}\p{N}]/u.test(text.slice(offset, end))) {
			const holders = sentences.filter(({ start, text }) => start <= offset && start + text.length >= end);
			assert.lengthOf(holders, 1, `${context} at ${offset}: a word is in one sentence`);
		}

		const range = paragraph.sourceRange(word);
		const found = source.slice(range.offset, range.offset + range.length);
		if (!paragraph.isVerbatim(word)) continue;
		assert.strictEqual(found, text.slice(offset, end), `${context} at ${offset}: verbatim`);
		if (!swap || code || !/^\p{L}+$/u.test(found)) continue;
		const filler = "q".repeat(length);
		const edited = source.slice(0, range.offset) + filler + source.slice(range.offset + range.length);
		const after = proseOf(edited, skip).paragraphs.map((entry) => entry.text);
		const expected = proseOf(source, skip).paragraphs.map((entry) => entry.text);
		expected[index] = text.slice(0, offset) + filler + text.slice(end);
		assert.deepStrictEqual(after, expected, `${context} at ${offset}: only the word changed`);
		swapped += 1;
	}
	assert.notMatch(text.slice(covered), /[\p{L}\p{N}]/u, context);
	return swapped;
};

/** Checks every paragraph and returns how many characters it read. */
const check = (source: string, skip: ReadonlyArray<"inlineCode">): number => {
	const document = Result.getOrThrow(MarkdownDocument.parseResult(source));
	let read = 0;
	for (const paragraph of MarkdownProse.fromDocument(document, { skip }).paragraphs) {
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

	it("finds every word of every corpus example once, and can swap a verbatim one", { timeout: 60_000 }, () => {
		let swapped = 0;
		for (const source of corpus) {
			for (const skip of [[], ["inlineCode"]] as const) {
				proseOf(source, skip).paragraphs.forEach((_, index) => {
					swapped += checkWords(source, index, skip, true);
				});
			}
		}
		assert.isAbove(swapped, 1_000);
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
			const skip = skipCode ? (["inlineCode"] as const) : [];
			check(text, skip);
			proseOf(text, skip).paragraphs.forEach((_, index) => {
				checkWords(text, index, skip, false);
			});
			return true;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 300, full: 5_000 }) }, timeout: 300_000 },
	);
});
