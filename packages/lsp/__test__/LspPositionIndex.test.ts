import { assert, describe, it } from "@effect/vitest";
import type { LspPositionEncoding } from "../src/index.js";
import { LspPositionIndex } from "../src/index.js";
import { offsetOf, positionOf } from "./helpers/applyEdit.js";

const ENCODINGS: ReadonlyArray<LspPositionEncoding> = ["utf-8", "utf-16", "utf-32"];

/** Every code-point boundary of `text` that is not inside a `\r\n`. */
const boundaries = (text: string): Array<number> => {
	const out: Array<number> = [];
	let at = 0;
	for (const point of text) {
		if (!(text.charCodeAt(at - 1) === 0x0d && text.charCodeAt(at) === 0x0a)) out.push(at);
		at += point.length;
	}
	out.push(text.length);
	return out;
};

describe("LspPositionIndex", () => {
	it("defaults to utf-16", () => {
		const index = LspPositionIndex.make("\u{1F600}x");
		assert.strictEqual(index.encoding, "utf-16");
		assert.deepStrictEqual(index.positionAt(2), { line: 0, character: 2 });
	});

	it("counts lines at LF, CRLF and a lone CR, and the empty text has one line", () => {
		assert.strictEqual(LspPositionIndex.make("").lineCount, 1);
		assert.strictEqual(LspPositionIndex.make("a\n").lineCount, 2);
		assert.strictEqual(LspPositionIndex.make("a\r\nb\rc\nd").lineCount, 4);
		const index = LspPositionIndex.make("a\r\nb\rc\nd");
		assert.deepStrictEqual(index.positionAt(3), { line: 1, character: 0 });
		assert.deepStrictEqual(index.positionAt(5), { line: 2, character: 0 });
		assert.deepStrictEqual(index.positionAt(7), { line: 3, character: 0 });
		assert.strictEqual(index.offsetAt({ line: 2, character: 1 }), 6);
	});

	it("counts the character in each encoding's units", () => {
		// "é" 2 bytes, U+1F600 4 bytes and 2 units, "€" 3 bytes: the offset of "x" on line 1.
		const text = "q\né\u{1F600}€x";
		const offset = text.indexOf("x");
		const expected: Record<LspPositionEncoding, number> = { "utf-8": 9, "utf-16": 4, "utf-32": 3 };
		for (const encoding of ENCODINGS) {
			const index = LspPositionIndex.make(text, encoding);
			assert.deepStrictEqual(index.positionAt(offset), { line: 1, character: expected[encoding] }, encoding);
			assert.strictEqual(index.offsetAt({ line: 1, character: expected[encoding] }), offset, encoding);
		}
	});

	it("counts a lone surrogate as one code point and three UTF-8 bytes", () => {
		const text = "𐀀\uDC00x";
		// A pair, then a lone low half, then "x".
		assert.deepStrictEqual(LspPositionIndex.make(text, "utf-8").positionAt(3), { line: 0, character: 7 });
		assert.deepStrictEqual(LspPositionIndex.make(text, "utf-32").positionAt(3), { line: 0, character: 2 });
		assert.deepStrictEqual(LspPositionIndex.make(text, "utf-16").positionAt(3), { line: 0, character: 3 });
	});

	describe("clamping", () => {
		const text = "ab\r\ncd";
		for (const encoding of ENCODINGS) {
			const index = LspPositionIndex.make(text, encoding);
			it(`${encoding}: offsets outside the text clamp to its ends`, () => {
				assert.deepStrictEqual(index.positionAt(-5), { line: 0, character: 0 });
				assert.deepStrictEqual(index.positionAt(99), { line: 1, character: 2 });
			});
			it(`${encoding}: an offset inside a CRLF reads as the end of its line`, () => {
				assert.deepStrictEqual(index.positionAt(3), { line: 0, character: 2 });
			});
			it(`${encoding}: lines outside the text read as its ends, characters outside a line as its ends`, () => {
				assert.strictEqual(index.offsetAt({ line: -1, character: 3 }), 0);
				assert.strictEqual(index.offsetAt({ line: 7, character: 0 }), text.length);
				assert.strictEqual(index.offsetAt({ line: 0, character: 99 }), 2, "before the terminator");
				assert.strictEqual(index.offsetAt({ line: 0, character: -4 }), 0);
				assert.strictEqual(index.offsetAt({ line: 1, character: 99 }), text.length);
			});
		}

		it("a character past a line ends there even when a later checkpoint has fewer units than it", () => {
			// Line 0 ends at offset 10, far before the checkpoint (offset 128) whose total is nearest character 150.
			const long = `${"a".repeat(10)}\n${"b".repeat(300)}`;
			const index = LspPositionIndex.make(long, "utf-8");
			assert.strictEqual(index.offsetAt({ line: 0, character: 150 }), 10);
		});
	});

	describe("inside a code point", () => {
		it("an offset between a pair's halves reads as the pair's start, under every encoding", () => {
			const text = "a\u{1F600}b";
			const expected: Record<LspPositionEncoding, number> = { "utf-8": 1, "utf-16": 1, "utf-32": 1 };
			for (const encoding of ENCODINGS) {
				assert.deepStrictEqual(LspPositionIndex.make(text, encoding).positionAt(2), {
					line: 0,
					character: expected[encoding],
				});
			}
		});

		it("a utf-16 character between a pair's halves reads as the pair's start", () => {
			assert.strictEqual(LspPositionIndex.make("a\u{1F600}b").offsetAt({ line: 0, character: 2 }), 1);
		});

		it("a utf-8 character among a code point's bytes reads as its start", () => {
			const index = LspPositionIndex.make("a\u{1F600}é", "utf-8");
			for (const character of [2, 3, 4]) assert.strictEqual(index.offsetAt({ line: 0, character }), 1);
			assert.strictEqual(index.offsetAt({ line: 0, character: 5 }), 3);
			assert.strictEqual(index.offsetAt({ line: 0, character: 6 }), 3, "the middle of é");
			assert.strictEqual(index.offsetAt({ line: 0, character: 7 }), 4);
		});
	});

	it("throws RangeError on a non-integer, never clamping NaN", () => {
		const index = LspPositionIndex.make("abc");
		assert.throws(() => index.positionAt(Number.NaN), RangeError);
		assert.throws(() => index.positionAt(1.5), RangeError);
		assert.throws(() => index.offsetAt({ line: 0, character: Number.POSITIVE_INFINITY }), RangeError);
		assert.throws(() => index.offsetAt({ line: Number.NaN, character: 0 }), RangeError);
	});

	it("round-trips every boundary of a long mixed line, across many checkpoints, against the oracle", () => {
		const unit = "aé€\u{1F600}\uD800b";
		const text = `${unit.repeat(80)}\r\n${unit.repeat(40)}\r${unit.repeat(40)}`;
		for (const encoding of ENCODINGS) {
			const index = LspPositionIndex.make(text, encoding);
			for (const offset of boundaries(text)) {
				const position = index.positionAt(offset);
				assert.deepStrictEqual(position, positionOf(text, offset, encoding), `${encoding} @${offset}`);
				assert.strictEqual(index.offsetAt(position), offset, `${encoding} @${offset}`);
				assert.strictEqual(offsetOf(text, position, encoding), offset, `${encoding} @${offset}`);
			}
		}
	});
});
