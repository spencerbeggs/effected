// TomlEdit.applyAll: reverse-offset splicing so earlier offsets stay valid,
// overlap rejection as a programmer-error defect, and input immutability.

import { assert, describe, it } from "@effect/vitest";
import * as TomlEdit from "../src/TomlEdit.js";

const edit = (offset: number, length: number, content: string): TomlEdit.TomlEdit =>
	TomlEdit.TomlEdit.make({ offset, length, content });

describe("TomlEdit", () => {
	describe("applyAll", () => {
		it("applies multiple edits regardless of the order given", () => {
			const text = "aaa bbb ccc";
			const expected = "xx bbb yyyy";
			const ascending = [edit(0, 3, "xx"), edit(8, 3, "yyyy")];
			const descending = [edit(8, 3, "yyyy"), edit(0, 3, "xx")];
			assert.strictEqual(TomlEdit.applyAll(text, ascending), expected);
			assert.strictEqual(TomlEdit.applyAll(text, descending), expected);
		});

		it("an empty edit list returns the text unchanged", () => {
			assert.strictEqual(TomlEdit.applyAll("a = 1\n", []), "a = 1\n");
		});

		it("a zero-length range inserts without consuming text", () => {
			assert.strictEqual(TomlEdit.applyAll("ac", [edit(1, 0, "b")]), "abc");
		});

		it("touching (adjacent, non-overlapping) edits both apply", () => {
			assert.strictEqual(TomlEdit.applyAll("abcdef", [edit(0, 3, "X"), edit(3, 3, "Y")]), "XY");
		});

		it("overlapping edits throw as a programmer-error defect", () => {
			assert.throws(() => TomlEdit.applyAll("abcdef", [edit(0, 4, "x"), edit(2, 3, "y")]), /overlap/);
		});

		it("does not mutate the input edits array", () => {
			const edits = [edit(0, 1, "x"), edit(3, 1, "y")];
			TomlEdit.applyAll("abcdef", edits);
			assert.strictEqual(edits[0].offset, 0);
			assert.strictEqual(edits[1].offset, 3);
		});
	});
});

/** One edit at a time from the end of the text, each on the text the last one gave: the slow way, and the rule. */
const oneByOne = (text: string, edits: ReadonlyArray<TomlEdit.TomlEdit>): string => {
	const outside = edits.find(({ offset, length }) => offset < 0 || length < 0 || offset + length > text.length);
	if (outside !== undefined) return `outside ${outside.offset} ${outside.length}`;
	const sorted = [...edits].sort((a, b) => b.offset - a.offset);
	for (const [i, lower] of sorted.slice(1).entries()) {
		const upper = sorted[i] as TomlEdit.TomlEdit;
		if (lower.offset + lower.length > upper.offset) return `overlap ${lower.offset} ${upper.offset}`;
	}
	return sorted.reduce(
		(done, { offset, length, content }) => done.slice(0, offset) + content + done.slice(offset + length),
		text,
	);
};

describe("TomlEdit.applyAll over every list of up to three edits of a short text", () => {
	const TEXT = "abcd";
	/** Every place in the text with every length up to two, also past its end. */
	const PLACES = Array.from({ length: TEXT.length + 1 }, (_, offset) =>
		[0, 1, 2].map((length) => ({ offset, length })),
	).flat();
	const editsOf = (places: ReadonlyArray<{ readonly offset: number; readonly length: number }>) =>
		places.map((place, i) => TomlEdit.TomlEdit.make({ ...place, content: ["<1>", "", "<3>"][i] as string }));
	const outcome = (edits: ReadonlyArray<TomlEdit.TomlEdit>): string => {
		try {
			return TomlEdit.applyAll(TEXT, edits);
		} catch (error) {
			const outside = /outside the text at offset (-?\d+) with length (-?\d+);/.exec(String(error));
			if (outside !== null) return `outside ${outside[1]} ${outside[2]}`;
			const [, lower, upper] = /overlapping edits at offsets (\d+) and (\d+) /.exec(String(error)) ?? [];
			return `overlap ${lower} ${upper}`;
		}
	};

	it("gives what one edit at a time gives, or refuses the same overlap or the same edit outside the text", () => {
		const lists = PLACES.flatMap((a) => [[a], ...PLACES.flatMap((b) => [[a, b], ...PLACES.map((c) => [a, b, c])])]);
		assert.lengthOf(lists, 15 + 15 ** 2 + 15 ** 3);
		for (const places of lists) {
			const edits = editsOf(places);
			assert.strictEqual(outcome(edits), oneByOne(TEXT, edits), JSON.stringify(edits));
		}
	});

	it("writes edits at one offset with the last one given first", () => {
		assert.strictEqual(
			outcome(
				editsOf([
					{ offset: 2, length: 0 },
					{ offset: 0, length: 1 },
					{ offset: 2, length: 0 },
				]),
			),
			"b<3><1>cd",
		);
		assert.strictEqual(
			outcome(
				editsOf([
					{ offset: 2, length: 1 },
					{ offset: 2, length: 0 },
				]),
			),
			"ab<1>d",
		);
		assert.strictEqual(
			outcome(
				editsOf([
					{ offset: 2, length: 0 },
					{ offset: 2, length: 1 },
				]),
			),
			"overlap 2 2",
		);
	});
});

describe("TomlEdit.applyAll with an edit outside the text", () => {
	const edit = (offset: number, length: number, content: string) => TomlEdit.TomlEdit.make({ offset, length, content });

	it("refuses it, naming itself, the edit and the length of the text", () => {
		assert.throws(
			() => TomlEdit.applyAll("ab", [edit(5, 0, "X"), edit(3, 0, "Y")]),
			Error,
			/^TomlEdit\.applyAll received an edit outside the text at offset 5 with length 0; the text has length 2$/,
		);
		assert.throws(
			() => TomlEdit.applyAll("abc", [edit(-1, 0, "X")]),
			Error,
			/^TomlEdit\.applyAll received an edit outside the text at offset -1 with length 0; the text has length 3$/,
		);
		assert.throws(
			() => TomlEdit.applyAll("abc", [edit(2, 2, "")]),
			Error,
			/^TomlEdit\.applyAll received an edit outside the text at offset 2 with length 2; the text has length 3$/,
		);
	});
});
