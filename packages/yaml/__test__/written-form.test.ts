// What the writer and the formatter hand back reads as what went in, holds every comment once, and does not change
// again. One group for each defect that broke this.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Result, Stream } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlNode from "../src/YamlNode.js";
import * as YamlVisitor from "../src/YamlVisitor.js";
import { assertFormats } from "./support/faithful.js";

const stringify = (value: unknown, options?: Partial<Yaml.StringifyOptions>): string => {
	const text = Result.getOrThrow(Yaml.stringifyResult(value, Yaml.StringifyOptions.make({ ...options })));
	assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(text)), value, text);
	return text;
};

describe("a block scalar in a nested collection", () => {
	it("is written with empty lines that hold no spaces", () => {
		assert.strictEqual(stringify({ k: { a: "p\n\nq" } }), "k:\n  a: |-\n    p\n\n    q\n");
		assert.strictEqual(stringify([["p\n\nq"]]), "- - |-\n    p\n\n    q\n");
		assert.strictEqual(stringify([{ a: "p\n\nq" }]), "- a: |-\n    p\n\n    q\n");
		assert.strictEqual(stringify({ k: { l: ["p\n\nq\n"] } }), "k:\n  l:\n  - |\n    p\n\n    q\n");
	});
});

describe("a key that ends in a name, in a flow mapping", () => {
	it("stands off its colon, which would be a part of the name", () => {
		assertFormats("[&a 1, {*a : 2}]", "[&a 1, {*a : 2}]\n");
		assertFormats("[{!!str : 1}]", "[{!!str : 1}]\n");
		assertFormats("[{!!null : 1, b: 2}]\n", "[{!!null : 1, b: 2}]\n");
		assertFormats("{&x : a}", "{&x : a}\n");
		assertFormats("[&x : 1]", "[{&x : 1}]\n");
		assertFormats("[? &x : 1]", "[{&x : 1}]\n");
		assertFormats("[{&x : {a}}]", "[{&x : {a: null}}]\n");
	});

	it("does so with no value", () => {
		assertFormats("{!}", "{! : null}\n");
		assertFormats("{&x }", "{&x : null}\n");
		assertFormats("{&x, *x}", "{&x : null, *x : null}\n");
	});

	it("leaves the colon right behind a key that ends in text or a bracket", () => {
		assertFormats("{&x a: 1, ! b: 2, &y [c]: 3}", "{&x a: 1, ! b: 2, &y [c]: 3}\n");
	});
});

describe("a document that holds nothing but an anchor or a tag", () => {
	it("ends its line, so the marker behind it stays a marker", () => {
		assertFormats("--- &x\n--- d", "--- &x\n--- d\n");
		assertFormats("--- !\n--- a", "--- !\n--- a\n");
		assertFormats("--- !!str\n...\n", "--- !!str\n...\n");
		assertFormats("--- &x\n\n--- |\n a\n", "--- &x\n--- |\n  a\n");
		assertFormats("--- &x", "--- &x\n");
	});

	it("is written with both, the anchor first", () => {
		assertFormats("--- ! &x", "--- &x !\n");
		assertFormats("! &x", "&x !\n");
		assertFormats("- !!str &x\n- *x\n", "- &x !!str\n- *x\n");
		assertFormats("k: ! &x\n", "k: &x !\n");
	});

	it("keeps a comment behind or below it", () => {
		assertFormats("--- &x # c\n--- d", "--- &x\n# c\n--- d\n");
		assertFormats("--- ! &x\n# c\nd", "--- &x !\n# c\nd\n");
	});
});

describe("the comment below the last entry of a nested collection", () => {
	it("is written there alone", () => {
		assertFormats("- - a # m\n  - b\n  # tail\n- c\n", "- - a # m\n  - b\n  # tail\n- c\n");
		assertFormats("- a: 1 # m\n  # tail\n- c\n", "- a: 1 # m\n  # tail\n- c\n");
		assertFormats("- &x\n  - a\n  # tail\n- c\n", "- &x\n  - a\n  # tail\n- c\n");
		assertFormats("- - - a\n    # t\n  # u\n- b\n", "- - - a\n    # t\n  # u\n- b\n");
	});

	it("is written there alone behind a question mark", () => {
		assertFormats("? - 1\n  # c\n", "? - 1\n  # c\n:\n");
		assertFormats("? - 1\n: # c\n", "? - 1\n: # c\n");
		assertFormats("? a: 1\n  # c\n: v\n", "? a: 1\n  # c\n: v\n");
	});
});

describe("two comments for one line", () => {
	it("are written one below the other", () => {
		assertFormats("? a # b\n# c\n: v # d\n", "a: v # b\n# c\n# d\n");
		assertFormats("- ? a # b\n  # c\n- d\n", "- a: # b\n  # c\n- d\n");
	});
});

