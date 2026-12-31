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
