// A plain JavaScript object has string keys only, so a mapping or a sequence
// used as a key has no place in a plain value: reading one fails typed. The
// document and node layers hold the key as a node and still represent it.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Result, Schema } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlNode from "../src/YamlNode.js";

const found = (text: string): ReadonlyArray<readonly [code: string, source: string, line: number]> => {
	const parsed = Yaml.parseResult(text);
	if (Result.isSuccess(parsed)) return assert.fail(`read as ${JSON.stringify(parsed.success)}`);
	assert.instanceOf(parsed.failure, Yaml.YamlParseError);
	return parsed.failure.diagnostics.map((d) => [d.code, text.slice(d.offset, d.offset + d.length), d.line]);
};

describe("a mapping or a sequence used as a key", () => {
	it("is refused at the key, in every spelling", () => {
		assert.deepStrictEqual(found("{a: 1}: 2\n"), [["CollectionKey", "{a: 1}", 0]]);
		assert.deepStrictEqual(found("[a]: 1\n[b]: 2\n"), [
			["CollectionKey", "[a]", 0],
			["CollectionKey", "[b]", 1],
		]);
		assert.deepStrictEqual(found("? {a: 1}\n: 2\n? {c: 1}\n: 3\n"), [
			["CollectionKey", "{a: 1}", 0],
			["CollectionKey", "{c: 1}", 2],
		]);
		assert.deepStrictEqual(
			found("x:\n  - ? a: 1\n      b: 2\n    : v\n").map(([code, , line]) => [code, line]),
			[["CollectionKey", 1]],
		);
		assert.deepStrictEqual(found("[{[a]: 1}]\n"), [["CollectionKey", "[a]", 0]]);
		assert.deepStrictEqual(found("? []\n"), [["CollectionKey", "[]", 0]]);
		assert.deepStrictEqual(found("{}: 1\n"), [["CollectionKey", "{}", 0]]);
	});

	it("is refused when the key is an alias of one", () => {
		assert.deepStrictEqual(found("a: &m {x: 1}\n*m : 2\n"), [["CollectionKey", "*m", 1]]);
		assert.deepStrictEqual(found("a: &s [1]\nb: {*s : 2}\n"), [["CollectionKey", "*s", 1]]);
	});

	it("is reported once, however often an alias repeats it", () => {
		assert.deepStrictEqual(found("a: &m {[x]: 1}\nb: *m\nc: [*m, *m]\n"), [["CollectionKey", "[x]", 0]]);
	});

	it("is refused by every function that reads a plain value", () => {
		const stream = "a: 1\n---\n[k]: 1\n";
		const all = Yaml.parseAllResult(stream);
		if (Result.isSuccess(all)) return assert.fail("a stream with such a key must fail");
		assert.deepStrictEqual(
			all.failure.diagnostics.map((d) => [d.code, d.line]),
			[["CollectionKey", 2]],
		);
		assert.isFalse(Yaml.equals("{a: 1}: 2\n", "{b: 1}: 2\n"));
		assert.isFalse(Yaml.equalsValue("[a]: 2\n", { "": 2 }));
	});

	it.effect("is refused through the string codec and the domain schema", () =>
		Effect.gen(function* () {
			const target = Schema.Record(Schema.String, Schema.Number);
			for (const codec of [Yaml.FromString, Yaml.schemaFromString(target)]) {
				const error = yield* Effect.flip(Schema.decodeUnknownEffect(codec)("[a]: 1\n"));
				assert.include(error.message, "CollectionKey at 1:1");
			}
		}),
	);

	it("is kept by the document, the nodes and the formatter", () => {
		const text = "? {a: 1}\n: 2\n[b]: 3\n";
		const document = Result.getOrThrow(YamlDocument.parseResult(text));
		assert.lengthOf(document.errors, 0);
		assert.instanceOf(document.contents, YamlNode.YamlMap);
		assert.instanceOf(document.contents.items[0]?.key, YamlNode.YamlMap);
		assert.instanceOf(document.contents.items[1]?.key, YamlNode.YamlSeq);
		const written = Result.getOrThrow(document.stringifyResult());
		assert.lengthOf(Result.getOrThrow(YamlDocument.parseResult(written)).errors, 0);
		assert.include(YamlFormat.formatToString(text), "{a: 1}");
	});
});

describe("a scalar used as a key", () => {
	it("is written as its string, an alias of a scalar included", () => {
		const read = (text: string): unknown => Result.getOrThrow(Yaml.parseResult(text));
		assert.deepStrictEqual(read("1: a\ntrue: b\n? c\n: d\n"), { "1": "a", true: "b", c: "d" });
		assert.deepStrictEqual(read("a: &k name\n*k : 2\n"), { a: "name", name: 2 });
		assert.deepStrictEqual(read(": 1\n"), { "": 1 });
	});
});
