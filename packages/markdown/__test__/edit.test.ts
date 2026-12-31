// The edit parity vocabulary: MarkdownEdit/MarkdownEdit.Range shape, applyAll
// splice semantics, and the overlap posture.
//
// Parity note: the shape ({ offset, length, content } / { offset, length })
// is bound to the jsonc/yaml/toml convention. Where the siblings diverge —
// toml's applyAll throws on overlapping edits, jsonc's and yaml's do not
// check — this package adopts the toml posture, and the overlap tests below
// pin that choice.

import { assert, describe, it } from "@effect/vitest";
import { Equal } from "effect";
import * as MarkdownEdit from "../src/MarkdownEdit.js";

describe("MarkdownEdit.Range", () => {
	it("constructs via make with offset and length", () => {
		const range = MarkdownEdit.Range.make({ offset: 4, length: 10 });
		assert.strictEqual(range.offset, 4);
		assert.strictEqual(range.length, 10);
	});

	it("is structurally equal for identical fields", () => {
		assert.isTrue(
			Equal.equals(
				MarkdownEdit.Range.make({ offset: 1, length: 2 }),
				MarkdownEdit.Range.make({ offset: 1, length: 2 }),
			),
		);
	});
});

describe("MarkdownEdit", () => {
	const edit = (offset: number, length: number, content: string) =>
		MarkdownEdit.MarkdownEdit.make({ offset, length, content });

	it("applies a single replacement splice", () => {
		assert.strictEqual(MarkdownEdit.applyAll("# Hello", [edit(2, 5, "World")]), "# World");
	});

	it("applies multiple edits regardless of input order", () => {
		const text = "one two three";
		const edits = [edit(0, 3, "ONE"), edit(8, 5, "THREE"), edit(4, 3, "TWO")];
		assert.strictEqual(MarkdownEdit.applyAll(text, edits), "ONE TWO THREE");
	});

	it("deletes with empty content", () => {
		assert.strictEqual(MarkdownEdit.applyAll("a b c", [edit(1, 2, "")]), "a c");
	});

	it("inserts with zero length", () => {
		assert.strictEqual(MarkdownEdit.applyAll("ac", [edit(1, 0, "b")]), "abc");
	});

	it("allows adjacent edits that touch without overlapping", () => {
		const text = "abcdef";
		const edits = [edit(0, 3, "X"), edit(3, 3, "Y")];
		assert.strictEqual(MarkdownEdit.applyAll(text, edits), "XY");
	});

	it("throws on overlapping edits as a programmer error", () => {
		const edits = [edit(0, 4, "x"), edit(2, 4, "y")];
		assert.throws(() => MarkdownEdit.applyAll("abcdefgh", edits), /overlapping edits are a programmer error/);
	});

	it("throws when an insertion sits inside a replaced span", () => {
		const edits = [edit(0, 4, "x"), edit(2, 0, "y")];
		assert.throws(() => MarkdownEdit.applyAll("abcdefgh", edits), /overlapping edits are a programmer error/);
	});

	it("does not mutate the input edits array", () => {
		const edits = [edit(4, 1, "B"), edit(0, 1, "A")];
		MarkdownEdit.applyAll("a b c", edits);
		assert.strictEqual(edits[0].offset, 4);
		assert.strictEqual(edits[1].offset, 0);
	});

	it("offsets are UTF-16 code units on astral content", () => {
		// "𝄞" occupies two UTF-16 code units, so "b" sits at offset 3.
		assert.strictEqual(MarkdownEdit.applyAll("a\u{1D11E}b", [edit(3, 1, "c")]), "a\u{1D11E}c");
		// Splicing the surrogate pair itself out as a unit.
		assert.strictEqual(MarkdownEdit.applyAll("a\u{1D11E}b", [edit(1, 2, "-")]), "a-b");
	});

	it("empty edits array returns the text unchanged", () => {
		assert.strictEqual(MarkdownEdit.applyAll("unchanged", []), "unchanged");
	});
});

describe("MarkdownEdit.applyAll with an edit outside the text", () => {
	const edit = (offset: number, length: number, content: string) =>
		MarkdownEdit.MarkdownEdit.make({ offset, length, content });

	it("refuses it, naming itself, the edit and the length of the text", () => {
		assert.throws(
			() => MarkdownEdit.applyAll("ab", [edit(5, 0, "X"), edit(3, 0, "Y")]),
			Error,
			/^MarkdownEdit\.applyAll received an edit outside the text at offset 5 with length 0; the text has length 2$/,
		);
		assert.throws(
			() => MarkdownEdit.applyAll("abc", [edit(-1, 0, "X")]),
			Error,
			/^MarkdownEdit\.applyAll received an edit outside the text at offset -1 with length 0; the text has length 3$/,
		);
		assert.throws(
			() => MarkdownEdit.applyAll("abc", [edit(2, 2, "")]),
			Error,
			/^MarkdownEdit\.applyAll received an edit outside the text at offset 2 with length 2; the text has length 3$/,
		);
	});
});
