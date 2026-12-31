import { assert, describe, it } from "@effect/vitest";
import * as SourceEdit from "../src/SourceEdit.js";

const edit = (offset: number, length: number, content: string) => ({ offset, length, content });
const apply = (text: string, edits: ReadonlyArray<ReturnType<typeof edit>>) =>
	SourceEdit.applyAll(text, edits, "Test.applyAll");

describe("SourceEdit.applyAll", () => {
	it("returns the text for an empty list", () => {
		assert.strictEqual(apply("abc", []), "abc");
		assert.strictEqual(apply("", []), "");
	});

	it("replaces, inserts and deletes with one edit", () => {
		assert.strictEqual(apply("abc", [edit(1, 1, "XY")]), "aXYc");
		assert.strictEqual(apply("abc", [edit(1, 0, "XY")]), "aXYbc");
		assert.strictEqual(apply("abc", [edit(1, 1, "")]), "ac");
	});

	it("applies edits given in any order, without mutating the list", () => {
		const edits = [edit(4, 1, "E"), edit(0, 1, "A"), edit(2, 1, "C")];
		const given = [...edits];
		assert.strictEqual(apply("abcde", edits), "AbCdE");
		assert.deepStrictEqual(edits, given);
	});

	it("applies adjacent edits", () => {
		assert.strictEqual(apply("abcd", [edit(2, 2, "Y"), edit(0, 2, "X")]), "XY");
	});

	it("applies an edit at the end of the text", () => {
		assert.strictEqual(apply("abc", [edit(3, 0, "!")]), "abc!");
		assert.strictEqual(apply("", [edit(0, 0, "!")]), "!");
	});

	it("writes the edit given last first, of two at one offset", () => {
		assert.strictEqual(apply("ab", [edit(1, 0, "1"), edit(1, 0, "2")]), "a21b");
		assert.strictEqual(apply("abc", [edit(1, 1, "R"), edit(1, 0, "I")]), "aIRc");
	});

	it("throws on overlapping edits, naming the caller and both offsets", () => {
		assert.throws(
			() => apply("abcdef", [edit(3, 1, "y"), edit(1, 3, "x")]),
			Error,
			"Test.applyAll received overlapping edits at offsets 1 and 3 — overlapping edits are a programmer error",
		);
		assert.throws(() => apply("abc", [edit(1, 0, "I"), edit(1, 1, "R")]), Error, "offsets 1 and 1");
	});
});

/** What `applyAll` threw, by class and whole message. */
const refusal = (text: string, edits: ReadonlyArray<ReturnType<typeof edit>>): string => {
	try {
		return `returned ${JSON.stringify(apply(text, edits))}`;
	} catch (error) {
		return error instanceof Error ? `${error.constructor.name}: ${error.message}` : "threw no Error";
	}
};

const outside = (offset: number, length: number, textLength: number): string =>
	`Error: Test.applyAll received an edit outside the text at offset ${offset} with length ${length}; the text has length ${textLength}`;

describe("SourceEdit.applyAll with an edit outside the text", () => {
	const cases: ReadonlyArray<readonly [name: string, offset: number, length: number]> = [
		["a negative offset", -1, 0],
		["a negative length", 2, -1],
		["a negative offset and length", -2, -2],
		["an offset past the end", 4, 0],
		["a length past the end", 2, 2],
		["a fractional offset", 0.5, 1],
		["a fractional length", 1, 0.5],
		["a NaN offset", Number.NaN, 0],
		["a NaN length", 0, Number.NaN],
		["an infinite offset", Number.POSITIVE_INFINITY, 0],
		["an infinite length", 0, Number.POSITIVE_INFINITY],
	];

	for (const [name, offset, length] of cases) {
		it(`refuses ${name}`, () => {
			assert.strictEqual(refusal("abc", [edit(offset, length, "X")]), outside(offset, length, 3));
		});
	}

	it("accepts an edit that ends at the end of the text", () => {
		assert.strictEqual(apply("abc", [edit(0, 3, "X")]), "X");
		assert.strictEqual(apply("abc", [edit(3, 0, "X")]), "abcX");
	});

	it("names the first edit outside the text in the order given", () => {
		assert.strictEqual(refusal("ab", [edit(5, 0, "X"), edit(3, 0, "Y")]), outside(5, 0, 2));
		assert.strictEqual(refusal("ab", [edit(3, 0, "Y"), edit(5, 0, "X")]), outside(3, 0, 2));
	});

	it("refuses an edit outside the text before it looks for an overlap", () => {
		assert.strictEqual(refusal("abc", [edit(0, 2, "X"), edit(1, 1, "Y"), edit(9, 0, "Z")]), outside(9, 0, 3));
		assert.strictEqual(refusal("abc", [edit(2, 2, ""), edit(2, 1, "")]), outside(2, 2, 3));
	});
});
