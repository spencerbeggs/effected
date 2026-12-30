// `find`, `pathOf` and `YamlFormat.modify` name an entry by the same path, so a
// caller that looks at a node and then edits at its path edits what it looked at.

import { assert, describe, it } from "@effect/vitest";
import { Option, Result } from "effect";
import * as YamlDocument from "../src/YamlDocument.js";
import type * as YamlEdit from "../src/YamlEdit.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlNode from "../src/YamlNode.js";

const rootOf = (text: string): YamlNode.YamlNode => {
	const { contents } = Result.getOrThrow(YamlDocument.parseResult(text));
	if (contents === null) return assert.fail("an empty document");
	return contents;
};
const valueAt = (text: string, path: YamlEdit.Path): Option.Option<unknown> =>
	Option.map(rootOf(text).find(path), (node) => node.toValue());

/** The offset at which `modify` writes over the value it finds at `path`. */
const editedAt = (text: string, path: YamlEdit.Path): number | undefined =>
	Result.getOrThrow(YamlFormat.modifyResult(text, path, "Z"))[0]?.offset;

const KEYS = "1: a\ntrue: b\nnull: c\n0x1F: d\n'8': e\nx: [p, q]\n";

const FOUND: ReadonlyArray<readonly [text: string, path: YamlEdit.Path, value: unknown]> = [
	[KEYS, [1], "a"],
	[KEYS, ["1"], "a"],
	[KEYS, ["true"], "b"],
	[KEYS, [""], "c"],
	[KEYS, ["31"], "d"],
	[KEYS, [8], "e"],
	[KEYS, ["x", 1], "q"],
	[KEYS, ["x", "1"], "q"],
	['"": a\n', [""], "a"],
	[": a\n", [""], "a"],
	["a: 1\na: 2\n", ["a"], 2],
	['90: a\n"90": b\n', [90], "b"],
	["&k x: 1\ny: {*k : 3}\n", ["y", "x"], 3],
];

describe("find and modify name the same entry by the same path", () => {
	for (const [text, path, value] of FOUND) {
		it(`${JSON.stringify(path)} in ${JSON.stringify(text)}`, () => {
			assert.deepStrictEqual(valueAt(text, path), Option.some(value));
			assert.strictEqual(editedAt(text, path), Option.getOrThrow(rootOf(text).find(path)).offset);
		});
	}

	it("and neither finds a key by the way it is written, or a collection as a key", () => {
		assert.deepStrictEqual(valueAt(KEYS, ["0x1F"]), Option.none());
		assert.deepStrictEqual(valueAt(KEYS, ["null"]), Option.none());
		assert.deepStrictEqual(valueAt("? [a]\n: 1\n", [""]), Option.none());
		assert.deepStrictEqual(valueAt("? {a: 1}\n: 1\n", ["null"]), Option.none());
	});

	it("an alias whose anchor is not below the node find starts at has no name", () => {
		const inner = Option.getOrThrow(rootOf("&k x: 1\ny: {*k : 3}\n").find(["y"]));
		assert.deepStrictEqual(inner.find(["x"]), Option.none());
	});
});

describe("pathOf gives the path find takes", () => {
	it("through keys that are no strings", () => {
		for (const [text, path] of FOUND) {
			const root = rootOf(text);
			const node = Option.getOrThrow(root.find(path));
			const names = path.map((segment, depth) => (depth === 1 && path[0] === "x" ? Number(segment) : String(segment)));
			assert.deepStrictEqual(root.pathOf(node), Option.some(names));
			assert.strictEqual(Option.getOrThrow(root.find(Option.getOrThrow(root.pathOf(node)))), node);
		}
	});

	it("and none for a value no path finds: one a later key hides, or one below a collection as a key", () => {
		const root = rootOf("a: 1\na: 2\n? [k]\n: v\n");
		if (!(root instanceof YamlNode.YamlMap)) return assert.fail("no mapping");
		const [first, second, third] = root.items;
		assert.deepStrictEqual(root.pathOf(first?.value as YamlNode.YamlNode), Option.none());
		assert.deepStrictEqual(root.pathOf(second?.value as YamlNode.YamlNode), Option.some(["a"]));
		assert.deepStrictEqual(root.pathOf(third?.value as YamlNode.YamlNode), Option.none());
	});
});

describe("an index of a list is a non-negative integer, or its decimal digits", () => {
	const REFUSED = ["", " 1", "1 ", "01", "+1", "-0", "1e0", "0x1", "1.0", "k", 0.5, -1, Number.NaN, Infinity];
	for (const segment of REFUSED) {
		it(`${typeof segment} ${JSON.stringify(segment)} ${String(segment)} is none`, () => {
			for (const path of [
				["x", segment],
				["x", segment, "deep"],
			]) {
				for (const value of ["Z", undefined]) {
					const failure = Result.getOrThrow(Result.flip(YamlFormat.modifyResult("x: [p, q]\n", path, value)));
					assert.deepStrictEqual(
						failure.diagnostics.map(({ code }) => code),
						["InvalidIndex"],
					);
				}
				assert.deepStrictEqual(valueAt("x: [p, q]\n", path), Option.none());
			}
		});
	}

	it("an index past the end still appends", () => {
		assert.strictEqual(
			Result.getOrThrow(YamlFormat.modifyToStringResult("x: [p, q]\n", ["x", "9"], "r")),
			"x: [p, q, r]\n",
		);
	});
});
