// The comment above a document's first entry is its header: a license, a
// schema pragma, a "do not edit". Removing the first entry must not take it.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import type * as YamlEdit from "../src/YamlEdit.js";
import * as YamlFormat from "../src/YamlFormat.js";

const remove = (text: string, path: YamlEdit.Path): string =>
	Result.getOrThrow(YamlFormat.modifyToStringResult(text, path, undefined));

const cases: ReadonlyArray<readonly [name: string, text: string, path: YamlEdit.Path, expected: string]> = [
	["directly above the key", "# h\nname: a\nport: 1\n", ["name"], "# h\nport: 1\n"],
	["separated by a blank line", "# h\n\nname: a\nport: 1\n", ["name"], "# h\n\nport: 1\n"],
	["in several blocks", "# h\n# h2\n\n# own\nname: a\nport: 1\n", ["name"], "# h\n# h2\n\n# own\nport: 1\n"],
	["ahead of the next key's comment", "# h\n\nname: a\n# p\nport: 1\n", ["name"], "# h\n\n# p\nport: 1\n"],
	["and the next key's blank line", "# h\nname: a\n\nport: 1\n", ["name"], "# h\n\nport: 1\n"],
	["with one blank line, not two", "# h\n\nname: a\n\nport: 1\n", ["name"], "# h\n\nport: 1\n"],
	["when the key was the only one", "# h\n\nname: a\n", ["name"], "# h\n\n{}\n"],
	["and the comment at the end", "# h\nname: a\n# end\n", ["name"], "# h\n{}\n# end\n"],
	["over a tagged mapping", "# h\n!!map\nname: a\nport: 1\n", ["name"], "# h\n!!map\nport: 1\n"],
	["over a flow mapping", "# h\n{a: 1, b: 2}\n", ["a"], "# h\n{b: 2}\n"],
	["over a list", "# h\n\n- a\n- b\n", [0], "# h\n\n- b\n"],
	["above a document marker", "# h\n---\nname: a\nport: 1\n", ["name"], "# h\n---\nport: 1\n"],
	["below a document marker", "---\n# h\nname: a\nport: 1\n", ["name"], "---\n# h\nport: 1\n"],
	["behind a byte order mark", "\uFEFF# h\nname: a\nport: 1\n", ["name"], "\uFEFF# h\nport: 1\n"],
];

describe("removing the first entry of a document keeps the header comment", () => {
	for (const [name, text, path, expected] of cases) {
		it(name, () => {
			assert.strictEqual(remove(text, path), expected);
			assert.strictEqual(remove(text.replaceAll("\n", "\r\n"), path), expected.replaceAll("\n", "\r\n"));
		});
	}

	it("removing every key in turn keeps it to the end", () => {
		let text = "# h\n\na: 1\nb: 2\nc: 3\n";
		for (const key of ["a", "b", "c"]) text = remove(text, [key]);
		assert.strictEqual(text, "# h\n\n{}\n");
		assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(text)), {});
	});
});

// One rule: no edit deletes a comment that stands above the first key, since nothing tells it from a header. A sort
// deletes nothing, so there it can go with its key.
describe("a comment directly above the first key", () => {
	const text = "# about b\nb: 1\na: 2\n";

	it("stays when the key is removed", () => {
		assert.strictEqual(remove(text, ["b"]), "# about b\na: 2\n");
	});

	it("goes with the key when the keys are sorted, and a blank line below it makes it the header", () => {
		const options = YamlFormat.FormatOptions.make({ sortKeys: true });
		assert.strictEqual(YamlFormat.formatToString(text, undefined, options), "a: 2\n# about b\nb: 1\n");
		assert.strictEqual(YamlFormat.formatToString("# h\n\nb: 1\na: 2\n", undefined, options), "# h\n\na: 2\nb: 1\n");
	});
});

describe("a comment that is not the header goes with its entry", () => {
	it("above a later key, above a nested first key and inside a flow mapping", () => {
		assert.strictEqual(remove("# h\na: 1\n# own\nb: 2\n", ["b"]), "# h\na: 1\n");
		assert.strictEqual(remove("x:\n  a: 1\n  # own\n  b: 2\n", ["x", "b"]), "x:\n  a: 1\n");
		assert.strictEqual(remove("{\n  # own\n  a: 1,\n  b: 2\n}\n", ["a"]), "{b: 2}\n");
	});
});

describe("the header above a flow collection", () => {
	const edit = (text: string, path: YamlEdit.Path, value: unknown): string =>
		Result.getOrThrow(YamlFormat.modifyToStringResult(text, path, value));

	it("goes inside the brackets with the first entry when the document is written again", () => {
		assert.strictEqual(edit("# h\n{a: 1}\n", ["z"], 2), "{\n  # h\n  a: 1,\n  z: 2\n}\n");
		assert.strictEqual(edit("# h\n[1]\n", [1], 2), "[\n  # h\n  1,\n  2\n]\n");
		assert.strictEqual(edit("# h\n{a: 1}\n", ["a"], [1]), "{\n  # h\n  a: [1]\n}\n");
	});

	it("stays above it when that entry goes, is written in place, or a marker stands between", () => {
		assert.strictEqual(edit("# h\n{a: 1, b: 2}\n", ["a"], undefined), "# h\n{b: 2}\n");
		assert.strictEqual(edit("# h\n[1]\n", [0], [5]), "# h\n[[5]]\n");
		assert.strictEqual(edit("# h\n{a: 1}\n", ["a"], 5), "# h\n{a: 5}\n");
		assert.strictEqual(edit("# h\n---\n{a: 1}\n", ["z"], 2), "# h\n---\n{a: 1, z: 2}\n");
	});
});