describe("an entry with a collection as its key and no value", () => {
	it("ends in a colon with no space behind it", () => {
		assertFormats("? [a]\n:\n? b\n", "? [a]\n:\nb:\n");
		assertFormats("? - 1\n:\n? b\n", "? - 1\n:\nb:\n");
		assertFormats("? - 1\n? b\n", "? - 1\n:\nb:\n");
	});
});

describe("the comment behind the closing bracket of a flow collection of several lines", () => {
	it("stays behind the bracket", () => {
		assertFormats("- [1,\n  2] # c\n", "- [1, 2] # c\n");
		assertFormats("- [1, # a\n  2] # c\n- b\n", "- [\n    1, # a\n    2\n  ] # c\n- b\n");
		assertFormats("x: {a: 1,\n b: 2} # t\n", "x: {a: 1, b: 2} # t\n");
		assertFormats("x: [1, # a\n  2] # c\n", "x:\n  [\n    1, # a\n    2\n  ] # c\n");
		assertFormats("? [1, # a\n  2] # c\n: v\n", "? [\n    1, # a\n    2\n  ] # c\n: v\n");
	});

	it("stays there in another flow collection", () => {
		assertFormats(
			"x: [[1, # a\n  2] # c\n , 3]\n",
			"x:\n  [\n    [\n        1, # a\n        2\n      ], # c\n    3\n  ]\n",
		);
		assertFormats(
			"x: {a: [1, # a\n  2] # c\n }\n",
			"x:\n  {\n    a:\n      [\n        1, # a\n        2\n      ] # c\n  }\n",
		);
	});

	it("is another one than the comment above the bracket", () => {
		assertFormats("x: [\n  1\n  # own\n] # c\n", "x:\n  [\n    1\n    # own\n  ] # c\n");
		const document = Result.getOrThrow(YamlDocument.parseResult("x: [\n  1\n  # own\n] # c\n"));
		const list = Option.getOrThrow(Option.fromNullOr(document.contents)).find(["x"]);
		assert.deepInclude(Option.getOrThrow(list), { commentInside: " own", comment: " c" });
	});

	it.effect("is a comment event of its own", () =>
		Effect.gen(function* () {
			const events = yield* Stream.runCollect(YamlVisitor.visit("x: [\n  1\n  # own\n] # c\n"));
			const texts = events.flatMap((event) => (event._tag === "Comment" ? [event.text] : []));
			assert.deepStrictEqual(texts, [" c", " own"]);
		}),
	);
});

