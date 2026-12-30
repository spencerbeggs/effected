// What a text can make as large as itself fails through the typed error, never
// as a `RangeError`: the list of keys a plain value cannot hold, and the depth
// aliases reach. `input-sized.hostile.test.ts` holds how the work grows.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";

/** The codes and the count of the diagnostics of a refused text. */
const refusal = (read: Result.Result<unknown, Yaml.YamlParseError>): readonly [ReadonlyArray<string>, number] => {
	const { diagnostics } = Result.getOrThrow(Result.flip(read));
	return [[...new Set(diagnostics.map(({ code }) => code))], diagnostics.length];
};

/** `count` aliases, each the innermost item of `depth` lists that the next one names. */
const chain = (count: number, depth: number): string => {
	const lines = ["- &a0 x"];
	for (let i = 1; i <= count; i++) lines.push(`- &a${i} ${"[".repeat(depth)}*a${i - 1} ${"]".repeat(depth)}`);
	return `${lines.join("\n")}\n`;
};

describe("collection keys", () => {
	it("are all reported, however many a stream holds", { timeout: 30_000 }, () => {
		const keys = 200_000;
		const text = "? [0]\n".repeat(keys);
		const options = Yaml.ParseOptions.make({ uniqueKeys: false });
		assert.deepStrictEqual(refusal(Yaml.parseAllResult(text, options)), [["CollectionKey"], keys]);
		assert.deepStrictEqual(refusal(Yaml.parseResult(text, options)), [["CollectionKey"], keys]);
	});
});

describe("aliases", () => {
	it("of a collection that holds the alias are refused", () => {
		for (const text of [
			"x: &a 1\ny: &a [*a]\n",
			"x: &a 1\ny: &a {k: *a}\n",
			"x: &a 1\ny: &a\n  - z: *a\n",
			"- &a 1\n- &b 2\n- &a [&b [*a , *b ]]\n",
		]) {
			assert.deepStrictEqual(refusal(Yaml.parseResult(text)), [["AliasCountExceeded"], 1], text);
			assert.deepStrictEqual(refusal(Yaml.parseAllResult(text)), [["AliasCountExceeded"], 1], text);
			assert.isFalse(Yaml.equals(text, text), text);
		}
	});

	it("that nest a value past the depth it can be read to are refused", () => {
		assert.deepStrictEqual(refusal(Yaml.parseResult(chain(90, 250))), [["AliasCountExceeded"], 1]);
	});

	it("are read below that depth", () => {
		let value = (Result.getOrThrow(Yaml.parseResult(chain(20, 50))) as ReadonlyArray<unknown>)[20];
		let depth = 0;
		for (; Array.isArray(value); value = value[0]) depth++;
		assert.deepStrictEqual([value, depth], ["x", 1000]);
	});

	it("leave the document readable", () => {
		const document = Result.getOrThrow(YamlDocument.parseResult("x: &a 1\ny: &a [*a]\n"));
		assert.strictEqual(document.contents?._tag, "YamlMap");
	});
});
