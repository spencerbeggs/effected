// A block scalar ends at the first line that is no deeper than the collection it
// stands in (YAML 1.2.2 §8.1.1.1), also when nothing but blank lines came
// before that line. The values are what `yaml@2.9.1` reads.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";

/** What the kit writes for a text after a format and after an edit, and what `yaml@2.9.1` reads from all three. */
const WRITTEN: ReadonlyArray<{
	readonly text: string;
	readonly formatted: string;
	readonly edited: string;
	readonly reads: readonly [{ readonly a: string; readonly b: number }];
}> = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/oracle-readings/block-scalar-end.json"), "utf8"));

const read = (text: string): unknown => Result.getOrThrow(Yaml.parseResult(text));

/** The header indicators, and what `count` blank lines under them are worth. */
const HEADERS: ReadonlyArray<readonly [header: string, kept: (count: number) => string]> = [
	["|", () => ""],
	["|-", () => ""],
	["|+", (count) => "\n".repeat(count)],
	[">", () => ""],
	[">-", () => ""],
	[">+", (count) => "\n".repeat(count)],
];

/** Text around a scalar with no body, and the value of the document for the scalar's own. */
const CONTEXTS: ReadonlyArray<readonly [before: string, after: string, value: (scalar: string) => unknown]> = [
	["- a: ", "  b: 1\n", (a) => [{ a, b: 1 }]],
	["- ", "- 1\n", (a) => [a, 1]],
	["- - ", "  - 1\n", (a) => [[a, 1]]],
	["- a:\n  - ", "  b: 1\n", (a) => [{ a: [a], b: 1 }]],
	["- - a: ", "    b: 1\n  - 2\n", (a) => [[{ a, b: 1 }, 2]]],
	["k:\n  a: ", "  b: 1\n", (a) => ({ k: { a, b: 1 } })],
	["k:\n  a: ", "z: 1\n", (a) => ({ k: { a }, z: 1 })],
	["k:\n    l:\n      a: ", "    b: 1\n", (a) => ({ k: { l: { a }, b: 1 } })],
	["a: ", "b: 1\n", (a) => ({ a, b: 1 })],
	["- a: !!str ", "  b: 1\n", (a) => [{ a, b: 1 }]],
	["- a: &x\n    ", "  b: 1\n", (a) => [{ a, b: 1 }]],
	["- ? ", "  : 1\n", (a) => [{ [a]: 1 }]],
	["- a: ", "  # note\n  b: 1\n", (a) => [{ a, b: 1 }]],
	["- a: ", "", (a) => [{ a }]],
];

