// What the writer and the formatter hand back reads as what went in, holds every comment once, and does not change
// again. One group for each defect that broke this.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import { assertFormats } from "./support/faithful.js";

const stringify = (value: unknown, options?: Partial<Yaml.StringifyOptions>): string => {
	const text = Result.getOrThrow(Yaml.stringifyResult(value, Yaml.StringifyOptions.make({ ...options })));
	assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(text)), value, text);
	return text;
};

describe("a block scalar in a nested collection", () => {
	it("is written with empty lines that hold no spaces", () => {
		assert.strictEqual(stringify({ k: { a: "p\n\nq" } }), "k:\n  a: |-\n    p\n\n    q\n");
		assert.strictEqual(stringify([["p\n\nq"]]), "- - |-\n    p\n\n    q\n");
		assert.strictEqual(stringify([{ a: "p\n\nq" }]), "- a: |-\n    p\n\n    q\n");
		assert.strictEqual(stringify({ k: { l: ["p\n\nq\n"] } }), "k:\n  l:\n  - |\n    p\n\n    q\n");
	});
});

describe("a key that ends in a name, in a flow mapping", () => {
	it("stands off its colon, which would be a part of the name", () => {
		assertFormats("[&a 1, {*a : 2}]", "[&a 1, {*a : 2}]\n");
		assertFormats("[{!!str : 1}]", "[{!!str : 1}]\n");
		assertFormats("[{!!null : 1, b: 2}]\n", "[{!!null : 1, b: 2}]\n");
		assertFormats("{&x : a}", "{&x : a}\n");
		assertFormats("[&x : 1]", "[{&x : 1}]\n");
		assertFormats("[? &x : 1]", "[{&x : 1}]\n");
		assertFormats("[{&x : {a}}]", "[{&x : {a: null}}]\n");
	});

	it("does so with no value", () => {
		assertFormats("{!}", "{! : null}\n");
		assertFormats("{&x }", "{&x : null}\n");
		assertFormats("{&x, *x}", "{&x : null, *x : null}\n");
	});

	it("leaves the colon right behind a key that ends in text or a bracket", () => {
		assertFormats("{&x a: 1, ! b: 2, &y [c]: 3}", "{&x a: 1, ! b: 2, &y [c]: 3}\n");
	});
});
