import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import type { LspPositionIndex } from "../src/index.js";
import { LspEdit } from "../src/index.js";
import { applyEdit } from "./helpers/applyEdit.js";

const ENCODINGS: ReadonlyArray<LspPositionIndex.Encoding> = ["utf-8", "utf-16", "utf-32"];

const edit = (before: string, after: string, encoding: LspPositionIndex.Encoding = "utf-16"): LspEdit.TextEdit => {
	const result = LspEdit.replacement(before, after, { encoding });
	if (Option.isNone(result)) throw new Error("expected an edit");
	return result.value;
};

const range = (sl: number, sc: number, el: number, ec: number) => ({
	start: { line: sl, character: sc },
	end: { line: el, character: ec },
});

describe("LspEdit.replacement", () => {
	it("identical texts answer Option.none(), empty ones included", () => {
		assert.isTrue(Option.isNone(LspEdit.replacement("same\n", "same\n")));
		assert.isTrue(Option.isNone(LspEdit.replacement("", "")));
	});

	it("an insert mid-line is a zero-width range at that position", () => {
		assert.deepStrictEqual(edit("a [P](p.md) b\n", "a [P](/p.md) b\n"), {
			range: range(0, 6, 0, 6),
			newText: "/",
		});
	});

	it("defaults to utf-16 when no encoding is given", () => {
		const before = "é\u{1F600}x";
		assert.deepStrictEqual(
			Option.getOrThrow(LspEdit.replacement(before, "é\u{1F600}y")),
			edit(before, "é\u{1F600}y", "utf-16"),
		);
	});

	it("an empty before is an insertion at 0:0", () => {
		assert.deepStrictEqual(edit("", "abc\n"), { range: range(0, 0, 0, 0), newText: "abc\n" });
	});

	it("an empty after deletes the whole text", () => {
		assert.deepStrictEqual(edit("ab\ncd", ""), { range: range(0, 0, 1, 2), newText: "" });
	});

	it("a change at the very end is an insertion at the end of the last line", () => {
		assert.deepStrictEqual(edit("abc\nxyz", "abc\nxyzQ"), { range: range(1, 3, 1, 3), newText: "Q" });
		assert.deepStrictEqual(edit("abc\n", "abc\nQ"), { range: range(1, 0, 1, 0), newText: "Q" });
	});

	it("a multi-line change spans the first to the last differing line", () => {
		const before = "one\ntwo\nthree\nfour\n";
		const after = "one\n2\n3\nfour\n";
		const result = edit(before, after);
		assert.deepStrictEqual(result, { range: range(1, 0, 2, 5), newText: "2\n3" });
		assert.strictEqual(applyEdit(before, result), after);
	});

	it("the suffix never overlaps the prefix on a repeated run", () => {
		assert.deepStrictEqual(edit("aa", "aXXa"), { range: range(0, 1, 0, 1), newText: "XX" });
		assert.deepStrictEqual(edit("aXa", "aa"), { range: range(0, 1, 0, 2), newText: "" });
		assert.deepStrictEqual(edit("aaa", "aaaa"), { range: range(0, 3, 0, 3), newText: "a" });
	});

	describe("line endings", () => {
		it("counts lines across CRLF", () => {
			const before = "one\r\ntwo\r\nsee [P](p.md)\r\n";
			const after = before.replace("(p.md)", "(/p.md)");
			const result = edit(before, after);
			assert.deepStrictEqual(result.range, range(2, 8, 2, 8));
			assert.strictEqual(applyEdit(before, result), after);
		});

		it("counts a lone CR as a line ending", () => {
			const before = "a\rb\rc";
			assert.deepStrictEqual(edit(before, "a\rb\rX"), { range: range(2, 0, 2, 1), newText: "X" });
		});

		it("widens the start rather than split a CRLF: CRLF to LF", () => {
			// The shared prefix is "a\r"; splitting there would put the start between \r and \n.
			const before = "a\r\nb";
			const after = "a\rb";
			const result = edit(before, after);
			assert.deepStrictEqual(result, { range: range(0, 1, 1, 0), newText: "\r" });
			assert.strictEqual(applyEdit(before, result), after);
		});

		it("widens the end rather than split a CRLF: LF to CRLF", () => {
			// The shared suffix is "\nb"; ending the range at it would end between \r and \n in after's terms.
			const before = "a\nb";
			const after = "a\r\nb";
			const result = edit(before, after);
			assert.strictEqual(applyEdit(before, result), after);
			assert.isFalse(result.newText.startsWith("\n"));
			assert.isFalse(result.newText.endsWith("\r"));
		});

		it("widens the end rather than split a CRLF in before", () => {
			// Shared suffix "\nz": the end would fall after before's "\r".
			const before = "x\r\nz";
			const after = "y\nz";
			const result = edit(before, after);
			assert.deepStrictEqual(result, { range: range(0, 0, 1, 0), newText: "y\n" });
			assert.strictEqual(applyEdit(before, result), after);
		});

		it("a unit the prefix gives back to a CRLF can still join the suffix (property-test counterexample)", () => {
			// The raw prefix "\r" would split after's "\r\n"; once it backs off, the "\r" is the shared suffix.
			assert.deepStrictEqual(edit("\r", "\r\n\r"), { range: range(0, 0, 0, 0), newText: "\r\n" });
			assert.deepStrictEqual(edit("\uD83D", "\u{1F600}\uD83D"), { range: range(0, 0, 0, 0), newText: "\u{1F600}" });
		});

		it("no range end ever falls inside a CRLF, over a CRLF grid", () => {
			const pieces = ["", "a", "\r", "\n", "\r\n", "b\r\n"];
			for (const a of pieces)
				for (const b of pieces)
					for (const c of pieces) {
						const before = `${a}${b}x${c}`;
						const after = `${a}${c}y${b}`;
						const result = LspEdit.replacement(before, after);
						if (Option.isSome(result)) assert.strictEqual(applyEdit(before, result.value), after);
					}
		});
	});

	describe("surrogate pairs", () => {
		it("never splits a pair at the start", () => {
			// U+1F600 and U+1F601 share their high surrogate, so the raw prefix ends inside the pair.
			const before = "x \u{1F600} y";
			const after = "x \u{1F601} y";
			const result = edit(before, after);
			assert.deepStrictEqual(result, { range: range(0, 2, 0, 4), newText: "\u{1F601}" });
			assert.strictEqual(applyEdit(before, result), after);
		});

		it("never splits a pair at the end", () => {
			// U+1F600 and U+1F200 share their low surrogate (0xDE00), so the raw suffix starts inside the pair.
			const before = "x\u{1F600}";
			const after = "x\u{1F200}";
			assert.strictEqual("\u{1F600}".charCodeAt(1), "\u{1F200}".charCodeAt(1));
			const result = edit(before, after);
			assert.deepStrictEqual(result, { range: range(0, 1, 0, 3), newText: "\u{1F200}" });
		});

		it("never splits a pair at either end, under every encoding", () => {
			const before = "\u{1F600}a\u{1F600}";
			const after = "\u{1F601}a\u{1F200}";
			for (const encoding of ENCODINGS) {
				const result = edit(before, after, encoding);
				assert.strictEqual(result.newText, after, encoding);
				assert.strictEqual(applyEdit(before, result, encoding), after, encoding);
			}
		});
	});

	describe("byte-order mark", () => {
		it("a BOM both texts share is never covered", () => {
			const before = '\uFEFF---\nokf_version: "0.2"\n---\n';
			const after = before.replace("0.2", "0.3");
			const result = edit(before, after);
			assert.deepStrictEqual(result, { range: range(1, 16, 1, 17), newText: "3" });
			assert.strictEqual(applyEdit(before, result), after);
		});

		it("a change at the very start of a BOM buffer starts after the BOM", () => {
			const result = edit("\uFEFFabc", "\uFEFFXbc");
			assert.deepStrictEqual(result, { range: range(0, 1, 0, 2), newText: "X" });
			assert.deepStrictEqual(edit("\uFEFFabc", "\uFEFFXbc", "utf-8").range, range(0, 3, 0, 4));
		});

		it("adding or removing a BOM is an edit of the BOM alone", () => {
			assert.deepStrictEqual(edit("abc", "\uFEFFabc"), { range: range(0, 0, 0, 0), newText: "\uFEFF" });
			assert.deepStrictEqual(edit("\uFEFFabc", "abc"), { range: range(0, 0, 0, 1), newText: "" });
		});
	});

	describe("position encodings", () => {
		// "é" is 1 UTF-16 unit, 2 UTF-8 bytes, 1 code point; "\u{1F600}" is 2 units, 4 bytes, 1 point;
		// "€" is 1 unit, 3 bytes, 1 point.
		const before = "é\u{1F600}€-x\né\u{1F600}€-x";
		const after = "é\u{1F600}€-y\né\u{1F600}€-y";

		const expected: Record<LspPositionIndex.Encoding, number> = { "utf-16": 5, "utf-8": 10, "utf-32": 4 };

		for (const encoding of ENCODINGS) {
			it(`${encoding} counts the character offset in its own units`, () => {
				const result = edit(before, after, encoding);
				const at = expected[encoding];
				assert.deepStrictEqual(result.range, range(0, at, 1, at + 1));
				assert.strictEqual(applyEdit(before, result, encoding), after);
			});
		}

		it("utf-8 counts a lone surrogate as the three bytes of U+FFFD", () => {
			const before = "\uD800ab";
			assert.deepStrictEqual(edit(before, "\uD800aX", "utf-8").range, range(0, 4, 0, 5));
			assert.deepStrictEqual(edit(before, "\uD800aX", "utf-32").range, range(0, 2, 0, 3));
		});
	});
});

