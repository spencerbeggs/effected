// What `indent` lays out reads back as what was written, at every width. An
// entry of a list starts two columns past the `-` whatever the width is, so its
// later lines stand there too.
//
// The literals are what `yaml@2.9.1` writes for the same value with the same
// `indent`, where its lists under a key are indented as `indentSequences` asks.
// The package is no dependency of this suite: never regenerate them with our own writer.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";

const MAPS = [{ a: "x", b: 1 }];
const LISTS = [[1, 2], 3];
const DEEP = {
	k: [
		{ a: 1, b: [1, 2] },
		{ c: { d: 1, e: 2 }, f: 3 },
	],
};
const STRINGS = [["p\nq", 2], { a: "p\nq", b: 1 }];

const WRITTEN: ReadonlyArray<readonly [indent: number, value: unknown, text: string]> = [
	[1, MAPS, "- a: x\n  b: 1\n"],
	[4, MAPS, "- a: x\n  b: 1\n"],
	[8, MAPS, "- a: x\n  b: 1\n"],
	[1, LISTS, "- - 1\n  - 2\n- 3\n"],
	[4, LISTS, "- - 1\n  - 2\n- 3\n"],
	[8, LISTS, "- - 1\n  - 2\n- 3\n"],
	[1, DEEP, "k:\n - a: 1\n   b:\n    - 1\n    - 2\n - c:\n    d: 1\n    e: 2\n   f: 3\n"],
	[
		4,
		DEEP,
		"k:\n    - a: 1\n      b:\n          - 1\n          - 2\n    - c:\n          d: 1\n          e: 2\n      f: 3\n",
	],
	[
		8,
		DEEP,
		"k:\n        - a: 1\n          b:\n                  - 1\n                  - 2\n        - c:\n                  d: 1\n                  e: 2\n          f: 3\n",
	],
	[1, STRINGS, "- - |-\n    p\n    q\n  - 2\n- a: |-\n   p\n   q\n  b: 1\n"],
	[4, STRINGS, "- - |-\n    p\n    q\n  - 2\n- a: |-\n      p\n      q\n  b: 1\n"],
	[8, STRINGS, "- - |-\n    p\n    q\n  - 2\n- a: |-\n          p\n          q\n  b: 1\n"],
];

/** What the kit writes for `reads`, or for an edit that gives it, where `reads` is what `yaml@2.9.1` reads from `text`. */
const ORACLE: ReadonlyArray<{
	readonly indent: number;
	readonly indentSequences: boolean;
	readonly edited: boolean;
	readonly text: string;
	readonly reads: unknown;
}> = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/oracle-readings/indent.json"), "utf8"));

/** Lists and mappings around `values`, `levels` deep, with and without an entry after the inner one. */
const nested = (values: ReadonlyArray<unknown>, levels: number): ReadonlyArray<unknown> =>
	levels === 0
		? values
		: [
				...values,
				...nested(
					values.flatMap((v) => [[v], [v, "z"], { k: v }, { k: v, z: v }]),
					levels - 1,
				),
			];
/** Written as an explicit entry: too long to stand before a `:`. */
const LONG = "k".repeat(1025);
const VALUES = nested([1, [1, 2], "p\nq", " p\nq\n", [], {}], 3).concat([
	[{ a: { b: [1], c: [[]] }, [LONG]: 1 }],
	[{ a: [1], [LONG]: [2] }, { [LONG]: { a: [1], b: [2] } }],
]);
const INDENTS = [1, 2, 3, 4, 5, 6, 7, 8];

const readsBack = (text: string, value: unknown): boolean => {
	const read = Yaml.parseResult(text);
	return Result.isSuccess(read) && JSON.stringify(read.success) === JSON.stringify(value);
};

