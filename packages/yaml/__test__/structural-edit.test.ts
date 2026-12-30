// An edit that writes the document again (adding, appending, removing, writing
// a list) keeps two things of the file whatever it does to the spacing: its line
// ends and the comment at its top.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import type * as YamlEdit from "../src/YamlEdit.js";
import * as YamlFormat from "../src/YamlFormat.js";

const edit = (text: string, path: YamlEdit.Path, value: unknown, options?: Yaml.StringifyOptions): string =>
	Result.getOrThrow(YamlFormat.modifyToStringResult(text, path, value, options));
const read = (text: string): unknown => Result.getOrThrow(Yaml.parseResult(text));

/** The line breaks of a text that are not CRLF. */
const loneBreaks = (text: string): number => (text.replaceAll("\r\n", "").match(/[\r\n]/g) ?? []).length;

const SOURCE = "# header\r\nname:   app   # the name\r\nport: 80\r\non:\r\n    - push\r\n    - pull\r\n";

const EDITS: ReadonlyArray<readonly [name: string, path: YamlEdit.Path, value: unknown, expected: unknown]> = [
	["adding a key", ["host"], "h", { name: "app", port: 80, on: ["push", "pull"], host: "h" }],
	[
		"adding a mapping",
		["env"],
		{ a: 1, b: [2] },
		{ name: "app", port: 80, on: ["push", "pull"], env: { a: 1, b: [2] } },
	],
	["appending to a list", ["on", 2], "tag", { name: "app", port: 80, on: ["push", "pull", "tag"] }],
	["removing a key", ["port"], undefined, { name: "app", on: ["push", "pull"] }],
	["removing the first key", ["name"], undefined, { port: 80, on: ["push", "pull"] }],
	["removing an item", ["on", 0], undefined, { name: "app", port: 80, on: ["pull"] }],
	["writing a list over a scalar", ["port"], [1, 2], { name: "app", port: [1, 2], on: ["push", "pull"] }],
	["writing a list over the first value", ["name"], [1], { name: [1], port: 80, on: ["push", "pull"] }],
	["writing a string of several lines", ["port"], "a\nb\n", { name: "app", port: "a\nb\n", on: ["push", "pull"] }],
	["replacing the document", [], ["x", "y"], ["x", "y"]],
	["removing the document", [], undefined, null],
];

describe("an edit that writes the document again", () => {
	for (const [name, path, value, expected] of EDITS) {
		it(`keeps CRLF line ends and the header: ${name}`, () => {
			const written = edit(SOURCE, path, value);
			assert.strictEqual(loneBreaks(written), 0);
			assert.isTrue(written.startsWith("# header\r\n"), JSON.stringify(written));
			assert.deepStrictEqual(read(written), expected);
		});

		it(`adds no carriage return to an LF document: ${name}`, () => {
			const written = edit(SOURCE.replaceAll("\r\n", "\n"), path, value);
			assert.notInclude(written, "\r");
			assert.isTrue(written.startsWith("# header\n"), JSON.stringify(written));
			assert.deepStrictEqual(read(written), expected);
		});
	}

	it("keeps the header over a list whose first item is replaced", () => {
		assert.strictEqual(edit("# h\n- a\n- b\n", [0], ["x"]), "# h\n- - x\n- b\n");
		assert.strictEqual(edit("# h\n\n- a\n- b\n", [0], { q: 1 }), "# h\n\n- q: 1\n- b\n");
	});

	it("keeps the header over a document of any shape that is replaced", () => {
		assert.strictEqual(edit("# h\na\n", [], ["x"]), "# h\n- x\n");
		assert.strictEqual(edit("# h\n\na: 1\n", [], ["x"]), "# h\n\n- x\n");
		assert.strictEqual(edit("# h\n{a: 1}\n", [], ["x"]), "# h\n- x\n");
		assert.strictEqual(edit("# h\n---\na: 1\n", [], ["x"]), "# h\n---\n- x\n");
		assert.strictEqual(edit("---\n# h\na: 1\n", [], ["x"]), "---\n# h\n- x\n");
		// No comment above it: nothing is kept that was inside the brackets.
		assert.strictEqual(edit("{\n  # own\n  a: 1\n}\n", [], ["x"]), "- x\n");
	});

	it("writes the break most lines of a mixed document end with, and LF where there is none", () => {
		assert.strictEqual(edit("a: 1\r\nb: 2\r\nc: 3\n", ["d"], 4), "a: 1\r\nb: 2\r\nc: 3\r\nd: 4\r\n");
		assert.strictEqual(edit("a: 1\r\nb: 2\nc: 3\n", ["d"], 4), "a: 1\nb: 2\nc: 3\nd: 4\n");
		assert.strictEqual(edit("a: 1", ["b"], 2), "a: 1\nb: 2\n");
	});

	it("keeps CRLF beside a byte order mark, a document marker and the writer's options", () => {
		assert.strictEqual(
			edit("\uFEFF# h\r\n---\r\na: 1\r\n...\r\n", ["b"], 2),
			"\uFEFF# h\r\n---\r\na: 1\r\nb: 2\r\n...\r\n",
		);
		assert.strictEqual(
			edit("a: 1\r\nb: 1\r\n", ["b"], [2], Yaml.StringifyOptions.make({ finalNewline: false })),
			"a: 1\r\nb:\r\n- 2",
		);
	});

	it("writes a flow collection after a blank line so that a CRLF document reads back", () => {
		const text = "name: ci\r\n\r\non: { push: 1, pull: 2 }\r\n";
		const written = edit(text, ["jobs"], 1);
		assert.strictEqual(loneBreaks(written), 0);
		assert.deepStrictEqual(read(written), { name: "ci", on: { push: 1, pull: 2 }, jobs: 1 });
		assert.deepStrictEqual(read(edit(written, ["on", "tag"], [3])), {
			name: "ci",
			on: { push: 1, pull: 2, tag: [3] },
			jobs: 1,
		});
	});
});

