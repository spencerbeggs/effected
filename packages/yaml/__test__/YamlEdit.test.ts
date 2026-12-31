import { assert, describe, it } from "@effect/vitest";
import * as YamlEdit from "../src/YamlEdit.js";

describe("YamlEdit", () => {
	describe("make", () => {
		it("constructs an edit", () => {
			const edit = YamlEdit.YamlEdit.make({ offset: 10, length: 0, content: "\nnewKey: true" });
			assert.strictEqual(edit.offset, 10);
			assert.strictEqual(edit.length, 0);
			assert.strictEqual(edit.content, "\nnewKey: true");
		});
	});

	describe("applyAll", () => {
		it("applies a single replacement", () => {
			assert.strictEqual(
				YamlEdit.applyAll("a: 1\n", [YamlEdit.YamlEdit.make({ offset: 3, length: 1, content: "2" })]),
				"a: 2\n",
			);
		});

		it("applies multiple edits in reverse-offset order regardless of input order", () => {
			const text = "abcdef";
			const edits = [
				YamlEdit.YamlEdit.make({ offset: 0, length: 1, content: "X" }),
				YamlEdit.YamlEdit.make({ offset: 4, length: 2, content: "YZ" }),
				YamlEdit.YamlEdit.make({ offset: 2, length: 0, content: "-" }),
			];
			assert.strictEqual(YamlEdit.applyAll(text, edits), "Xb-cdYZ");
		});

		it("inserts with length 0 and deletes with empty content", () => {
			assert.strictEqual(
				YamlEdit.applyAll("a: 1\n", [YamlEdit.YamlEdit.make({ offset: 5, length: 0, content: "b: 2\n" })]),
				"a: 1\nb: 2\n",
			);
			assert.strictEqual(
				YamlEdit.applyAll("a: 1\nb: 2\n", [YamlEdit.YamlEdit.make({ offset: 5, length: 5, content: "" })]),
				"a: 1\n",
			);
		});

		it("touching (adjacent, non-overlapping) edits both apply", () => {
			assert.strictEqual(
				YamlEdit.applyAll("abcdef", [
					YamlEdit.YamlEdit.make({ offset: 0, length: 3, content: "X" }),
					YamlEdit.YamlEdit.make({ offset: 3, length: 3, content: "Y" }),
				]),
				"XY",
			);
		});

		it("overlapping edits throw as a programmer-error defect", () => {
			assert.throws(
				() =>
					YamlEdit.applyAll("abcdef", [
						YamlEdit.YamlEdit.make({ offset: 0, length: 4, content: "x" }),
						YamlEdit.YamlEdit.make({ offset: 2, length: 3, content: "y" }),
					]),
				/overlap/,
			);
		});

		it("does not mutate the input array", () => {
			const edits = [YamlEdit.YamlEdit.make({ offset: 0, length: 0, content: "!" })];
			const snapshot = [...edits];
			YamlEdit.applyAll("x", edits);
			assert.deepStrictEqual(edits, snapshot);
		});
	});

	describe("YamlEdit.Range", () => {
		it("carries offset/length fields", () => {
			const range = YamlEdit.Range.make({ offset: 4, length: 8 });
			assert.strictEqual(range.offset, 4);
			assert.strictEqual(range.length, 8);
		});
	});
});

describe("YamlEdit.applyAll with an edit outside the text", () => {
	const edit = (offset: number, length: number, content: string) => YamlEdit.YamlEdit.make({ offset, length, content });

	it("refuses it, naming itself, the edit and the length of the text", () => {
		assert.throws(
			() => YamlEdit.applyAll("ab", [edit(5, 0, "X"), edit(3, 0, "Y")]),
			Error,
			/^YamlEdit\.applyAll received an edit outside the text at offset 5 with length 0; the text has length 2$/,
		);
		assert.throws(
			() => YamlEdit.applyAll("abc", [edit(-1, 0, "X")]),
			Error,
			/^YamlEdit\.applyAll received an edit outside the text at offset -1 with length 0; the text has length 3$/,
		);
		assert.throws(
			() => YamlEdit.applyAll("abc", [edit(2, 2, "")]),
			Error,
			/^YamlEdit\.applyAll received an edit outside the text at offset 2 with length 2; the text has length 3$/,
		);
	});
});