describe("the header of a document", () => {
	it("stays at the top when the keys are sorted", () => {
		const options = YamlFormat.FormatOptions.make({ sortKeys: true });
		for (const [text, expected] of [
			["# h\n\nb: 1\n\n# c\na: 2\n", "# h\n\n# c\na: 2\nb: 1\n"],
			["# h\n\n# the b\nb: 1\n# the a\na: 2\n", "# h\n\n# the a\na: 2\n# the b\nb: 1\n"],
			["# h\n#\n# h2\n\nb: 1\na: 2\n", "# h\n#\n# h2\n\na: 2\nb: 1\n"],
			// The first block alone.
			["# h\n\n# x\n\n# y\nb: 1\na: 2\n", "# h\n\na: 2\n# x\n\n# y\nb: 1\n"],
			["---\n# h\n\n# the b\nb: 1\na: 2\n", "---\n# h\n\na: 2\n# the b\nb: 1\n"],
			// A marker divides it from the first entry too.
			["# h\n---\n# the b\nb: 1\na: 2\n", "# h\n---\na: 2\n# the b\nb: 1\n"],
		] as const) {
			assert.strictEqual(YamlFormat.formatToString(text, undefined, options), expected);
			assert.strictEqual(YamlFormat.formatToString(expected, undefined, options), expected);
		}
	});

	it("is no comment directly above the first key, which moves with the key", () => {
		const options = YamlFormat.FormatOptions.make({ sortKeys: true });
		for (const [text, expected] of [
			["# the b\nb: 1\na: 2\n", "a: 2\n# the b\nb: 1\n"],
			["# the b\nb: 1\n\na: 2\n", "a: 2\n# the b\nb: 1\n"],
			["---\n# the b\nb: 1\n# c\na: 2\n", "---\n# c\na: 2\n# the b\nb: 1\n"],
			["b: 1\n# c\na: 2\n", "# c\na: 2\nb: 1\n"],
			["x:\n  # the b\n  b: 1\n  a: 2\n", "x:\n  a: 2\n  # the b\n  b: 1\n"],
			["x:\n  # h\n\n  # the b\n  b: 1\n  a: 2\n", "x:\n  # h\n\n  a: 2\n  # the b\n  b: 1\n"],
			// The comment is about the list item, and the one above the bracket about the collection.
			["# i\n- b: 1\n  a: 2\n", "# i\n- a: 2\n  b: 1\n"],
			["x:\n  # c\n  {b: 1, a: 2}\n", "x:\n  # c\n  {a: 2, b: 1}\n"],
		] as const) {
			assert.strictEqual(YamlFormat.formatToString(text, undefined, options), expected);
			assert.strictEqual(YamlFormat.formatToString(expected, undefined, options), expected);
		}
	});

	it("stays above the entries of a sorted flow mapping", () => {
		const options = YamlFormat.FormatOptions.make({ sortKeys: true });
		for (const [text, expected] of [
			["# h\n{b: 1, a: 2}\n", "{\n  # h\n  a: 2,\n  b: 1\n}\n"],
			["# h\n\n{b: 1, a: 2}\n", "{\n  # h\n\n  a: 2,\n  b: 1\n}\n"],
			["# h\n{\n  # the b\n  b: 1, a: 2}\n", "{\n  # h\n  a: 2,\n  # the b\n  b: 1\n}\n"],
			["# h\n---\n{b: 1, a: 2}\n", "# h\n---\n{a: 2, b: 1}\n"],
			["---\n# h\n{b: 1, a: 2}\n", "---\n# h\n{a: 2, b: 1}\n"],
			["{\n  # the b\n  b: 1, a: 2}\n", "{\n  a: 2,\n  # the b\n  b: 1\n}\n"],
		] as const) {
			assert.strictEqual(YamlFormat.formatToString(text, undefined, options), expected);
			assert.strictEqual(YamlFormat.formatToString(expected, undefined, options), expected);
			const document = Result.getOrThrow(YamlDocument.parseResult(text));
			const sortKeys = Yaml.StringifyOptions.make({ sortKeys: true });
			// The nodes alone do not say on which side of the bracket a comment stands.
			if (!text.startsWith("# h\n{\n  # the b"))
				assert.strictEqual(Result.getOrThrow(document.stringifyResult(sortKeys)), expected);
		}
	});

	it("stays above the comment of the first entry of a flow collection", () => {
		const text = "# h\n[\n # own\n a, b]";
		assertFormats(text, "[\n  # h\n  # own\n  a,\n  b\n]\n");
		assert.strictEqual(Result.getOrThrow(YamlFormat.modifyToStringResult(text, [0], undefined)), "# h\n# own\n[b]\n");
	});
});

describe("a blank line above the line of a flow mapping", () => {
	it("is none between the entries of the mapping", () => {
		assertFormats("a: 1\n\nx: {k0: 1, k1: 2}\n", "a: 1\n\nx: {k0: 1, k1: 2}\n");
		assertFormats("a: 1\n\nx: [{k0: 1, k1: 2}]\n", "a: 1\n\nx: [{k0: 1, k1: 2}]\n");
	});

	it("is one between them where it stands there", () => {
		assertFormats("x: {k0: 1,\n\n  k1: 2}\n", "x:\n  {\n    k0: 1,\n\n    k1: 2\n  }\n");
		assertFormats("x: {k0: 1,\n\n  &a k1: 2}\n", "x:\n  {\n    k0: 1,\n\n    &a k1: 2\n  }\n");
	});

	it("does not spread a collection inside another one", () => {
		assertFormats("x: [{k0: 1,\n\n  k1: 2}]\n", "x: [{k0: 1, k1: 2}]\n");
	});
});

describe("a comment between a key and its value", () => {
	it("is kept in a flow mapping", () => {
		assertFormats("x: {a: # c\n   1}\n", "x:\n  {\n    a: # c\n      1\n  }\n");
		assertFormats(
			"x: {a: # kc\n    [1, # c\n    2]}\n",
			"x:\n  {\n    a: # kc\n      [\n        1, # c\n        2\n      ]\n  }\n",
		);
		assertFormats("x: {a:\n  # c\n  1, b: 2}\n", "x:\n  {\n    a:\n      # c\n      1,\n    b: 2\n  }\n");
		assertFormats("x: {? # c\n a : 1}\n", "x:\n  {\n    # c\n    a: 1\n  }\n");
	});

	it("is kept behind the colon of an empty key", () => {
		assertFormats(": # c\n", ": # c\n");
		assertFormats(": # c\n  a\n", ": # c\n  a\n");
		assertFormats(":\n  # c\n  a: 1\n", ":\n  # c\n  a: 1\n");
	});
});

describe("a comment behind a second end marker", () => {
	it("is kept behind the document", () => {
		assertFormats("a\n...\n...\n# d", "a\n...\n# d\n");
		assertFormats("a\n...\n# c\n...\n# d\n", "a\n...\n# c\n# d\n");
		assertFormats("a: 1\n...\n\n# c\n\n...\n\n# d\n", "a: 1\n...\n# c\n\n# d\n");
	});
});

