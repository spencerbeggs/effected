// @module-tag property
// Whatever the writer writes, the reader reads back: every short string over the
// characters that carry YAML's structure, in every place a string can stand, in
// every scalar style. A string the requested style cannot hold is written in one
// that can.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import type * as YamlEdit from "../src/YamlEdit.js";
import * as YamlFormat from "../src/YamlFormat.js";

const ALPHABET = [" ", "\n", "x", "\t", "\r", "#", ":", String.fromCodePoint(0)];

/** Every string over the alphabet of at most `length` characters. */
const upTo = (length: number): ReadonlyArray<string> => {
	let last = [""];
	const all = [...last];
	for (let i = 0; i < length; i++) {
		last = last.flatMap((s) => ALPHABET.map((c) => s + c));
		all.push(...last);
	}
	return all;
};

const LONGER = [
	" \n\nx",
	"  \n \nx\n",
	" x\ny",
	"x\n  y\n z\n",
	"\n\n x\n\n\ny \n",
	"x\n\n",
	"x\n---\ny",
	"x\n...\n",
	"x\n#y",
	"x \ty z",
	"x\t y z",
	"]\r\t&]",
	"a\u0000b",
	"- a",
	"? b",
	"a: b",
	"---",
	"%a",
	"|",
	"> x",
	"x'\ny\"",
	"\\",
	"true",
	"1",
	"null",
	"~",
];
const STRINGS = [...upTo(Depth.pick({ sample: 2, full: 4 })), ...LONGER];

const PLACES: ReadonlyArray<readonly [name: string, place: (s: string) => unknown]> = [
	["the whole document", (s) => s],
	["the last item, a key after the list", (s) => ({ all: [s], k: 1 })],
	["the last item of a nested list, a key after it", (s) => ({ a: { b: [s] }, k: 1 })],
	["an item of a list in a list", (s) => [[s], "z"]],
	["an item between items", (s) => ["y", s, "z"]],
	["a value", (s) => ({ v: s, k: 1 })],
	["a nested value", (s) => ({ a: { v: s }, k: 1 })],
	["a value in a list", (s) => ({ q: [{ a: s, b: s }], k: 1 })],
	["a key", (s) => ({ a: { [s]: s }, k: 1 })],
];

const STYLES = ["plain", "single-quoted", "double-quoted", "block-literal", "block-folded"] as const;
const LAYOUTS: ReadonlyArray<readonly [name: string, options: Partial<Yaml.StringifyOptions>]> = [
	["by default", {}],
	["with indented lists", { indentSequences: true }],
	["folded to a narrow line", { lineWidth: 4 }],
	["in flow collections", { defaultCollectionStyle: "flow" }],
	["with the styles forced", { forceDefaultStyles: true }],
];

const timeout = Depth.pick({ sample: 10_000, full: 300_000 });
const same = (text: string, value: unknown): boolean => {
	const reread = Yaml.parseResult(text);
	return Result.isSuccess(reread) && JSON.stringify(reread.success) === JSON.stringify(value);
};

describe("what is written reads back as itself", () => {
	for (const style of STYLES) {
		it(
			`every string as ${style}, stringified and formatted`,
			() => {
				const failed: Array<string> = [];
				for (const [layout, partial] of LAYOUTS) {
					const options = { defaultScalarStyle: style, ...partial };
					const writing = Yaml.StringifyOptions.make(options);
					const formatting = YamlFormat.FormatOptions.make(options);
					for (const [name, place] of PLACES) {
						for (const s of STRINGS) {
							const value = place(s);
							const written = Result.getOrThrow(Yaml.stringifyResult(value, writing));
							const plain = Result.getOrThrow(Yaml.stringifyResult(value));
							if (!same(written, value)) failed.push(`${layout}, ${name}: ${JSON.stringify(s)}`);
							if (!same(YamlFormat.formatToString(plain, undefined, formatting), value)) {
								failed.push(`formatted ${layout}, ${name}: ${JSON.stringify(s)}`);
							}
						}
					}
				}
				assert.deepStrictEqual(failed.slice(0, 20), []);
			},
			timeout,
		);

		it(
			`every string as ${style}, set by an edit`,
			() => {
				const edits: ReadonlyArray<readonly [text: string, path: YamlEdit.Path, expected: (s: string) => unknown]> = [
					["v: 1\nk: 1\n", ["v"], (s) => ({ v: s, k: 1 })],
					["all:\n- 1\nk: 1\n", ["all", 0], (s) => ({ all: [s], k: 1 })],
					["a:\n  b:\n  - 1\n  c: 2\nk: 1\n", ["a", "b", 0], (s) => ({ a: { b: [s], c: 2 }, k: 1 })],
					["{a: 1, b: 2}\n", ["a"], (s) => ({ a: s, b: 2 })],
				];
				const options = YamlFormat.FormatOptions.make({ defaultScalarStyle: style });
				const failed: Array<string> = [];
				for (const [text, path, expected] of edits) {
					for (const s of STRINGS) {
						const written = Result.getOrThrow(YamlFormat.modifyToStringResult(text, path, s, options));
						if (!same(written, expected(s))) failed.push(`${JSON.stringify(text)}: ${JSON.stringify(s)}`);
					}
				}
				assert.deepStrictEqual(failed.slice(0, 20), []);
			},
			timeout,
		);
	}
});
