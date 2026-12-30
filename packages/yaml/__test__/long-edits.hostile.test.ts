// @module-tag hostile
// How writing a long run of changed lines grows with the run. Formatting and a lint fix make one edit per line, and
// applying an edit must not cost the length of the text.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import * as YamlEdit from "../src/YamlEdit.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlLint from "../src/YamlLint.js";

describe("a long run of changed lines", () => {
	const linear = (run: (text: string) => unknown, build: (lines: number) => string): void => {
		Growth.assertOrder(
			(lines) => {
				const text = build(lines);
				return () => run(text);
			},
			{ from: 16_000, order: 1 },
		);
	};

	it("is formatted in linear time where it is above an entry", () => {
		linear(YamlFormat.formatToString, (lines) => `a:\n${"    # c\n".repeat(lines)}  b: 1\n`);
	});

	it("is formatted in linear time where it is below a list that is indented deeper", () => {
		linear(YamlFormat.formatToString, (lines) => `a:\n    - b\n${"  # c\n".repeat(lines)}c: 1\n`);
	});

	it("is formatted in linear time where it is behind a key of as many entries", () => {
		const build = (lines: number) => `? [1, # a\n${" 1,\n".repeat(lines)} 2]\n${"# c\n".repeat(lines)}: v\n`;
		linear(YamlFormat.formatToString, build);
	});

	it("is fixed by the linter in linear time", () => {
		linear(
			(text) => YamlLint.fixResult(text, YamlLint.builtins, YamlLint.defaultConfig),
			(lines) => `a: 1\n${"   \n".repeat(lines)}b: 1\n`,
		);
	});

	// Each edit the range has to leave out costs a format of the text when they are tried one by one, and at most 128 are
	// tried. So these grow by the number of entries below that, and the entries are long.
	const ENTRY = `[${"b, ".repeat(400)}b]`;
	const linearInEntries = (below: string, build: (entries: number) => string): void => {
		Growth.assertOrder(
			(entries) => {
				const text = `k:\n${build(entries)}${below}`;
				const range = { offset: 0, length: text.length - below.length };
				assert.notStrictEqual(YamlFormat.formatToString(text, range), text);
				return () => YamlFormat.formatToString(text, range);
			},
			{ from: 12, order: 1 },
		);
	};

	it("is formatted in linear time where a range cuts a list of long items", () => {
		linearInEntries("    -   z\n", (entries) => `    -   ${ENTRY}\n`.repeat(entries));
	});

	it("is formatted in linear time where long entries of the range have to keep their column", () => {
		linearInEntries("  # c\n", (entries) =>
			Array.from({ length: entries }, (_, i) => `   a${i}:  ${ENTRY}\n`).join(""),
		);
	});

	it("is formatted in linear time where an entry of the range has to keep its column", () => {
		const below = "  # c\n";
		linear(
			(text) => YamlFormat.formatToString(text, { offset: 0, length: text.length - below.length }),
			(lines) => `k:\n${Array.from({ length: lines }, (_, i) => `   a${i}:  1\n`).join("")}${below}`,
		);
	});

	it("is applied in linear time", () => {
		Growth.assertOrder(
			(count) => {
				const text = "ab".repeat(count);
				const edits = Array.from({ length: count }, (_, i) =>
					YamlEdit.YamlEdit.make({ offset: i * 2, length: 1, content: "xyz" }),
				);
				assert.strictEqual(YamlEdit.applyAll(text, edits), "xyzb".repeat(count));
				return () => YamlEdit.applyAll(text, edits);
			},
			{ from: 16_000, order: 1 },
		);
	});
});