describe("a block scalar that keeps its line breaks", () => {
	it("gains none from a blank line below it", () => {
		assertFormats("- |+\n  a\n\n-\n\n  b\n", "- |+\n  a\n\n- b\n");
		assertFormats("- >+\n  a\n\n-\n\n  b\n", "- >+\n  a\n\n- b\n");
		assertFormats("x: |+\n  a\n\n?\n\n  b\n: 1\n", "x: |+\n  a\n\nb: 1\n");
		assertFormats("x:\n  - |+\n    a\n\n?\n\n  b\n: 1\n", "x:\n- |+\n  a\n\nb: 1\n");
	});

	it("keeps those it has, with a comment below them", () => {
		assertFormats("- |+\n  a\n\n# c\n- b\n", "- |+\n  a\n\n# c\n- b\n");
		assertFormats("- |+\n  a\n\n# c\n\n# d\n", "- |+\n  a\n\n# c\n\n# d\n");
		assertFormats("a: |+\n  x\n\nb: 1\n", "a: |+\n  x\n\nb: 1\n");
	});
});

describe("a comment below a root collection that is indented deeper", () => {
	it("is kept at the end of the document", () => {
		assertFormats("  a: 1\n# c", "a: 1\n# c\n");
		assertFormats("  - 1\n # c\n# d\n", "- 1\n# c\n# d\n");
		assertFormats("  a: 1\n\n# c\n\n# d\n", "a: 1\n\n# c\n\n# d\n");
		assertFormats("  - |+\n    a\n\n# c\n", "- |+\n  a\n\n# c\n");
	});

	it("is kept in front of an end marker and of the next document", () => {
		assertFormats("  - 1\n# c\n...\n# d\n", "- 1\n# c\n...\n# d\n");
		assert.strictEqual(YamlFormat.formatToString("  - 1\n# c\n--- 2\n"), "- 1\n# c\n--- 2\n");
	});
});

describe("a comment behind an indicator", () => {
	it("leads the entry that the indicator opens", () => {
		assertFormats("- - # c\n    a\n", "# c\n- - a\n");
		assertFormats("- # c\n  - a\n", "# c\n- - a\n");
		assertFormats("- !!map\n  # c\n  a:\n\n  b: 1\n", "# c\n- !!map\n  a:\n\n  b: 1\n");
	});

	it("is the entry's own when nothing stands behind the indicator", () => {
		assertFormats("- # c\n- a\n", "- # c\n- a\n");
		assertFormats("a:\n- - # c\n# d\nb: 1\n", "a:\n- - # c\n# d\nb: 1\n");
		assertFormats("a: 1\n? # c\n", "a: 1\n: # c\n");
	});

	it("stays behind the colon of a collection key", () => {
		assertFormats("? - a\n: # c\nb: 1\n", "? - a\n: # c\nb: 1\n");
		assertFormats("? - a\n: # c\n? b\n", "? - a\n: # c\nb:\n");
	});
});

describe("comments that stand below one another", () => {
	it("keep their order where the first one leaves the collection above it", () => {
		assertFormats(
			"steps:\n  - run: a\n  -\n# - run: b\n  #   env: 1\n",
			"steps:\n- run: a\n-\n# - run: b\n#   env: 1\n",
		);
		assertFormats("k:\n  a: 1\n# one\n  # two\nz: 1\n", "k:\n  a: 1\n# one\n# two\nz: 1\n");
	});

	it("keep their order between an indicator and its value", () => {
		assertFormats("? - a\n: # c\n  # d\n  b\n", "? - a\n: # c\n  # d\n  b\n");
		assertFormats("? |\n  x\n: # c\n  # d\n  b\n", "? |\n  x\n: # c\n  # d\n  b\n");
		assertFormats("? {\n     1}\n: # c\n  3 # d\n", "? {1: null}\n: # c\n  3 # d\n");
		assertFormats("-\n# c\n ! # d\n", "# c\n- ! # d\n");
	});

	it("keep their order around the comma of a flow collection", () => {
		assertFormats("[1\n# c\n, # d\n2]\n", "[\n  1,\n  # c\n  # d\n  2\n]\n");
		assertFormats("{a: 1\n# c\n, # d\nb: 2}\n", "{\n  a: 1,\n  # c\n  # d\n  b: 2\n}\n");
	});

	it("keep their order behind an empty key and its empty value", () => {
		assertFormats("? { # a\n}\n: # b\n?", "{}: # a\n# b\n:\n");
		assertFormats("? [ # a\n []] # b\n:\n?", "? [\n    # a\n    []\n  ] # b\n:\n:\n");
		assertFormats("? [! # a\n] # b\n# c\n:\n?", "? [\n    ! # a\n  ] # b\n# c\n:\n:\n");
	});

	it("keep their place behind a key with a blank line between its brackets", () => {
		assertFormats("? [1,\n\n a]\n: # c\n 4", "? [\n    1,\n\n    a\n  ]\n: # c\n  4\n");
	});
});