describe("a blank line inside a flow collection", () => {
	it("is no content under CRLF, as it is none under LF", () => {
		for (const [text, value] of [
			["a: {b: 1,\n\n  c: 2}\n", { a: { b: 1, c: 2 } }],
			["- [1,\n\n  2,\n  \n  3]\n", [[1, 2, 3]]],
			["k:\n  a: [1, {b: 2,\n\n    c: 3}\n\n    ]\n", { k: { a: [1, { b: 2, c: 3 }] } }],
		] as const) {
			assert.deepStrictEqual(read(text), value);
			assert.deepStrictEqual(read(text.replaceAll("\n", "\r\n")), value, text);
		}
	});

	it("still leaves content at the column of the key refused", () => {
		const text = "k:\n  a: {b: 1,\n\n  c: 2}\n";
		for (const source of [text, text.replaceAll("\n", "\r\n")]) {
			const failure = Result.getOrThrow(Result.flip(Yaml.parseResult(source)));
			assert.deepStrictEqual(
				failure.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.line, diagnostic.character]),
				[["InvalidIndentation", 3, 2]],
			);
		}
	});
});

describe("giving a list item another value keeps what is written about its place", () => {
	const cases: ReadonlyArray<readonly [text: string, path: YamlEdit.Path, value: unknown, expected: string]> = [
		// An empty item: the comment behind its indicator, its anchor or its tag.
		["- # fill in\n- b\n", [0], "new", "# fill in\n- new\n- b\n"],
		["- # fill in\n- b\n", [0], { a: 1 }, "# fill in\n- a: 1\n- b\n"],
		["- !t # c\n", [0], "new", "# c\n- new\n"],
		["- b\n- # c\n- d\n", [1], [1], "- b\n# c\n- - 1\n- d\n"],
		["# h\n- # c\n- d\n", [0], "new", "# h\n# c\n- new\n- d\n"],
		["- b\n# x\n- # c\n", [1], 7, "- b\n# x\n# c\n- 7\n"],
		["a:\n  - # c\n  - d\n", ["a", 0], "new", "a:\n# c\n- new\n- d\n"],
		["- b\n- # c\n# e\n", [1], "new", "- b\n# c\n- new\n# e\n"],
		// Any other one: the comment and the blank line above it.
		["- b\n\n# x\n- c # t\n", [1], { z: 1 }, "- b\n\n# x\n- z: 1\n"],
		["[a,\n # x\n b]\n", [1], [1], "[\n  a,\n  # x\n  [1]\n]\n"],
		["[a, # x\n b: 1]\n", [1], 7, "[\n  a,\n  # x\n  7\n]\n"],
		// Inside the brackets, the comment above the first item is no header.
		["[a\n# x\n, b: 1]\n", [1], 7, "[\n  a,\n  # x\n  7\n]\n"],
		["[a\n# x\n,\n# y\n? b : 1]\n", [1], 7, "[\n  a,\n  # x\n  # y\n  7\n]\n"],
		["[ # x\n a]\n", [0], [1], "[\n  # x\n  [1]\n]\n"],
		["# h\n[ # x\n a: 1]\n", [0], 7, "# h\n[\n  # x\n  7\n]\n"],
		// The value of a key: the comment on the line of the key.
		["a: !t # c\nb: 1\n", ["a"], { z: 1 }, "a: # c\n  z: 1\nb: 1\n"],
		["a: # c\nb: 1\n", ["a"], { z: 1 }, "a: # c\n  z: 1\nb: 1\n"],
		// The header above the first key, once.
		["# h\nz: &x # c\n", ["z"], "new", "# h\nz: # c\n  new\n"],
		["# h\n\nz: !t # c\nb: 1\n", ["z"], [1], "# h\n\nz: # c\n- 1\nb: 1\n"],
	];
	for (const [text, path, value, expected] of cases) {
		it(`${JSON.stringify(text)} at ${JSON.stringify(path)}`, () =>
			assert.strictEqual(edit(text, path, value), expected));
	}
});

