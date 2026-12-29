import { assert, describe, it } from "@effect/vitest";
import * as ByteOrderMark from "../src/ByteOrderMark.js";

const MARK = "\uFEFF";
const bytes = (...values: ReadonlyArray<number>) => Uint8Array.from(values);

describe("ByteOrderMark", () => {
	it("knows only the first mark of a text", () => {
		assert.deepStrictEqual(ByteOrderMark.split(`${MARK}a`), { bom: true, text: "a" });
		assert.deepStrictEqual(ByteOrderMark.split(`${MARK}${MARK}a`), { bom: true, text: `${MARK}a` });
		assert.deepStrictEqual(ByteOrderMark.split(`a${MARK}b`), { bom: false, text: `a${MARK}b` });
		assert.deepStrictEqual(ByteOrderMark.split(MARK), { bom: true, text: "" });
		assert.deepStrictEqual(ByteOrderMark.split(""), { bom: false, text: "" });
	});

	it("detects and strips a text's mark", () => {
		assert.isTrue(ByteOrderMark.detect(`${MARK}a`));
		assert.isFalse(ByteOrderMark.detect(`a${MARK}`));
		assert.isFalse(ByteOrderMark.detect(""));
		assert.strictEqual(ByteOrderMark.strip(`${MARK}${MARK}a`), `${MARK}a`);
		assert.strictEqual(ByteOrderMark.strip("a"), "a");
	});

	it("restores what split took", () => {
		for (const text of ["", MARK, `${MARK}${MARK}a`, `${MARK}a\r\nb`, "a"]) {
			const { bom, text: rest } = ByteOrderMark.split(text);
			assert.strictEqual(ByteOrderMark.restore(rest, { bom }), text);
		}
	});

	it("knows the UTF-8 bytes, as many as it says", () => {
		const marked = bytes(0xef, 0xbb, 0xbf, 0x61);
		assert.isTrue(ByteOrderMark.detectBytes(marked));
		assert.strictEqual(marked.length - ByteOrderMark.stripBytes(marked).length, ByteOrderMark.BYTE_LENGTH);
		assert.strictEqual(new TextEncoder().encode(MARK).length, ByteOrderMark.BYTE_LENGTH);
	});

	it("strips the UTF-8 bytes and nothing shorter", () => {
		assert.deepStrictEqual(ByteOrderMark.stripBytes(bytes(0xef, 0xbb, 0xbf, 0x61)), bytes(0x61));
		assert.deepStrictEqual(ByteOrderMark.stripBytes(bytes(0xef, 0xbb)), bytes(0xef, 0xbb));
		assert.isFalse(ByteOrderMark.detectBytes(bytes()));
	});

	it.each([
		["a marked file", [0xef, 0xbb, 0xbf, 0x61], { bom: true, text: "a" }],
		["an unmarked file", [0x61], { bom: false, text: "a" }],
		["no bytes", [], { bom: false, text: "" }],
		["two marks", [0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, 0x61], { bom: true, text: `${MARK}a` }],
		["a lone partial mark", [0xef, 0xbb], { bom: false, text: "\uFFFD" }],
	] as const)("splits the bytes of %s into the mark and the decoded text", (_name, values, split) => {
		assert.deepStrictEqual(ByteOrderMark.splitBytes(bytes(...values)), split);
	});

	it("strips without copying", () => {
		const marked = bytes(0xef, 0xbb, 0xbf, 0x61);
		assert.strictEqual(ByteOrderMark.stripBytes(marked).buffer, marked.buffer);
	});

	it.each([
		["UTF-16 LE", [0xff, 0xfe, 0x61, 0x00]],
		["UTF-16 BE", [0xfe, 0xff, 0x00, 0x61]],
		["UTF-32 LE", [0xff, 0xfe, 0x00, 0x00]],
		["UTF-32 BE", [0x00, 0x00, 0xfe, 0xff]],
	])("does not know a %s mark", (_name, values) => {
		assert.isFalse(ByteOrderMark.detectBytes(bytes(...values)));
		assert.deepStrictEqual(ByteOrderMark.stripBytes(bytes(...values)), bytes(...values));
	});
});
