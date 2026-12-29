// A list or a mapping written into a flow collection is written in flow style:
// a block collection cannot stand inside brackets or braces.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import type * as YamlEdit from "../src/YamlEdit.js";
import * as YamlFormat from "../src/YamlFormat.js";

const edit = (text: string, path: YamlEdit.Path, value: unknown, options?: Yaml.StringifyOptions): string =>
	Result.getOrThrow(YamlFormat.modifyToStringResult(text, path, value, options));
const read = (text: string): unknown => Result.getOrThrow(Yaml.parseResult(text));

const VALUES: ReadonlyArray<unknown> = [
	["", "z"],
	{ k: 1, l: "x" },
	[],
	{},
	[[1, 2], { k: [3] }],
	{ k: { l: [1, { m: 2 }] }, n: [] },
	["a, b", "[c]", "{d}", "e: f", "# g", "p\nq", " r ", null, true, "true", "1"],
	{ "a, b": 1, "[c]": 2, "p\nq": "p\nq\n", "": null, "e: f": "x #y", "?": "-" },
];

describe("a collection written into a flow collection", () => {
	it("is written in flow style", () => {
		assert.strictEqual(edit("[1, 2]\n", [0], ["", "z"]), "[['', z], 2]\n");
		assert.strictEqual(edit("[1, 2]\n", [2], { k: [1], l: {} }), "[1, 2, {k: [1], l: {}}]\n");
		assert.strictEqual(edit("a: {b: 1, c: 2} # e\n", ["a", "b"], { k: 1 }), "a: {b: {k: 1}, c: 2} # e\n");
		assert.strictEqual(edit("a: {b: 1}\n", ["a", "c"], [1, 2]), "a: {b: 1, c: [1, 2]}\n");
	});

	it("leaves a collection written beside a flow collection in block style", () => {
		assert.strictEqual(edit("a: [1, 2]\nb: 3\n", ["b"], [4]), "a: [1, 2]\nb:\n- 4\n");
		assert.strictEqual(edit("a: [1, 2]\n", ["a"], [4]), "a:\n- 4\n");
	});

	it("gives the edited value at the first, a middle and the last position, and past it", () => {
		for (const value of VALUES) {
			for (const options of [undefined, Yaml.StringifyOptions.make({ indent: 4, lineWidth: 10 })]) {
				for (const position of [0, 1, 2, 3]) {
					const items: Array<unknown> = [1, 2, 3];
					items[position] = value;
					const key = "abcd"[position] ?? "";
					const entries = { a: 1, b: 2, c: 3, [key]: value };
					const shown = `${JSON.stringify(value)} at ${position}`;
					assert.deepStrictEqual(read(edit("[1, 2, 3]\n", [position], value, options)), items, shown);
					assert.deepStrictEqual(read(edit("{a: 1, b: 2, c: 3}\n", [key], value, options)), entries, shown);
					assert.deepStrictEqual(
						read(edit("- x: [0, [1, 2, 3]]\n  y: 1\n", [0, "x", 1, position], value, options)),
						[{ x: [0, items], y: 1 }],
						shown,
					);
					assert.deepStrictEqual(
						read(edit("[\n  1, # one\n  2,\n  # three\n  3\n]\n", [position], value, options)),
						items,
						shown,
					);
				}
			}
		}
	});
});
