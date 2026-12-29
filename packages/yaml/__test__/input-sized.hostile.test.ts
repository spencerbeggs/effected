// @module-tag hostile
// How the refusal of a text grows with what the text lists: one pass over the
// keys a plain value cannot hold. `input-sized.test.ts` holds the answers. And
// how reading grows with the entries one line or one collection holds.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";

/** What a test repeats, and the text around it. */
const linear = (label: string, head: string, unit: string, tail = ""): void => {
	Growth.assertOrder(
		(units) => {
			const text = `${head}${unit.repeat(units)}${tail}`;
			return () => Yaml.parseResult(text, OPTIONS);
		},
		{ from: 5000, order: 1, label },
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
		linear("after an entry", "a: 1\n", "b\n");
	});
});

describe("a flow collection on one line", () => {
	it("is read in linear time", () => {
		linear("scalars", "a: [", "1, ", "]\n");
		linear("quoted scalars", "[", "'a', ", "]\n");
		linear("pairs", "{", "a: 1, ", "}\n");
		linear("lists", "[", "[1], ", "]\n");
		linear("mappings", "[", "{a: 1}, ", "]\n");
		linear("single pairs", "[", "a: 1, ", "]\n");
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