describe("giving a key another value keeps the comments between the two", () => {
	const CASES: ReadonlyArray<readonly [text: string, value: unknown, written: string]> = [
		["k:\n# c\n- x\n", 7, "k:\n  # c\n  7\n"],
		["k: # t\n  # c\n\n  # d\n  a: 1\n", "new", "k: # t\n  # c\n\n  # d\n  new\n"],
		["k:\n  # c\n  a: 1\n", [1], "k:\n# c\n- 1\n"],
		["k:\n  # c\n  a # d\n", null, "k:\n  # c\n  null\n"],
		["k:\n# c\n  !t\n", { z: 1 }, "k:\n  # c\n  z: 1\n"],
		["k: !t # c\n  a: 1 # d\n  # e\n", 7, "k: # c\n  7\n"],
		["k: # c\n  # d\n  !t # e\n", 7, "k: # c\n  # d\n  # e\n  7\n"],
		["k: # c\n  !t # d\n", "a\nb", "k: # c\n  # d\n  |-\n  a\n  b\n"],
		// Behind an explicit key, the comment is one with that behind the value.
		["? k # c\n: q\n", { z: 1 }, "k: # c\n  z: 1\n"],
		["? k # c\n# e\n: q # d\n", null, "k: # c\n  # e\n  null\n"],
		["? k # c\n: |\n  a\n", 7, "k: # c\n  7\n"],
		["? k # c\n: [\n  1]\n", 7, "k: # c\n  7\n"],
		["{k: # c\n [1], b: 2}\n", 7, "{\n  k: # c\n    7,\n  b: 2\n}\n"],
		["{k # c\n : 1 # d\n}\n", [1], "{\n  k: # c\n    [1]\n}\n"],
	];
	for (const [text, value, written] of CASES) {
		it(`${JSON.stringify(text)} with ${JSON.stringify(value)}`, () => {
			assert.strictEqual(edit(text, ["k"], value), written);
			assert.deepNestedPropertyVal(read(written), "k", value);
		});
	}

	it("behind an anchor and a tag of an empty key", () => {
		const text = "#  c0\nk0: 'it''s'\n? &n !t\n# c3\n: !t v\n'q k':  0x1F\n";
		assert.strictEqual(edit(text, [""], null), "#  c0\nk0: 'it''s'\n&n !t : # c3\n  null\n'q k': 0x1F\n");
	});
});