describe("the indent option", () => {
	it("writes the entries of a list two columns past the dash", () => {
		for (const [indent, value, text] of WRITTEN) {
			const options = Yaml.StringifyOptions.make({ indent, indentSequences: true });
			assert.strictEqual(Result.getOrThrow(Yaml.stringifyResult(value, options)), text);
			const document = Result.getOrThrow(YamlDocument.parseResult(text));
			assert.strictEqual(Result.getOrThrow(document.stringifyResult(options)), text);
		}
	});

	it("writes text the oracle reads as the value", () => {
		assert.strictEqual(ORACLE.length, 240);
		for (const { indent, indentSequences, edited, text, reads } of ORACLE) {
			const options = Yaml.StringifyOptions.make({ indent, indentSequences });
			const value = edited ? (reads as [0, { readonly a: unknown }])[1].a : reads;
			const written = edited
				? Result.getOrThrow(YamlFormat.modifyToStringResult("- 0\n- a: 1\n", [1, "a"], value, options))
				: Result.getOrThrow(Yaml.stringifyResult(value, options));
			assert.strictEqual(written, text);
			assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(text)), reads, text);
		}
	});

	it("keeps a list at the column of its key unless told to indent it", () => {
		const options = Yaml.StringifyOptions.make({ indent: 4 });
		assert.strictEqual(
			Result.getOrThrow(Yaml.stringifyResult(DEEP, options)),
			"k:\n- a: 1\n  b:\n  - 1\n  - 2\n- c:\n      d: 1\n      e: 2\n  f: 3\n",
		);
	});

	it("reads a second list that stands at the column of its key in a list item", () => {
		for (const [text, value] of [
			["- a:\n  - 1\n  b:\n  - 2\n", [{ a: [1], b: [2] }]],
			["- a:\n  - 1\n  b: # c\n\n  - 2\n  - 3\n  c:\n  - 4\n- 5\n", [{ a: [1], b: [2, 3], c: [4] }, 5]],
			["k:\n- a:\n  - 1\n  b: &x\n  - 2\nz: 3\n", { k: [{ a: [1], b: [2] }], z: 3 }],
			["- - a:\n    - 1\n    b:\n    - c: 2\n      d:\n      - 3\n  - 4\n", [[{ a: [1], b: [{ c: 2, d: [3] }] }, 4]]],
		] as const) {
			assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(text)), value, text);
		}
		// On the line of the key it is still no value.
		assert.isTrue(Result.isFailure(Yaml.parseResult("- a:\n  - 1\n  b: - 2\n")));
	});

	it("gives an explicit entry left of a list to the mapping it stands in", () => {
		for (const [text, value] of [
			["- a:\n    - []\n  ? b\n  : 1\n", [{ a: [[]], b: 1 }]],
			["- a:\n    c:\n    - 1\n    d:\n    - 2\n  ? b\n  : 1\n", [{ a: { c: [1], d: [2] }, b: 1 }]],
		] as const) {
			assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(text)), value, text);
		}
	});

	it("counts an indentation indicator from the mapping behind any run of dashes", () => {
		for (const [text, value] of [
			["- - k: |2\n       p\n      q\n", [[{ k: " p\nq\n" }]]],
			["- - k: 1\n    l: |1\n      p\n     q\n", [[{ k: 1, l: " p\nq\n" }]]],
			["-   k: >1\n      p\n     q\n", [{ k: " p\nq\n" }]],
			["- ? |1\n     p\n    q\n  : 1\n", [{ "  p\n q\n": 1 }]],
			["? a\n: - k: |1\n      p\n     q\n", { a: [{ k: " p\nq\n" }] }],
		] as const) {
			assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(text)), value, text);
		}
	});

	for (const indentSequences of [false, true]) {
		it(`writes every nesting of lists and mappings so that it reads back, ${indentSequences ? "indented lists" : "lists at their key"}`, () => {
			const failed: Array<string> = [];
			for (const indent of INDENTS) {
				const options = { indent, indentSequences };
				const writing = Yaml.StringifyOptions.make(options);
				const formatting = YamlFormat.FormatOptions.make(options);
				for (const value of VALUES) {
					const written = Result.getOrThrow(Yaml.stringifyResult(value, writing));
					if (!readsBack(written, value)) failed.push(`written ${indent}: ${JSON.stringify(value)}`);
					const plain = Result.getOrThrow(Yaml.stringifyResult(value));
					if (YamlFormat.formatToString(plain, undefined, formatting) !== written) {
						failed.push(`formatted ${indent}: ${JSON.stringify(value)}`);
					}
					const edited = Result.getOrThrow(YamlFormat.modifyToStringResult("- 0\n- a: 1\n", [1, "a"], value, writing));
					if (!readsBack(edited, [0, { a: value }])) failed.push(`edited ${indent}: ${JSON.stringify(value)}`);
				}
			}
			assert.deepStrictEqual(failed.slice(0, 10), []);
		});
	}
});