describe("LspEdit.makeWorkspaceEdit", () => {
	it("builds one versioned documentChanges entry (LSP 3.17 TextDocumentEdit)", () => {
		const textEdit = edit("a", "b");
		const change = LspEdit.makeWorkspaceEdit("file:///a.md", 7, [textEdit]);
		assert.deepStrictEqual(change, {
			documentChanges: [{ textDocument: { uri: "file:///a.md", version: 7 }, edits: [textEdit] }],
		});
	});

	it("keeps a null version for a document that is not open, and an empty edit list", () => {
		assert.deepStrictEqual(LspEdit.makeWorkspaceEdit("file:///b.md", null, []), {
			documentChanges: [{ textDocument: { uri: "file:///b.md", version: null }, edits: [] }],
		});
	});

	it("copies the edits instead of retaining the caller's array", () => {
		const edits = [edit("a", "b")];
		const change = LspEdit.makeWorkspaceEdit("file:///a.md", 1, edits);
		edits.push(edit("c", "d"));
		assert.strictEqual(change.documentChanges[0]?.edits.length, 1);
	});

	it("composes with replacement's Option through Option.toArray", () => {
		const none = LspEdit.makeWorkspaceEdit("file:///a.md", 1, Option.toArray(LspEdit.replacement("x", "x")));
		assert.deepStrictEqual(none.documentChanges[0]?.edits, []);
	});
});