describe("a segment of a path finds a key by the name Yaml.parse gives it", () => {
	const KEYS: ReadonlyArray<readonly [text: string, segment: string | number]> = [
		["90: 1\n", "90"],
		["90: 1\n", 90],
		['"90": 1\n', 90],
		["0x1F: 1\n", "31"],
		["1.50: 1\n", "1.5"],
		["12345678901234567890: 1\n", "12345678901234567890"],
		["true: 1\n", "true"],
		["~: 1\n", ""],
		[": 1\n", ""],
		["? !t\n: 1\n", ""],
		['"": 1\n', ""],
	];
	for (const [text, segment] of KEYS) {
		it(`${JSON.stringify(text)} by ${JSON.stringify(segment)}`, () => {
			assert.deepStrictEqual(read(text), { [segment]: 1 });
			for (const value of [2, { z: 1 }, null]) {
				assert.deepStrictEqual(read(edit(text, [segment], value)), { [segment]: value });
			}
			assert.strictEqual(edit(text, [segment], undefined), "{}\n");
		});
	}

	it("on the way to a nested value", () => {
		assert.strictEqual(edit("90:\n  80:\n  - a\n", ["90", "80", 0], "b"), "90:\n  80:\n  - b\n");
		assert.strictEqual(edit("90:\n  80: 1\n", ["90", "80"], undefined), "90: {}\n");
	});

	it("of the scalar an alias stands for, the last one with its anchor above", () => {
		const text = "&a x: 1\n&a y: 2\nz: {*a : 3}\n";
		assert.strictEqual(edit(text, ["z", "y"], 4), "&a x: 1\n&a y: 2\nz: {*a : 4}\n");
		assert.deepStrictEqual(read(edit(text, ["z", "x"], 4)), { x: 1, y: 2, z: { x: 4, y: 3 } });
	});

	it("and not by the way it is written", () => {
		assert.deepStrictEqual(read(edit("0x1F: 1\n", ["0x1F"], 2)), { "31": 1, "0x1F": 2 });
		assert.deepStrictEqual(read(edit("null: 1\n", ["null"], 2)), { "": 1, null: 2 });
	});

	it("where two keys have one name: the last one gets the value, and a removal takes both", () => {
		assert.strictEqual(edit('90: a\n"90": b\n', ["90"], "c"), '90: a\n"90": c\n');
		assert.strictEqual(edit('"90": b\n90: a\n', ["90"], [1]), '"90": b\n90:\n- 1\n');
		assert.strictEqual(edit('90: a\nk: 1\n"90": b\n', ["90"], undefined), "k: 1\n");
	});

	it("a list still takes a number or a string of digits as an index", () => {
		assert.strictEqual(edit("0:\n- a\n- b\n", [0, 1], "c"), "0:\n- a\n- c\n");
		assert.strictEqual(edit("- a\n- b\n", ["1"], "c"), "- a\n- c\n");
	});
});

describe("removing what is not there makes no edits", () => {
	const ABSENT: ReadonlyArray<readonly [text: string, path: YamlEdit.Path]> = [
		["a:   1 # c\nb:\n    - x\n", ["zz"]],
		["a:   1\r\nb: 2\n", ["zz"]],
		["a:\n    b:   1\n", ["a", "zz"]],
		["{  a: 1  }", ["zz"]],
		["{  }", ["zz"]],
		["-   a\n-   b\n", [2]],
		["x: [a,  b]\n", ["x", "7"]],
		["k: 1\nk:   2\n", ["K"]],
		["", []],
		["---   \n# c\n", []],
	];
	for (const [text, path] of ABSENT) {
		it(`${JSON.stringify(path)} in ${JSON.stringify(text)}`, () => {
			for (const options of [undefined, Yaml.StringifyOptions.make({ sortKeys: true, finalNewline: false })]) {
				assert.deepStrictEqual(Result.getOrThrow(YamlFormat.modifyResult(text, path, undefined, options)), []);
				assert.strictEqual(edit(text, path, undefined, options), text);
			}
		});
	}

	it("but a path that leads through nothing still fails", () => {
		const codeOf = (text: string, path: YamlEdit.Path) =>
			Result.getOrThrow(Result.flip(YamlFormat.modifyResult(text, path, undefined))).diagnostics[0]?.code;
		assert.strictEqual(codeOf("a:   1\n", ["zz", "b"]), "PathNotFound");
		assert.strictEqual(codeOf("a:   1\n", ["a", "b"]), "NotNavigable");
		assert.strictEqual(codeOf("- a\n", [3, "b"]), "InvalidIndex");
		assert.strictEqual(codeOf("", ["a"]), "EmptyDocument");
	});
});
