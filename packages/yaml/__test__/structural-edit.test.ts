// An edit that writes the document again (adding, appending, removing, writing
// a list) keeps two things of the file whatever it does to the spacing: its line
// ends and the comment at its top.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import type { YamlPath } from "../src/index.js";
import { Yaml, YamlFormat, YamlStringifyOptions } from "../src/index.js";

const edit = (text: string, path: YamlPath, value: unknown, options?: YamlStringifyOptions): string =>
	Result.getOrThrow(YamlFormat.modifyToStringResult(text, path, value, options));
const read = (text: string): unknown => Result.getOrThrow(Yaml.parseResult(text));

/** The line breaks of a text that are not CRLF. */
const loneBreaks = (text: string): number => (text.replaceAll("\r\n", "").match(/[\r\n]/g) ?? []).length;

const SOURCE = "# header\r\nname:   app   # the name\r\nport: 80\r\non:\r\n    - push\r\n    - pull\r\n";

const EDITS: ReadonlyArray<readonly [name: string, path: YamlPath, value: unknown, expected: unknown]> = [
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
			edit("a: 1\r\nb: 1\r\n", ["b"], [2], YamlStringifyOptions.make({ finalNewline: false })),
			"a: 1\r\nb:\r\n- 2",
		);
	});
});