describe("a blank line below the colon of an entry with no value", () => {
	it("stays there where the key is a text that keeps its line breaks", () => {
		for (const text of [
			"? |+\n  a\n\n:\n\nb: 1\n",
			"? |+\n  a\n\n:\n\n# c\n",
			"? |+\n  a\n\n:\n\n# c\nb: 1\n",
			"? >+\n  a\n\n:\n\nb: 1\n",
			"? - |+\n    a\n\n:\n\nb: 1\n",
			"- ? |+\n    a\n\n  :\n\n- b\n",
			"- ? |+\n    a\n\n  :\n\n# c\n- b\n",
			"- - ? |+\n      a\n\n    :\n\n- b\n",
			"x:\n  ? |+\n    a\n\n  :\n\ny: 1\n",
			"x:\n  ? |+\n    a\n\n  :\n\n  # c\n",
			"# d61\n? |+\n  t\n:\n\n&x b: |\n  t\n",
		]) {
			assertFormats(text, text);
		}
	});

	it("is none where the text of the key holds it", () => {
		assertFormats("? |+\n  a\n\n? b\n", "? |+\n  a\n\n:\nb:\n");
		assertFormats("- ? |+\n    a\n\n- b\n", "- ? |+\n    a\n\n  :\n- b\n");
	});
});

describe("a comment below a key of several lines with no colon", () => {
	it("stands above the next entry", () => {
		assertFormats("? |\n  a\n# k\nb: 1\n", "? |\n  a\n:\n# k\nb: 1\n");
		assertFormats("? - a\n# k\nb: 1\n", "? - a\n:\n# k\nb: 1\n");
		assertFormats("- ? |\n    a\n# k\n- b\n", "- ? |\n    a\n  :\n# k\n- b\n");
		assertFormats("- ? |+\n    a\n\n# c\n- b\n", "- ? |+\n    a\n\n  :\n# c\n- b\n");
		assertFormats("? |- # h\n  a\n# k\n", "? |- # h\n  a\n:\n# k\n");
	});

	it("stands above it behind the question mark of that entry too", () => {
		assertFormats("? |\n  a\n? # z\n  b\n", "? |\n  a\n:\n# z\nb:\n");
		assertFormats("? - a\n? # z\n  b\n", "? - a\n:\n# z\nb:\n");
	});

	it("is the key's on the line that the key ends on", () => {
		assertFormats("? [a] # k\nb: 1\n", "? [a] # k\n:\nb: 1\n");
		assertFormats("? a # k\nb: 1\n", "a: # k\nb: 1\n");
		assertFormats('? "a\\nb" # k\nb: 1\n', '? "a\\nb" # k\n:\nb: 1\n');
	});
});

describe("a comment behind the colon of a collection key", () => {
	it("stays there, and the value below it", () => {
		assertFormats("? - a\n: # about b\n  - b\n  - c\n", "? - a\n: # about b\n  - b\n  - c\n");
		assertFormats("? [a]\n: # c\n  k: 1\n", "? [a]\n: # c\n  k: 1\n");
		assertFormats("? - a\n: # c\n  |\n  x\n", "? - a\n: # c\n  |\n  x\n");
	});

	it("is the `comment` of the entry", () => {
		const { contents } = Result.getOrThrow(YamlDocument.parseResult("? - a\n: # c\n  - b\n"));
		assert.instanceOf(contents, YamlNode.YamlMap);
		assert.strictEqual((contents as YamlNode.YamlMap).items[0]?.comment, " c");
	});
});

describe("a comment below an anchor or a tag with no value", () => {
	it("keeps its line", () => {
		assertFormats("a: &x # c\n# d\nb: 1\n", "a: &x # c\n# d\nb: 1\n");
		assertFormats("a: &x # c\n# d\n", "a: &x # c\n# d\n");
	});
});

describe("a comment below the last entry of a list inside a list", () => {
	it("stays at the column it has", () => {
		assertFormats("- - a\n# c\n- b\n", "- - a\n# c\n- b\n");
		assertFormats("- - a\n  # c\n- b\n", "- - a\n  # c\n- b\n");
		assertFormats("- -\n# c\n", "- -\n# c\n");
	});
});

describe("a blank line in a mapping with a tag", () => {
	it("stays between the entries it divides", () => {
		assertFormats("x: !!map\n  a: 0\n\n  b: 1\n", "x: !!map\n  a: 0\n\n  b: 1\n");
		assertFormats("- &x\n  a: 0\n\n  b: 1\n", "- &x\n  a: 0\n\n  b: 1\n");
	});
});

