// @module-tag hostile
// How the refusal of a text grows with what the text lists: one pass over the
// keys a plain value cannot hold. `input-sized.test.ts` holds the answers. And
// how reading grows with the entries one line or one collection holds.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";

/** What a test repeats, and the text around it. */
const linear = (label: string, head: string, unit: string, tail = "", from = 5000): void => {
	Growth.assertOrder(
		(units) => {
			const text = `${head}${unit.repeat(units)}${tail}`;
			return () => Yaml.parseResult(text, OPTIONS);
		},
		{ from, order: 1, label },
	);
};

const OPTIONS = Yaml.ParseOptions.make({ uniqueKeys: false });

describe("collection keys", () => {
	it("are collected in linear time", () => {
		const count = (text: string): number =>
			Result.getOrThrow(Result.flip(Yaml.parseAllResult(text, OPTIONS))).diagnostics.length;
		assert.strictEqual(count("? [0]\n".repeat(200_000)), 200_000);
		Growth.assertOrder(
			(keys) => {
				const text = "? [0]\n".repeat(keys);
				return () => count(text);
			},
			{ from: 5000, order: 1 },
		);
	});
});

describe("explicit keys", () => {
	it("are read in linear time, one to a line", () => {
		linear("no values", "", "? k\n");
		linear("under a key", "a:\n", "  ? k\n");
		linear("in a flow mapping", "{", "? k\n", "}");
	});

	it("are refused in linear time where a line holds stray text", () => {
		linear("after an entry", "a: 1\n", "b\n", "", 20_000);
	});
});

describe("a flow collection on one line", () => {
	// The cost is looking for the start of the line, which small texts hide.
	const line = (label: string, head: string, unit: string, tail: string): void =>
		linear(label, head, unit, tail, 40_000);

	it("is read in linear time", () => {
		line("scalars", "a: [", "1, ", "]\n");
		line("quoted scalars", "[", "'a', ", "]\n");
		line("pairs", "{", "a: 1, ", "}\n");
		line("lists", "[", "[1], ", "]\n");
		line("mappings", "[", "{a: 1}, ", "]\n");
		line("single pairs", "[", "a: 1, ", "]\n");
	});

	it("is read in linear time under a long blank line", () => {
		Growth.assertOrder(
			(units) => {
				const text = `a:\n${" ".repeat(units)}\n  [${"1, ".repeat(units)}]\n`;
				return () => Yaml.parseResult(text);
			},
			{ from: 5000, order: 1 },
		);
	});
});

describe("a scalar of many lines", () => {
	// The cost is copying the value read so far, which small texts hide.
	const long = (label: string, head: string, unit: string, tail = ""): void => linear(label, head, unit, tail, 40_000);

	it("is folded in linear time", () => {
		long("plain", "a: x\n", "  x\n");
		long("plain at the root", "", "x\n");
		long("plain in a list", "[", "x\n", "]");
		long("a key", "? x\n", "  x\n", ": 1\n");
		// Below this size the garbage collector makes up most of the ratio.
		linear("single-quoted", "a: '", "x\n  ", "'\n", 160_000);
		long("block", "a: >\n", "  x\n");
		long("block with blank lines", "a: >\n", "  x\n\n");
		long("block with deeper lines", "a: >\n", "  x\n   y\n");
	});

	// A guard: the folding of this style never grew faster than its text.
	it("stays linear in double quotes", () => {
		long("double-quoted", 'a: "', "x\n  ", '"\n');
	});
});

describe("a stream of many documents", () => {
	it("is read in linear time, whatever the line breaks", () => {
		for (const lineBreak of ["\n", "\r\n"]) {
			for (const document of ["---", "--- a", "a: 1<>---"]) {
				Growth.assertOrder(
					(documents) => {
						const text = `${document}<>`.repeat(documents).replaceAll("<>", lineBreak);
						return () => Yaml.parseAllResult(text);
					},
					{ from: 5000, order: 1, label: JSON.stringify(document + lineBreak) },
				);
			}
		}
	});
});

describe("one line with many value indicators outside a flow collection", () => {
	// A test for each text: together they come near the time one test has.
	for (const [label, head, unit] of [
		["keys", "", "a: "],
		["pairs", "", "a: 1, "],
		["quoted keys", "- ", "'a': "],
	] as const) {
		it(`is refused in linear time: ${label}`, () => linear(label, head, unit, "", 40_000));
	}

	it("is refused in linear time behind as much indentation", () => {
		Growth.assertOrder(
			(units) => {
				const text = `k:\n${" ".repeat(units)}${"a: ".repeat(units)}`;
				return () => Yaml.parseResult(text, OPTIONS);
			},
			{ from: 20_000, order: 1, label: "behind an indentation" },
		);
	});
});
