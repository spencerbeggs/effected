// How much space follows a value indicator never decides the structure, and
// a block mapping never opens on the line of an implicit key.
//
// Provenance (the convention of `oracle-differential.test.ts`):
// - Oracle: `yaml@2.9.1` (`parseDocument`: its errors, and `toJS` where it
//   reports none)
// - Authored: 2026-12-05, offline, in a scratch script outside the test run
// - The oracle is NOT a dependency of this suite: the committed literals are
//   the contract. Never regenerate them with our own parser.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";

const parsed = (text: string): string => {
	const result = Yaml.parseAllResult(text);
	return Result.isSuccess(result) ? JSON.stringify(result.success) : "ERR";
};

describe("space after a value indicator", () => {
	// The second line's inner `:` lands on the column of the first line's `?`
	// with one space and off it with two. It is not the first thing on its
	// line, so it is no explicit entry's value indicator either way.
	it("a mid-line `:` on the column of an earlier `?` does not close that key", () => {
		for (const [one, more] of [
			[": ? :\n: :", ": ? :\n:  :"],
			[": ? :\n: :", ": ? :\n:   :"],
			[": ? a\n: :", ": ? a\n:  :"],
			["- ? :\n  : :", "- ? :\n  :  :"],
			["? ? a\n: :", "? ? a\n:  :"],
			["? ? a\n: b: 1", "? ? a\n:  b: 1"],
			["? ? b: 1\n: :", "? ? b: 1\n:  :"],
		] as const) {
			assert.strictEqual(parsed(more), parsed(one), `${JSON.stringify(one)} vs ${JSON.stringify(more)}`);
		}
	});

	it("an explicit entry's value keeps its reading at any spacing", () => {
		assert.strictEqual(parsed("? a\n: b"), '[{"a":"b"}]');
		assert.strictEqual(parsed("? a\n:   b"), '[{"a":"b"}]');
		assert.strictEqual(parsed("? a\n: b: 1"), '[{"a":{"b":1}}]');
		assert.strictEqual(parsed("? a\n:  b: 1"), '[{"a":{"b":1}}]');
		assert.strictEqual(parsed("? :\n: :"), parsed("? :\n:  :"));
	});
});

describe("a block mapping on the line of an implicit key", () => {
	// YAML 1.2.2 8.2.2: the value of an implicit key that shares its line is a
	// flow node or a scalar. A block mapping opens on its own line, or in the
	// compact form after a `-`, `?` or explicit `:` indicator only.
	it("an explicit key after an implicit key's `:` is rejected", () => {
		for (const text of [
			"a: ? b",
			"a: ? b\n: c",
			"a: ? :",
			": ? :",
			": ? :\n: :",
			": ? :\n:  :",
			":  ? &x? :",
			"- : ? a",
		]) {
			assert.strictEqual(parsed(text), "ERR", JSON.stringify(text));
		}
	});

	it("the compact forms after an explicit indicator still parse", () => {
		// The inner key is the mapping `b: 1`, which only a document can hold.
		assert.isTrue(Result.isSuccess(YamlDocument.parseResult("? a\n: ? b: 1")));
		assert.strictEqual(parsed("? a\n:  ? b\n   : c"), '[{"a":{"b":"c"}}]');
		assert.strictEqual(parsed("? a\n: ? b\n  : c"), '[{"a":{"b":"c"}}]');
		assert.strictEqual(parsed("- ? a\n  : b"), '[[{"a":"b"}]]');
		assert.strictEqual(parsed("a:\n  ? b\n  : c"), '[{"a":{"b":"c"}}]');
		assert.strictEqual(parsed("a: ?b"), '[{"a":"?b"}]');
	});
});