describe("a comment of a document that holds nothing", () => {
	it("stays below the marker", () => {
		assertFormats("---\n# c\n", "---\n# c\n");
		assertFormats("# a\n---\n# c\n", "# a\n---\n# c\n");
		for (const text of ["---\n---\n# c\n", "---\n# c\n--- a\n"]) {
			assert.strictEqual(YamlFormat.formatToString(text), text);
		}
	});

	it("stands below an empty collection and an empty string", () => {
		assertFormats("{ # c\n}\n", "{}\n# c\n");
		assertFormats("[ # c\n]\n# d\n", "[]\n# c\n# d\n");
		assertFormats("| # c\n", '""\n# c\n');
	});
});

describe("a blank line behind an end marker", () => {
	it("is not written on one pass and dropped on the next", () => {
		assertFormats("- a\n\n# c\n...\n", "- a\n\n# c\n...\n");
		assert.strictEqual(YamlFormat.formatToString("y\n...\n...\t# c\n\nz\n"), "y\n...\n# c\n\nz\n");
	});
});

describe("a text without its final line break", () => {
	const options = YamlFormat.FormatOptions.make({ finalNewline: false });

	it("keeps the one that a block scalar holds", () => {
		assertFormats("- |+\n  x\n\n", "- |+\n  x\n\n", options);
		assertFormats("a: >+\n  x\n\n\n", "a: >+\n  x\n\n\n", options);
		assert.strictEqual(stringify({ a: "x\n\n" }, { finalNewline: false }), "a: |+\n  x\n\n");
		assert.strictEqual(stringify("x\n\n", { finalNewline: false }), "|+\n  x\n\n");
	});

	it("ends in the last line of any other value", () => {
		assertFormats("a: |+\n  x\n", "a: |+\n  x", options);
		assertFormats("a: |\n  x\n", "a: |\n  x", options);
		assertFormats("a: 1\n", "a: 1", options);
	});
});

describe("a block scalar of nothing but line breaks", () => {
	it("keeps its indentation indicator at any indent", () => {
		const options = YamlFormat.FormatOptions.make({ indent: 4 });
		assertFormats("|2+\n\n# c\n", "|4+\n\n# c\n", options);
		assertFormats(">2+\n\n# c\n", ">4+\n\n# c\n", options);
		assertFormats("|2+\n\n# c\n", "|2+\n\n# c\n");
	});
});

describe("a blank line around an entry of a list", () => {
	it("is not taken for one above a node whose properties stand on a line of their own", () => {
		assertFormats("-\n- !\n\n -\n", "-\n- !\n  -\n");
		assertFormats("-\n- &x\n\n a: 1\n", "-\n- &x\n  a: 1\n");
	});

	it("stays below an entry that holds nothing", () => {
		assertFormats("-\n-\n\n- #\n .\n", "-\n-\n\n#\n- .\n");
		assertFormats("-\n-\n\n#\n...\n", "-\n-\n\n#\n...\n");
	});

	it("stays between a comment and what it stands above", () => {
		assertFormats("[0]: &a\n- #\n\n z\n", "? [0]\n:\n  #\n\n  &a\n  - z\n");
		assertFormats("-\n- &x\n - #\n\n  z\n", "-\n#\n\n- &x\n  - z\n");
		assertFormats(": !\n- #\n\n e\n", ": !\n#\n\n- e\n");
		assertFormats("#\n\n: !\n- #\n 6\n", "#\n\n: !\n#\n- 6\n");
		assertFormats("\n: !\n#\n :\n", ": !\n  #\n  :\n");
	});

	it("stays below a comment behind a text that keeps its line breaks", () => {
		assertFormats(":\n - |+\n\n#\n\n2:\n", ":\n- |+\n\n#\n\n2:\n");
	});
});

describe("a text that another pass would have changed", () => {
	it("is formatted at once with a header above a flow item of an anchor or a tag alone", () => {
		assertFormats("# header\n\n[&a , b]\n", "[\n  # header\n\n  &a,\n  b\n]\n");
		assertFormats("# header\n\n[!t , b]\n", "[\n  # header\n\n  !t,\n  b\n]\n");
		assertFormats("# header\n\n[!]\n", "[\n  # header\n\n  !\n]\n");
	});

	it("is formatted at once with a blank line below a comment in a document behind an end marker", () => {
		assertFormats("a: 1\n...\n- # c\n\n  b\n", "a: 1\n...\n# c\n\n- b\n");
		assertFormats("a\n...\n&x # c\n\n", "a\n...\n# c\n\n&x\n");
	});

	it("is formatted at once with a line of spaces that a block scalar holds", () => {
		assertFormats("a:\n  - |\n    x\n     \n  -\n    b\n", "a:\n- |\n  x\n   \n- b\n");
		assertFormats("- |\n  x\n   \n\n- b\n", "- |\n  x\n   \n\n- b\n");
		assertFormats("a: |\n  x\n   \n# c\nb: 1\n", "a: |\n  x\n   \n# c\nb: 1\n");
	});

	it("is formatted at once with comments and a blank line in an empty key", () => {
		assertFormats("? { # c\n\n  # d\n  }\n: []\n", "{}: # c\n  # d\n  []\n");
	});
});

