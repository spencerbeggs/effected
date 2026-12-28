import { assert, describe, it } from "@effect/vitest";
import type { DocumentLineEnding } from "../src/index.js";
import { LineEnding } from "../src/index.js";

describe("LineEnding", () => {
	it.each([
		["", "\n"],
		["no break", "\n"],
		["a\nb\n", "\n"],
		["a\r\nb\r\n", "\r\n"],
		["a\rb\r", "\r"],
		["a\r\nb\r\nc\n", "\r\n"],
		["a\r\nb\n", "\n"],
		["a\r\nb\r", "\r\n"],
		["a\nb\r", "\n"],
		["a\u2028b", "\n"],
		["\uFEFFa\r\n", "\r\n"],
	] as const)("detects the ending of %j", (text, ending) => {
		assert.strictEqual(LineEnding.detect(text), ending);
	});

	it("normalizes and applies every break", () => {
		assert.strictEqual(LineEnding.normalize("a\r\nb\rc\n\r\r\n"), "a\nb\nc\n\n\n");
		assert.strictEqual(LineEnding.apply("a\r\nb\rc\n", "\r\n"), "a\r\nb\r\nc\r\n");
	});

	it("leaves U+2028 and U+2029 as they are, since neither is a break", () => {
		assert.strictEqual(LineEnding.normalize("a\u2028b\u2029c"), "a\u2028b\u2029c");
		assert.strictEqual(LineEnding.apply("a\u2028b\u2029c", "\r\n"), "a\u2028b\u2029c");
	});

	it("re-applies a uniform document's own ending", () => {
		const documents: ReadonlyArray<readonly [string, DocumentLineEnding]> = [
			["a\n\nb\n", "\n"],
			["a\r\n\r\nb\r\n", "\r\n"],
			["a\r\rb\r", "\r"],
		];
		for (const [text, ending] of documents) {
			assert.strictEqual(LineEnding.detect(text), ending);
			assert.strictEqual(LineEnding.apply(LineEnding.normalize(text), LineEnding.detect(text)), text);
		}
	});
});
