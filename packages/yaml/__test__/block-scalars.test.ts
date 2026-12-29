// A block scalar is no key, so what follows it is never its value, and an
// indentation indicator in its header settles where its text starts.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";

const read = (text: string): unknown => Result.getOrThrow(Yaml.parseResult(text));

describe("a block scalar that ends a list", () => {
	it("is an item of its own when a key follows the list", () => {
		assert.deepStrictEqual(read("all:\n- |\n  x\nk: 1\n"), { all: ["x\n"], k: 1 });
		assert.deepStrictEqual(read("all:\n- a\n- >-\n  x\n  y\nk: 1\n"), { all: ["a", "x y"], k: 1 });
		assert.deepStrictEqual(read("all:\n  - |\n    x\nk: 1\n"), { all: ["x\n"], k: 1 });
		assert.deepStrictEqual(read("a:\n  b:\n  - |\n    x\n  c: 2\nk: 1\n"), { a: { b: ["x\n"], c: 2 }, k: 1 });
		assert.deepStrictEqual(read("a:\n  b:\n  - |\n    x\nk: 1\n"), { a: { b: ["x\n"] }, k: 1 });
		assert.deepStrictEqual(read("all:\n- - |\n    x\nk: 1\n"), { all: [["x\n"]], k: 1 });
		assert.deepStrictEqual(read("all:\n- &a !!str |\n  x\nk: *a\n"), { all: ["x\n"], k: "x\n" });
		assert.deepStrictEqual(read("all:\r\n- |\r\n  x\r\nk: 1\r\n"), { all: ["x\n"], k: 1 });
	});

	it("still reads a mapping whose value is one", () => {
		assert.deepStrictEqual(read("all:\n- a: |\n    x\n  b: 1\nk: 1\n"), { all: [{ a: "x\n", b: 1 }], k: 1 });
	});
});

describe("a line of spaces ahead of a block scalar's text", () => {
	it("is text when the header says where the text starts", () => {
		assert.deepStrictEqual(read("v: |2-\n   \n\n  x\n"), { v: " \n\nx" });
		assert.deepStrictEqual(read("v: >2-\n   \n  x\nk: 1\n"), { v: " \nx", k: 1 });
		assert.deepStrictEqual(read("- |2-\n   \n  x\n"), [" \nx"]);
	});

	it("is refused when the text starts at a smaller indentation the reader had to find", () => {
		assert.isTrue(Result.isFailure(Yaml.parseResult("v: |\n   \n  x\n")));
	});
});