describe("a comment behind a flow key", () => {
	it("stays ahead of the value", () => {
		assertFormats("{[d\n] #\n:x}\n", "{\n  [d]: #\n    x\n}\n");
		assertFormats("? {b\n} #\n: x\n", "? {b: null} #\n: x\n");
		assertFormats("{a: #\n, b}\n", "{\n  a: null, #\n  b: null\n}\n");
	});
});

describe("a comment behind the header of a block scalar that is written quoted", () => {
	it("stands where the comment of a document stands", () => {
		assertFormats("|1 #\n  \n", '" \\n"\n#\n');
		assertFormats("- |1 #\n   \n", '- "  \\n" #\n');
	});
});

describe("a `commentInside` on a collection in block style", () => {
	const parsed = Result.getOrThrow(YamlDocument.parseResult("a: 1\n"));
	const doc = (contents: YamlNode.YamlNode) => YamlDocument.YamlDocument.make({ ...parsed, contents });
	const made = { offset: 0, length: 0 };
	const one = YamlNode.YamlScalar.make({ ...made, value: 1, style: "plain" });
	const key = YamlNode.YamlScalar.make({ ...made, value: "k", style: "plain" });

	it("is written below its last entry, above the `comment`", () => {
		const list = YamlNode.YamlSeq.make({ ...made, items: [one], style: "block", commentInside: " c" });
		assert.strictEqual(Result.getOrThrow(doc(list).stringifyResult()), "- 1\n# c\n");
		const items = [YamlNode.YamlPair.make({ key, value: list })];
		const map = YamlNode.YamlMap.make({ ...made, items, style: "block", commentInside: " a", comment: " b" });
		assert.strictEqual(Result.getOrThrow(doc(map).stringifyResult()), "k:\n- 1\n# c\n# a\n# b\n");
	});
});

describe("sorted keys", () => {
	const options = YamlFormat.FormatOptions.make({ sortKeys: true });
	const assertSorts = (text: string, expected: string): void => {
		assert.strictEqual(YamlFormat.formatToString(text, undefined, options), expected);
		assert.strictEqual(YamlFormat.formatToString(expected, undefined, options), expected);
		// `deepStrictEqual` compares the entries of an object in any order.
		assert.deepStrictEqual(Yaml.parseResult(expected), Yaml.parseResult(text));
	};

	it("leave an alias below its anchor", () => {
		for (const text of [
			"r: &x\na: *x\n",
			"&k b: 1\na: *k\n",
			"b: &x 1\na: &x 2\nc: *x\n",
			"z: &x 1\na:\n  q: *x\n",
			"- b: &x 1\n  a: &x 2\n- *x\n",
		]) {
			assertSorts(text, text);
		}
		assertSorts("z: &x 1\na:\n  c: 1\n  b: *x\n", "z: &x 1\na:\n  b: *x\n  c: 1\n");
		assertSorts("a: &x 1\nc: *x\nb: *x\n", "a: &x 1\nb: *x\nc: *x\n");
	});

	it("move an anchor that no alias would lose", () => {
		assertSorts("b: &x 1\na: &x 2\n", "a: &x 2\nb: &x 1\n");
		assertSorts("b:\n  v: &x 1\n  w: *x\na:\n  v: &x 2\n  w: *x\n", "a:\n  v: &x 2\n  w: *x\nb:\n  v: &x 1\n  w: *x\n");
		assertSorts("- b: &x 1\n  a: &x 2\n- &x 3\n- *x\n", "- a: &x 2\n  b: &x 1\n- &x 3\n- *x\n");
		assertSorts("- &x 0\n- b: 1\n  a: *x\n", "- &x 0\n- a: *x\n  b: 1\n");
		// The inner mapping is sorted where the outer one cannot be.
		assertSorts("r: &x 0\nq:\n  b: &x 1\n  a: 2\np: *x\n", "r: &x 0\nq:\n  a: 2\n  b: &x 1\np: *x\n");
	});

	it("leave a text alone where an alias stands inside what it names", () => {
		assertFormats(
			"b: &n\n? &n\n  : *n\n",
			"b: &n\n? &n\n  : *n\n:\n",
			YamlFormat.FormatOptions.make({ sortKeys: true }),
		);
	});

	it("keep the order of two keys that are one string", () => {
		assertSorts(": 1\n? ''\n: 2\n", ": 1\n'': 2\n");
		assertSorts("b: 0\n1: 1\n'1': 2\n", "1: 1\n'1': 2\nb: 0\n");
	});

	it("add no blank line to a text that keeps its line breaks", () => {
		assertSorts("b: |+\n  t\n\na: 5\n\n# c\n", "a: 5\nb: |+\n  t\n\n# c\n");
		assertSorts("1:\n  b: |+\n    t\n  a:\n\n2:\n", "1:\n  a:\n  b: |+\n    t\n2:\n");
	});

	it("write no blank line above the first entry", () => {
		assertSorts("b:\n\na:\n", "a:\nb:\n");
		assertSorts("- b: 1\n\n  a: 2\n", "- a: 2\n  b: 1\n");
		assertSorts("x:\n  b: 1\n\n  a: 2\n", "x:\n  a: 2\n  b: 1\n");
	});
});