describe("the end of a block scalar with no body", () => {
	it("is the next line of the collection it stands in", () => {
		for (const [header, kept] of HEADERS) {
			for (const [before, after, value] of CONTEXTS) {
				for (let count = 0; count <= 3; count++) {
					for (const blank of ["\n", "  \n", "\r\n"]) {
						const text = `${before}${header}\n${blank.repeat(count)}${after}`;
						assert.deepStrictEqual(read(text), value(kept(count)), JSON.stringify(text));
					}
				}
			}
		}
	});

	it("survives a format and an edit of the entry after it, as the oracle reads the results", () => {
		assert.strictEqual(WRITTEN.length, HEADERS.length * 4);
		for (const { text, formatted, edited, reads } of WRITTEN) {
			const label = JSON.stringify(text);
			assert.deepStrictEqual(read(text), reads, label);
			assert.strictEqual(YamlFormat.formatToString(text), formatted, label);
			assert.strictEqual(YamlFormat.formatToString(formatted), formatted, label);
			assert.deepStrictEqual(read(formatted), reads, label);
			assert.strictEqual(Result.getOrThrow(YamlFormat.modifyToStringResult(text, [0, "b"], 2)), edited, label);
			assert.deepStrictEqual(read(edited), [{ ...reads[0], b: 2 }], label);
		}
	});

	// `yaml@2.9.1` refuses each of these too.
	it("refuses text no deeper than its key or dash, at the first line of the text", () => {
		for (const [text, line, character] of [
			["steps:\n  - run: |\n    echo hi\n    npm ci\n  - run: x\n", 2, 4],
			["k:\n  a: |\n  foo\n", 2, 2],
			["- a: |\n foo\n", 1, 1],
			["k:\n  - |\n  foo\n", 2, 2],
			["a: |\nfoo\n", 1, 0],
		] as const) {
			const error = Result.getOrThrow(Result.flip(Yaml.parseResult(text)));
			assert.instanceOf(error, Yaml.YamlParseError);
			const [first] = error.diagnostics;
			assert.deepStrictEqual([first?.code, first?.line, first?.character], ["UnexpectedToken", line, character], text);
		}
		// Text that is an entry is one.
		assert.deepStrictEqual(read("k:\n  a: |\n  foo: 1\n"), { k: { a: "", foo: 1 } });
	});

	it("puts the next key at its own offset", () => {
		const text = "- a: |+\n\n\n  b: 1\n";
		const document = Result.getOrThrow(YamlDocument.parseResult(text));
		const next = document.contents?.find([0, "b"]);
		assert.strictEqual(next?._tag === "Some" ? next.value.offset : -1, text.indexOf("1"));
	});

	it("refuses a line of tabs in place of a body, under every indicator", () => {
		for (const [header] of HEADERS) {
			assert.isTrue(Result.isFailure(Yaml.parseResult(`a: ${header}\n\t\nb: 1\n`)), header);
		}
	});

	it("counts an indicator from the key past an anchor, a tag and a comment, whatever they hold", () => {
		for (const between of [
			"&a- ",
			"&a: ",
			"!x:y- ",
			"# - y\n      ",
			"# u: v\n      ",
			"!!str\n      # - u: v\n      ",
		]) {
			const text = `k:\n  - a: ${between}|2\n         p\n        q\n    b: 1\n`;
			assert.deepStrictEqual(read(text), { k: [{ a: "   p\n  q\n", b: 1 }] }, JSON.stringify(text));
		}
	});

	it("does not end a body that is deeper than the collection", () => {
		assert.deepStrictEqual(read("- a: |+\n\n   p\n\n  b: 1\n"), [{ a: "\np\n\n", b: 1 }]);
		assert.deepStrictEqual(read("- |\n b: 1\n"), ["b: 1\n"]);
		assert.deepStrictEqual(read("- a: !!str |2\n     p\n    q\n  b: 1\n"), [{ a: " p\nq\n", b: 1 }]);
		assert.strictEqual(read("|\np\nq\n"), "p\nq\n");
		assert.strictEqual(read("--- |\np\n"), "p\n");
	});

	// The bodies are those `yaml@2.9.1` reads. It puts the entry after such a body in the
	// collection outside, though, where these rows keep it in the collection of its column.
	it("reads a line of tabs at the column of a nested key or dash as the body", () => {
		for (const [text, value] of [
			["k:\n  a: |\n  \t\n", { k: { a: "\t\n" } }],
			["k:\n  a: |\n\n  \t\n", { k: { a: "\n\t\n" } }],
			["k:\n  a: |\n  \t\n  b: 1\n", { k: { a: "\t\n", b: 1 } }],
			["k:\n  a: |\n  \t \n  \t\n  b: 1\n", { k: { a: "\t \n\t\n", b: 1 } }],
			["k:\n  a: |-\n  \t\n\n  b: 1\n", { k: { a: "\t", b: 1 } }],
			["k:\n  a: |+\n  \t\n\n  b: 1\n", { k: { a: "\t\n\n", b: 1 } }],
			["k:\n  a: >\n  \t\n  b: 1\n", { k: { a: "\t\n", b: 1 } }],
			["- - |\n  \t\n  - z\n", [["\t\n", "z"]]],
		] as const) {
			assert.deepStrictEqual(read(text), value, JSON.stringify(text));
			assert.deepStrictEqual(read(text.replaceAll("\n", "\r\n")), value, JSON.stringify(text));
		}
	});

	// `yaml@2.9.1` refuses each of these too.
	it("refuses a line of tabs that is no body: short of that column, or with deeper text under it", () => {
		for (const text of [
			"k:\n  a: |\n \t\n",
			"k:\n  a: |\n \t\n  b: 1\n",
			"k:\n  - |\n \t\n  - z\n",
			"k:\n  a: |\n  \t\n    x\n",
			"k:\n  - |\n  \t\n    x\n",
		]) {
			const error = Result.getOrThrow(Result.flip(Yaml.parseResult(text)));
			assert.include(
				error.diagnostics.map((diagnostic) => diagnostic.code),
				"UnexpectedToken",
				JSON.stringify(text),
			);
		}
	});
});