describe("a blank line below a comment is kept", () => {
	const sorted = YamlFormat.FormatOptions.make({ sortKeys: true });

	it("where an anchor or a tag stands between it and the next comment", () => {
		assertFormats("# h\n\n!!map\n# own\nb: 1\n", "!!map\n# h\n\n# own\nb: 1\n");
		assertFormats("---\n# h\n\n&a\n# own\n- 1\n", "--- &a\n# h\n\n# own\n- 1\n");
		assertFormats("# h\n\n!t\n# own\nx\n", "# h\n\n# own\n!t x\n");
		assertFormats("k:\n  # h\n\n  !!map\n  # own\n  b: 1\n", "k: !!map\n  # h\n\n  # own\n  b: 1\n");
		assertFormats("- b\n# h\n\n- !t\n  # own\n  x\n", "- b\n# h\n\n# own\n- !t x\n");
		assertFormats("[ # h\n\n !t\n # own\n x]\n", "[\n  # h\n\n  # own\n  !t x\n]\n");
	});

	it("so that such a comment is the header of a sorted mapping", () => {
		const written = YamlFormat.formatToString("# h\n\n!!map\n# own\nb: 1\na: 2\n", undefined, sorted);
		assert.strictEqual(written, "!!map\n# h\n\na: 2\n# own\nb: 1\n");
	});

	it("where it is the comment of an explicit key", () => {
		assertFormats("? # c\n\n  a\n: 1\n", "# c\n\na: 1\n");
		assertFormats("x: 1\n? # c\n\n  # d\n\n  - a\n: 1\n", "x: 1\n# c\n\n# d\n\n? - a\n: 1\n");
	});

	it("above the indicator of an item with its value below, or with none", () => {
		assertFormats("- b\n# c\n\n-\n- d\n", "- b\n# c\n\n-\n- d\n");
		assertFormats("- b\n# c\n\n-\n  # d\n  a\n", "- b\n# c\n\n# d\n- a\n");
	});
});

describe("a blank line above a list item is kept", () => {
	it("where the item has no value", () => {
		assertFormats("- b\n\n-\n- d\n", "- b\n\n-\n- d\n");
		assertFormats("k:\n  -\n\n  -\n\n  - !t\n", "k:\n-\n\n-\n\n- !t\n");
		assertFormats("- b\n\n- # c\n- d\n", "- b\n\n- # c\n- d\n");
		assertFormats("- b\n-\n\n  !t\n", "- b\n\n- !t\n");
	});

	it("where its value stands on a line below", () => {
		assertFormats("- b\n\n-\n  a\n", "- b\n\n- a\n");
		assertFormats("- b\n\n-\n  - x\n", "- b\n\n- - x\n");
		assertFormats("- b\n\n-\n  # c\n  a\n", "- b\n\n# c\n- a\n");
	});

	it("but is a line of a block scalar that keeps its line breaks", () => {
		assertFormats("- |+\n  a\n\n-\n", "- |+\n  a\n\n-\n");
	});
});

describe("the comments ahead of the colon of an entry with a key of several lines", () => {
	const written = "? |- # k\n  a\n  b\n";

	it("stay on both sides of the end of a plain or a single-quoted key", () => {
		for (const key of ["'a\n\n  b'", "a\n\n  b"]) {
			assertFormats(`? ${key} # k\n# l\n: v\n`, `${written}: v # l\n`);
			assertFormats(`? ${key} # k\n# l\n:\n`, `${written}: # l\n`);
			assertFormats(`? ${key} # k\n# l\n# m\n: - v\n`, `${written}: # l\n  # m\n  - v\n`);
			assertFormats(`? ${key}\n# l\n: v\n`, "? |-\n  a\n  b\n: v # l\n");
		}
	});

	it("stay on both sides of the end of a double-quoted key", () => {
		assertFormats('? "a\\nb" # k\n# l\n: v\n', '? "a\\nb" # k\n: v # l\n');
		assertFormats('? "a\\nb" # k\n# l\n:\n', '? "a\\nb" # k\n: # l\n');
	});
});
