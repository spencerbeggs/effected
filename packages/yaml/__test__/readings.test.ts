// How one text reads: its value, or the refusal. Every expected value is the
// `yaml` package's (2.9.1), written here as a literal; a text it refuses is
// refused here too.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlNode from "../src/YamlNode.js";

/** Reads the whole stream, so a text that becomes two documents shows. */
const reads = (cases: ReadonlyArray<readonly [text: string, ...documents: ReadonlyArray<unknown>]>): void => {
	for (const [text, ...documents] of cases) {
		assert.deepStrictEqual(Yaml.parseAllResult(text), Result.succeed(documents), JSON.stringify(text));
	}
};

/** Refused for the text itself, not only for a key that a plain value has no place for. */
const refused = (texts: ReadonlyArray<string>): void => {
	for (const text of texts) {
		const result = Yaml.parseAllResult(text);
		const codes = Result.isFailure(result) ? result.failure.diagnostics.map((diagnostic) => diagnostic.code) : [];
		assert.isTrue(
			codes.some((code) => code !== "CollectionKey"),
			JSON.stringify(text),
		);
	}
};

describe("a quoted scalar of several lines", () => {
	it("may hold a blank line, whatever the line breaks", () => {
		reads([
			['a: "x\r\n\r\n  y"\r\n', { a: "x\ny" }],
			["a: 'x\r\n\r\n  y'\r\n", { a: "x\ny" }],
			['a: "x\r\n  \r\n\r\n  y"\r\n', { a: "x\n\ny" }],
			['k:\r\n  a: "x\r\n\r\n    y"\r\n  b: 1\r\n', { k: { a: "x\ny", b: 1 } }],
		]);
	});

	it("keeps the line break behind its opening quote as a space", () => {
		reads([
			["'\n  x'\n", " x"],
			["a: '\n  x'\n", { a: " x" }],
			["a: '\r\n  x'\r\n", { a: " x" }],
			["a: ' \n  x\n  '\n", { a: " x " }],
			['a: "\n  x"\n', { a: " x" }],
			["a: '\n\n  x'\n", { a: "\nx" }],
			["['\n x']", [" x"]],
		]);
	});

	it("is refused where a line is not indented past its key", () => {
		refused(['a: "x\r\ny"\r\n', 'a: "x\r\n\r\ny"\r\n', 'a: "x\n\ny"\n']);
	});
});

describe("a key behind an anchor or a tag", () => {
	it("takes a value of several lines, indented beyond the property", () => {
		reads([
			["- &x name: foo\n    bar\n", [{ name: "foo bar" }]],
			["- &x name: foo\n   bar\n", [{ name: "foo bar" }]],
			["- !!str name: foo\n    bar\n", [{ name: "foo bar" }]],
			["- !!str &x name: foo\n    bar\n  c: 1\n", [{ name: "foo bar", c: 1 }]],
			["- a: 1\n  &n b: s\n    t\n", [{ a: 1, b: "s t" }]],
			["a: 1\n&x b: s\n  t\n", { a: 1, b: "s t" }],
			['- &x name: "foo\n    bar"\n', [{ name: "foo bar" }]],
			["- &x name: 'foo\n   bar'\n", [{ name: "foo bar" }]],
			["- &x name: [1,\n    2]\n", [{ name: [1, 2] }]],
			["- &x name:\n   &y v\n", [{ name: "v" }]],
			["- &x a:\n  &y b: 1\n", [{ a: null, b: 1 }]],
		]);
		refused(["- &x name: foo\n  bar\n", '- &x name: "foo\n  bar"\n', "a: 1\n&x b: s\nt\n"]);
	});
});

describe("the properties of a mapping in a list and those of its first key", () => {
	it("are told apart by the line break between them", () => {
		reads([
			["- &a\n  &b k: 1\n- *a\n- *b\n", [{ k: 1 }, { k: 1 }, "k"]],
			["- &a !!map\n  &b !!str 1: v\n- *a\n- *b\n", [{ "1": "v" }, { "1": "v" }, "1"]],
			["- &a # c\n\n  &b k:\n    v\n- *a\n", [{ k: "v" }, { k: "v" }]],
			["- &a\n  &b : 1\n- *a\n", [{ "": 1 }, { "": 1 }]],
			["- - &a\n    &b k: 1\n  - *a\n", [[{ k: 1 }, { k: 1 }]]],
			["- &a\r\n  &b k: 1\r\n- *a\r\n", [{ k: 1 }, { k: 1 }]],
		]);
	});

	it("belong to the key alone where the entry above has a property and no content", () => {
		reads([["- &x\n- &b k: 1\n- *b\n- *x\n", [null, { k: 1 }, "k", null]]]);
	});
});

describe("two anchors or two tags on one node", () => {
	it("are refused", () => {
		refused([
			"&a &b 1\n",
			"&a\n&b 1\n",
			"!!str !!int 1\n",
			"&a !!str &b 1\n",
			"&a &b\n",
			"&a &b k: 1\n",
			"&a\n&b\nk: 1\n",
			"- &a &b 1\n",
			"- &a\n  &b\n  - 1\n",
			"- &a &b k: 1\n",
			"a: &a &b 1\n",
			"a: !!str\n  !!int 1\n",
			"a: &a\n  &b [1]\n",
			"a: &a\n  &b\n  k: 1\n",
			"? &a &b k\n",
			"[&a &b 1]\n",
			"[&a\n &b 1]\n",
			"{&a &b k: 1}\n",
			"{k: !!str !!int 1}\n",
		]);
	});

	it("are read on two nodes", () => {
		reads([
			["&a\n&b k: *b\n", { k: "k" }],
			["a: &a\n  &b k: 1\nc: *b\n", { a: { k: 1 }, c: "k" }],
			["a: &a !!map\n  !!str 1: 2\n", { a: { "1": 2 } }],
			["&a !!str 1\n", "1"],
			["!!str\n&a 1\n", "1"],
			["[&a , &b ]\n", [null, null]],
			["{&a : &b }\n", { "": null }],
		]);
	});
});

/** The keys and values of a mapping node, as plain values. */
const entries = (node: unknown): ReadonlyArray<readonly [unknown, unknown]> =>
	node instanceof YamlNode.YamlMap ? node.items.map((pair) => [pair.key.toValue(), pair.value?.toValue()]) : [];

describe("a flow collection or an alias as the first key of a mapping", () => {
	it("opens the mapping on the line below its key or its dash", () => {
		reads([
			["- &x v\n-\n  *x : 1\n", ["v", { v: 1 }]],
			["- &x v\n-\n  *x : 1\n  b: 2\n- 3\n", ["v", { v: 1, b: 2 }, 3]],
			["- &x v\n- &m\n  *x : 1\n- *m\n", ["v", { v: 1 }, { v: 1 }]],
		]);
		for (const text of ["a:\n  [1]: 1\n  b: 2\n", "a: &m\n  &k [1]: 1\n  b: 2\n", "? a\n:\n  [1]: 1\n  b: 2\n"]) {
			const { contents } = Result.getOrThrow(YamlDocument.parseResult(text));
			const value = contents instanceof YamlNode.YamlMap ? contents.items[0]?.value : undefined;
			assert.deepStrictEqual(
				entries(value),
				[
					[[1], 1],
					["b", 2],
				],
				text,
			);
		}
	});

	it("is followed by keys at its own column", () => {
		for (const text of ["- [1]: 1\n  b: 2\n", "-\n  [1]: 1\n  b: 2\n", "- &m\n  &k [1] : 1\n  b: 2\n"]) {
			const { contents } = Result.getOrThrow(YamlDocument.parseResult(text));
			const map = contents instanceof YamlNode.YamlSeq ? contents.items[0] : undefined;
			assert.deepStrictEqual(
				entries(map),
				[
					[[1], 1],
					["b", 2],
				],
				text,
			);
		}
	});

	it("stands in the mapping of its column behind a deeper one", () => {
		for (const [text, first] of [
			["x:\n  y: 1\n[b]: 2\n", ["x", { y: 1 }]],
			["x:\n  y:\n    z: 1\n[b]: 2\n", ["x", { y: { z: 1 } }]],
			["x:\n  - 1\n[b]: 2\n", ["x", [1]]],
			["x:\n- 1\n[b]: 2\n", ["x", [1]]],
			["x:\n  - y: 1\n[b]: 2\n", ["x", [{ y: 1 }]]],
			["? x\n: y: 1\n[b]: 2\n", ["x", { y: 1 }]],
			["x:\n  y:\n[b]: 2\n", ["x", { y: null }]],
		] as const) {
			const { contents } = Result.getOrThrow(YamlDocument.parseResult(text));
			assert.deepStrictEqual(entries(contents), [first, [["b"], 2]], text);
		}
		for (const text of ["- a: 1\n[b]: 2\n", "- a: 1\n[b]\n", "- - 1\n  [b]: 2\n"]) {
			assert.isTrue(Result.isFailure(YamlDocument.parseResult(text)), text);
		}
		reads([["x:\n  y: 1\nz: [b]\n", { x: { y: 1 }, z: ["b"] }]]);
	});

	it("leaves a property on a line above it to the value there", () => {
		reads([
			["a: &y 1\nb: &x\n*y : 2\nc: *x\n", { a: 1, b: null, 1: 2, c: null }],
			["a: &y 1\nb: !!str\n*y : 2\n", { a: 1, b: "", 1: 2 }],
		]);
		const { contents } = Result.getOrThrow(YamlDocument.parseResult("a: !!str\n[b]: 1\nc:\n&x [d]: 2\n"));
		assert.deepStrictEqual(entries(contents), [
			["a", ""],
			[["b"], 1],
			["c", undefined],
			[["d"], 2],
		]);
	});

	it("cannot open one on the line of a key", () => {
		refused(["a: &x 1\nb: *x : 2\n", "a: [1]: 1\n", "a: {b: 1}: 1\n", "- a: [1]: 1\n"]);
	});
});

describe("a tag on an alias", () => {
	it("is refused, as an anchor is", () => {
		refused([
			"[&a 1, !!str *a]\n",
			"- &a 1\n- !!str *a\n",
			"a: &a 1\nb: !!str *a\n",
			"a: &a 1\nb: !!str\n  *a\n",
			"a: &a 1\n!!str *a : 2\n",
			"{a: &a 1, ! *a : 2}\n",
			"a: &a 1\nb: !t &b *a\n",
		]);
	});

	it("belongs to the mapping where the alias is the first key on the next line", () => {
		reads([["a: &a 1\nb: !!map\n  *a : 2\n", { a: 1, b: { "1": 2 } }]]);
	});
});

describe("an anchor or a tag behind the value of a document", () => {
	it("is refused", () => {
		refused(['"a" &x\n', '"a"\n!!str\n', "b\nc #\n&u\n", "|\n a\n&x\n", '"a" &x\n---\nb\n', "&x\n'a' &y !!str\n"]);
	});

	it("is text in a plain scalar, and belongs to the next document behind a marker", () => {
		reads([
			["b\n&u\n", "b &u"],
			['"a"\n---\n&x\n', "a", null],
			['"a"\n...\n&x\n', "a", null],
		]);
	});
});

describe("a quoted key of several lines behind a question mark", () => {
	it("is read", () => {
		reads([
			["? 'a\n  b'\n: 1\n", { "a b": 1 }],
			['? "a\n  b"\n: 1\n', { "a b": 1 }],
			["? 'a\r\n  b'\r\n: 1\r\n", { "a b": 1 }],
			["? 'a\n  b' # c\n: 1\n", { "a b": 1 }],
			["? 'a\n  b'\n", { "a b": null }],
			["? # c\n  'a\n  b'\n: 1\n", { "a b": 1 }],
			["\uFEFF? 'a\n  b'\n: 1\n", { "a b": 1 }],
			["? &x 'a\n  b'\n: *x\n", { "a b": "a b" }],
			["? !!str\n  'a\n  b'\n: 1\n", { "a b": 1 }],
			["k: 1\n? 'a\n\n  b'\n: 1\n", { k: 1, "a\nb": 1 }],
			["- ? 'a\n    b'\n  : 1\n", [{ "a b": 1 }]],
		]);
	});

	it("is refused where the key is implicit, or a line is not indented beyond the question mark", () => {
		refused([
			"'a\n  b': 1\n",
			"? 'a\n  b' : 1\n",
			"? 'a\n  b': 1\n",
			"? 'a\nb'\n: 1\n",
			"- ? 'a\n  b'\n  : 1\n",
			"['a\n  b' : 1]\n",
		]);
	});

	it("follows the same rule as a flow collection", () => {
		assert.isTrue(Result.isSuccess(YamlDocument.parseResult("? &x [a,\n  b]\n: 1\n")));
		assert.isTrue(Result.isFailure(YamlDocument.parseResult("? [a,\n  b] : 1\n")));
	});
});

describe("two colons on the line of a key", () => {
	it("open no second entry, with an empty value between them too", () => {
		refused([
			"a: :\n",
			"a: : b\n",
			"- a: :\n",
			"a: &x : b\n",
			"'a': : b\n",
			"a: 1\nb: :\n",
			"a: &x b: c\n",
			"a: !!str 'b' : c\n",
			"a: &x [b]: c\n",
		]);
		reads([
			["a: :b\n", { a: ":b" }],
			["a: &x\nb: *x\n", { a: null, b: null }],
			["a:\n: b\n", { a: null, "": "b" }],
			["a:\n  : b\n", { a: { "": "b" } }],
			["? a\n: : b\n", { a: { "": "b" } }],
		]);
	});
});

describe("a comma in a flow collection", () => {
	it("has an entry in front of it", () => {
		refused([
			"{,}\n",
			"{ , a}\n",
			"{a,,b}\n",
			"{a: 1,,b: 2}\n",
			"{a,\n # c\n, b}\n",
			"{? , ,}\n",
			"[,]\n",
			"[a,,b]\n",
			"[a, # c\n, b]\n",
			"[{,}]\n",
		]);
		reads([
			["{a,}\n", { a: null }],
			["{}\n", {}],
			["{: ,}\n", { "": null }],
			["{? ,}\n", { "": null }],
			["{&x ,}\n", { "": null }],
			["{a: , b}\n", { a: null, b: null }],
			["[: ,]\n", [{ "": null }]],
			["[!!str , a,]\n", ["", "a"]],
		]);
	});
});

describe("an explicit key of several lines", () => {
	it("goes on only on lines deeper than its question mark", () => {
		refused([
			"? a\nb\n",
			"? a\n b\nc\n",
			"? a\n &x\nb\n",
			"- ? a\n  b\n",
			"? &x a\nb\n: 1\n",
			"? a\n%b\n",
			"? a\nb\n: 1\n",
		]);
		reads([
			["? a\n b\n", { "a b": null }],
			["? a\n b\n  - c\n: 1\n", { "a b - c": 1 }],
			["- ? a\n   b\n  : 1\n", [{ "a b": 1 }]],
			["? a\nb: 1\n", { a: null, b: 1 }],
		]);
	});
});

describe("the characters of a tag", () => {
	it("are those of a URI, and a handle needs a name behind it", () => {
		refused([
			"!!stré x\n",
			"!é x\n",
			"!a\\ b\n",
			'!a"b\n',
			"!a%zz b\n",
			"!a^b c\n",
			"!a|b c\n",
			"!a<b> c\n",
			"!!a!b c\n",
			"!<a b> c\n",
			"!<a^> b\n",
			"!<> a\n",
			"!! a\n",
			"%TAG !e! tag:x,2000:\n---\n!e! a\n",
			"a: [!é b]\n",
		]);
		reads([
			["!a%20-b_c;d/e?f:g@h&i=j+k$l.m~n*o'p(q)#r x\n", "x"],
			["!<tag:x,2000:[a]%C3%A9!b> x\n", "x"],
			["%TAG !e-1! tag:x,2000:\n---\n!e-1!a x\n", "x"],
			["! 1\n", "1"],
			["[!a, !!str , b]\n", ["", "", "b"]],
		]);
	});
});

describe("an anchor or a tag in front of a node", () => {
	it("has white space behind it", () => {
		refused(["!a[b]\n", "&a[b]\n", "&a{b: 1}\n", "!<a>b\n", '!<a>"b"\n', "[!a[b]]\n", "a: !!seq[b]\n", "!<a>&b c\n"]);
		reads([
			["!a [b]\n", ["b"]],
			["&a\t{b: 1}\n", { b: 1 }],
			["[&a , *a , !a]\n", [null, null, ""]],
			["[!a, !<b>, c]\n", ["", "", "c"]],
			["{a: &a}\n", { a: null }],
			["!<a>\n- 1\n", [1]],
			["&a\n", null],
		]);
	});
});

describe("an indicator alone behind the value of a document", () => {
	it("opens no mapping", () => {
		refused(["- b\n:\n", "- b\n?\n", "- b\n# c\n:\n", "- b\n: 1\n", "[a]\n?\n", "- - b\n:\n"]);
		reads([["a\n?\n", "a ?"]]);
	});
});

describe("a document that starts with ---", () => {
	it("holds no block collection on that line", () => {
		refused([
			"--- ? a\n",
			"--- : a\n",
			"--- ?\n",
			"--- -\n",
			"--- - a\n",
			"--- a: 1\n",
			"--- &x a: 1\n",
			"---\ta: 1\n",
		]);
		for (const text of ["--- [a]: 1\n", "--- {a: 1}: 1\n", "--- &x [a]: 1\n"]) {
			assert.isTrue(Result.isFailure(YamlDocument.parseResult(text)), text);
		}
		reads([
			["--- [a]\n", ["a"]],
			["--- &x\na: 1\n", { a: 1 }],
			["--- !!seq # c\n- a\n", ["a"]],
			["---\n? a\n", { a: null }],
			["--- |\n a: 1\n", "a: 1\n"],
		]);
	});
});

describe("behind the end of a document", () => {
	it("content that opens no node is refused", () => {
		refused(["a\n...\n}\n", "a\n... ]\n", "...\n}\n", "a\n...\n|0\n", "... |x\n", "a\n...\n>x\n", "a\n...\n# c\n|x\n"]);
	});

	it("comments and further ends are no document", () => {
		for (const [text, count] of [
			["a\n...\n", 1],
			["a\n...\n...\n# c\n\n", 1],
			["a\n...\n\ufeff\n", 1],
		] as const) {
			assert.strictEqual(Result.getOrThrow(Yaml.parseAllResult(text)).length, count, JSON.stringify(text));
		}
	});
});

describe("an entry behind a question mark with no key", () => {
	it("has no block collection on the line of its own key", () => {
		refused([
			"?\na: -\n",
			"?\na: - b\n",
			"?\nb: b: 1\n",
			"? a\nb: - c\n",
			"- ?\n  a: - b\n",
			"- ?\n  a: b: 1\n",
			"? a\n? b\nc: d: 1\n",
		]);
		reads([
			["?\na: b\n", { "": null, a: "b" }],
			["?\na:\n- b\n", { "": null, a: ["b"] }],
			["?\na:\n  b: 1\n", { "": null, a: { b: 1 } }],
			["? a\nb:\n- c\n", { a: null, b: ["c"] }],
			["? a\n: - c\n", { a: ["c"] }],
			["? a\n: b: 1\n", { a: { b: 1 } }],
			["- ?\n  a:\n  - b\n", [{ "": null, a: ["b"] }]],
		]);
	});
});

describe("the value of a question mark entry whose key is a block scalar", () => {
	it("opens a mapping with a question mark on the line of the colon", () => {
		reads([
			["? |\n  a\n: ? b\n", { "a\n": { b: null } }],
			["- ? >\n   b\n  : ? c\n    : d\n", [{ "b\n": { c: "d" } }]],
			["? |\n  a\n: b: 1\n  c: 2\n", { "a\n": { b: 1, c: 2 } }],
		]);
	});
});

describe("an entry below a plain scalar of several lines", () => {
	it("is read whatever column the scalar opened at", () => {
		reads([
			["a:\n 1\n x\n:\n  ?\n", { a: "1 x", "": { "": null } }],
			["a:\n 1\n x\n:\n  b: 1\n", { a: "1 x", "": { b: 1 } }],
		]);
		const { contents } = Result.getOrThrow(YamlDocument.parseResult(": b\n x\n? :\n"));
		assert.deepStrictEqual(entries(contents), [
			[null, "b x"],
			[{ "": null }, undefined],
		]);
		refused(["a: b\n x: 1\n", "a:\n x\n y : 1\n", "a: b\n x\n y: 1\n", "a: b\n  x\n d: 1\n", "a:\n  x\n y\n  z: 1\n"]);
	});
});

describe("the header of a block scalar", () => {
	it("holds one chomping indicator and one digit at most", () => {
		refused([">11\n", "|--\n a\n", "|+-\n a\n", "a: >22\n  b\n", "- |++\n  a\n"]);
		reads([
			["|-1\n a\n", "a"],
			["|1-\n a\n", "a"],
			["a: >2+ # c\n  b\n", { a: "b\n" }],
		]);
	});
});

describe("a closing bracket behind the first key of a mapping", () => {
	it("is refused", () => {
		refused(["'']: 1\n", '"a"}: 1\n', "a:\n  'b']: 1\n", "a:\n  - 'b']: 1\n"]);
		for (const text of ["{}]: 1\n", "[a]]: 1\n", "[a]}: 1\n", "a:\n  []]: 1\n"]) {
			assert.isTrue(Result.isFailure(YamlDocument.parseResult(text)), text);
		}
		reads([["a]: 1\nb}: 2\n", { "a]": 1, "b}": 2 }]]);
	});
});

describe("a list behind an anchor or a tag", () => {
	it("opens on a line below it", () => {
		refused([
			"- &x - a\n",
			"- &x -\n",
			"- ! - a\n",
			"? a\n: &x - b\n",
			"&x - a\n",
			"--- !!seq - a\n",
			"- - &x - a\n",
			"- !!seq &x - a\n",
		]);
		assert.isTrue(Result.isFailure(YamlDocument.parseResult("? &x - a\n")));
		reads([
			["- &x\n  - a\n- *x\n", [["a"], ["a"]]],
			["? a\n: &x\n  - b\n", { a: ["b"] }],
			["&x\n- a\n", ["a"]],
			["a: &x\n- b\n", { a: ["b"] }],
			["- &x a: 1\n", [{ a: 1 }]],
		]);
	});
});

describe("an anchor or a tag on the line above a key", () => {
	it("belongs to no entry behind the first one", () => {
		refused([
			"a: b\n&x\nc: 1\n",
			"a: b\n!!str\nc: 1\n",
			"a: b\n&x\n? c\n",
			"- a: b\n  &x\n  c: 1\n",
			"a:\n  b: 1\n  &x\n  c: 1\n",
			"? a\n: b\n&x\nc: 1\n",
			"a: b\n&x\n&y c: 1\n",
			"a: 1\n# c\n&x\nb: 1\n",
			"a: 'x'\n&x\n'c': 1\n",
		]);
		assert.isTrue(Result.isFailure(YamlDocument.parseResult("a: 1\n&x\n[b]: 1\n")));
		reads([
			["&x\na: b\n", { a: "b" }],
			["&x\n? a\n", { a: null }],
			["a:\n  &x\n  b: 1\n  &y c: 2\n", { a: { b: 1, c: 2 } }],
			["a: &x\n  b: 1\nc: 1\n", { a: { b: 1 }, c: 1 }],
			["a: &x\nc: 1\n", { a: null, c: 1 }],
			["- &x\n  a: 1\n", [{ a: 1 }]],
			["? &x\n  a\n: 1\n", { a: 1 }],
			["? a\n: &x\n  b\n", { a: "b" }],
			["&x\n&y a: 1\n", { a: 1 }],
		]);
	});
});

describe("a list as the key of a question mark", () => {
	it("is not left of the question mark", () => {
		refused(["- :\n  ?\n -\n", "- ?\n - a\n", "a:\n  ?\n - b\n"]);
		for (const text of ["?\n- a\n", "- ?\n  - a\n"]) {
			assert.isTrue(Result.isSuccess(YamlDocument.parseResult(text)), text);
		}
	});
});

describe("the indicators of a flow entry", () => {
	it("are one question mark in front and one colon", () => {
		refused([
			"[: ? ]\n",
			"[a: ? b]\n",
			"{a: ? }\n",
			"{a: ? b: c}\n",
			"[&x ? a : b]\n",
			"{!!str ? a : b}\n",
			"[&x\n? ]\n",
			"[? ? a]\n",
			"{? a : ? b}\n",
			"{a: : b}\n",
			"[a: : b]\n",
			"{: :}\n",
		]);
		reads([
			["{? a : b, ? c}\n", { a: "b", c: null }],
			["[? a : b]\n", [{ a: "b" }]],
			["{? &x a : *x}\n", { a: "a" }],
			["{a: {? b : c}}\n", { a: { b: "c" } }],
			["[a ? b]\n", ["a ? b"]],
			["{a: b,\n ? c\n : d}\n", { a: "b", c: "d" }],
		]);
	});
});

describe("a tab in the indentation of a value", () => {
	it("does not count", () => {
		refused([
			"a:\n\t[1]\n",
			"a:\n\t{b: 1}\n",
			"-\n\t[1]\n",
			"? a\n:\n\t[1]\n",
			"a: x\n\t[\n",
			"- - x\n  \ty\n",
			'- - "x\n  \ty"\n',
			"- - [x,\n  \ty]\n",
			"- a: x\n  \ty\n",
			"- a: 'x\n  \ty'\n",
			"a: 'x\n\ty'\n",
			"- -\n  \t'x'\n",
			"- a:\n  \t[1]\n",
			"- a:\n  \tx\n",
		]);
		reads([
			["a:\n \t[1]\n", { a: [1] }],
			["a:\n \tb\n", { a: "b" }],
			["- - x\n   \ty\n", [["x y"]]],
			["- a: 'x\n   \ty'\n", [{ a: "x y" }]],
			["- [x,\n \ty]\n", [["x", "y"]]],
			["\t[1]\n", [1]],
			["a: [\n\t]\n", { a: [] }],
			["-\t[1]\n", [[1]]],
		]);
	});
});

describe("a tab in front of content that needs no indentation", () => {
	it("is separation", () => {
		reads([
			["[\n\t1\n]\n", [1]],
			['{\n\t"a": 1,\n\t"b": [\n\t\t2\n\t]\n}\n', { a: 1, b: [2] }],
			["--- [x,\n\ty]\n", ["x", "y"]],
			["[x\n\ty]\n", ["x y"]],
			["[x\n\t&y]\n", ["x &y"]],
			[' "x\n\ty"\n', "x y"],
			['--- "x\n\ty"\n', "x y"],
			['["x\n\ty"]\n', ["x y"]],
			["a: [\n \t1,\n\t# c\n\t]\n", { a: [1] }],
			["a: 1\n\t# c\nb: 1\n", { a: 1, b: 1 }],
			["a:\n\t# c\n  b: 1\n", { a: { b: 1 } }],
			["- 1\n\t# c\n- 2\n", [1, 2]],
			["k:\n  a: 1\n  \t# c\n  b: 2\n", { k: { a: 1, b: 2 } }],
		]);
		refused([
			"- [\n\t1]\n",
			"a: [\n\t1\n\t]\n",
			'a: "x\n\ty"\n',
			'- ["x\n\ty"]\n',
			"a:\n\tb: 1\n",
			"a: |\n x\n\t# c\nb: 1\n",
			"a: |\n\t# c\nb: 1\n",
			"a: x\n\t# c\n y\n",
		]);
	});
});

describe("a colon with nothing around it below a list", () => {
	it("is refused left of the entry", () => {
		refused(["- - :\n :\n", "- - - :\n   :\n", "- - a\n :\n", "- - ? a\n :\n", "- - ?\n ?\n"]);
		reads([["- - :\n- :\n", [[{ "": null }], { "": null }]]]);
	});
});

describe("a comment left of the list it stands in", () => {
	it("ends neither the list nor the mapping around it", () => {
		reads([
			["r:\n  a:\n  - x\n  c:\n  - x\n# c\n  - y\n  d: 1\n", { r: { a: ["x"], c: ["x", "y"], d: 1 } }],
			["r:\n  a:\n  - x\n  c:\n  - x\n # c\n\n  - y\n", { r: { a: ["x"], c: ["x", "y"] } }],
			["- a:\n  - x\n  c:\n  - x\n# c\n  - y\n", [{ a: ["x"], c: ["x", "y"] }]],
			["r:\n  ? a\n  :\n  - x\n# c\n  - y\n", { r: { a: ["x", "y"] } }],
			["r:\n  a:\n  - x\n  c:\n  - k: 1\n# c\n    l: 2\n# c\n  - y\n", { r: { a: ["x"], c: [{ k: 1, l: 2 }, "y"] } }],
		]);
	});
});

describe("a blank line inside a scalar", () => {
	it("has no tab short of the scalar's indentation", () => {
		refused([
			"a: 'x\n\t\n y'\n",
			'a: "x\n\t\n y"\n',
			"a: x\n\t\n y\n",
			"- x\n\t\n y\n",
			"k:\n  a: x\n \t\n   y\n",
			"k:\n  a: 'x\n  \t\n   y'\n",
			'- ["x\n\t\n y"]\n',
			"? 'x\n\t\n y'\n",
		]);
		reads([
			["a: x\n \t\n y\n", { a: "x\ny" }],
			["a: 'x\n \t\n y'\n", { a: "x\ny" }],
			["k:\n  a: 'x\n\n \n   y'\n", { k: { a: "x\n\ny" } }],
			["'x\n\t\n y'\n", "x\ny"],
			["x\n\t\ny\n", "x\ny"],
			["a: x\n\t\nb: 1\n", { a: "x", b: 1 }],
			["- [x,\n\t\n y]\n", [["x", "y"]]],
		]);
	});
});

describe("a comment below the last entry of a mapping", () => {
	// The column of the mapping is where its first entry opens, at a `?` or a property as well as at a key.
	it("belongs to the mapping when it stands at the column of its entries", () => {
		const rows: ReadonlyArray<readonly [string, string]> = [
			["?\n: 1\n# c\n", ": 1\n# c\n"],
			["? a\n: 1\n# c\n", "a: 1\n# c\n"],
			["? - a\n: 1\n# c\n", "? - a\n: 1\n# c\n"],
			["&x a: 1\n# c\n", "&x a: 1\n# c\n"],
			["!!str a: 1\n# c\n", "!!str a: 1\n# c\n"],
			["k:\n  ? a\n  : 1\n  # c\nb: 1\n", "k:\n  a: 1\n  # c\nb: 1\n"],
			["k:\n  &x a: 1\n  # c\nb: 1\n", "k:\n  &x a: 1\n  # c\nb: 1\n"],
			["k:\n  ? a\n  : 1\n# c\nb: 1\n", "k:\n  a: 1\n# c\nb: 1\n"],
		];
		for (const [text, written] of rows) assert.strictEqual(YamlFormat.formatToString(text), written, text);
	});
});

describe("an empty key with a property that opens a mapping on the line of an indicator", () => {
	// The entry opens at the property, so a line deeper than that is the value's.
	it("takes a value on the lines below it", () => {
		reads([
			["- &x :\n    !t b\n", [{ "": "b" }]],
			["- &x : b\n    c\n", [{ "": "b c" }]],
			['- &x : "b\n    c"\n', [{ "": "b c" }]],
			["- &x : [b,\n    c]\n", [{ "": ["b", "c"] }]],
			["- &x !!null : b\n   c\n", [{ "": "b c" }]],
			["- !t :\n   &e\n", [{ "": null }]],
			["? a\n: &x : b\n    c\n", { a: { "": "b c" } }],
		]);
		assert.isTrue(Result.isSuccess(YamlDocument.parseResult("? &x : b\n    c\n: 1\n")));
	});

	it("refuses a line that is not deeper than the property", () => {
		refused(["- &x : b\n  c\n", '- &x : "b\n  c"\n', "- &x : [b,\n  c]\n"]);
	});
});

describe("a list at the column of its question mark", () => {
	// A list may stand at the column of its indicator (YAML 1.2.2 productions 189 and 201), below any other list there.
	it("is the key behind an entry that holds a list at that column", () => {
		const rows: ReadonlyArray<readonly [text: string, entries: ReadonlyArray<readonly [unknown, unknown]>]> = [
			[
				"k:\n- 1\n?\n- 2\n: 3\n",
				[
					["k", [1]],
					[[2], 3],
				],
			],
			[
				"k:\n- 1\n? &x !!seq\n- 2\n- 3\n: 4\nb: 5\n",
				[
					["k", [1]],
					[[2, 3], 4],
					["b", 5],
				],
			],
			[
				"k:\n- 1\n? # c\n\n- 2\n:\n- 3\n?\n- 4\n",
				[
					["k", [1]],
					[[2], [3]],
					[[4], undefined],
				],
			],
			[
				"? &y\n- 1\n? &x\n- 2\n",
				[
					[[1], undefined],
					[[2], undefined],
				],
			],
			[
				":\n-\n?\n-",
				[
					[null, [null]],
					[[null], undefined],
				],
			],
			[
				"k:\n- 1\n?\n- a: 1\n  b: 2\n- - 3\n: 4\n",
				[
					["k", [1]],
					[[{ a: 1, b: 2 }, [3]], 4],
				],
			],
		];
		for (const [text, pairs] of rows) {
			const { contents } = Result.getOrThrow(YamlDocument.parseResult(text));
			assert.deepStrictEqual(entries(contents), pairs, JSON.stringify(text));
		}
	});

	it("is the key in a mapping inside another collection as well", () => {
		const nested = (text: string): unknown => {
			const { contents } = Result.getOrThrow(YamlDocument.parseResult(text));
			if (contents instanceof YamlNode.YamlSeq) return contents.items[0];
			return contents instanceof YamlNode.YamlMap ? (contents.items[0]?.value ?? contents.items[0]?.key) : undefined;
		};
		for (const text of [
			"- k:\n  - 1\n  ?\n  - 2\n  : 3\n",
			"- ? j\n  : 0\n  k:\n  - 1\n  ? &x\n  - 2\n  : 3\n",
			"a:\n  k:\n  - 1\n  ? !!seq\n  # c\n  - 2\n  : 3\nb: 1\n",
			"? k:\n  - 1\n  ?\n  - 2\n  : 3\n",
		]) {
			const pairs = entries(nested(text));
			assert.deepStrictEqual(
				pairs.slice(-2),
				[
					["k", [1]],
					[[2], 3],
				],
				JSON.stringify(text),
			);
		}
	});

	it("is refused behind a key, on its line and left of it", () => {
		for (const text of [
			"k:\n- 1\n? a\n- 2\n",
			"k:\n- 1\n? &x a\n- 2\n",
			"k:\n- 1\n? - 1\n- 2\n",
			"k:\n- 1\n? &x - 2\n",
			"  k:\n  - 1\n  ?\n- 2\n",
			"- k:\n  - 1\n  ? a\n  - 2\n",
		]) {
			assert.isTrue(Result.isFailure(YamlDocument.parseResult(text)), JSON.stringify(text));
		}
	});
});

describe("a document end marker with no document in front of it", () => {
	// A document has a `---` or content of its own (YAML 1.2.2 productions 207 to 211), so the marker ends nothing there.
	const all = (text: string): unknown => {
		const read = Yaml.parseAllResult(text);
		return Result.isSuccess(read) ? read.success : read;
	};

	it("makes no document", () => {
		const rows: ReadonlyArray<readonly [text: string, values: ReadonlyArray<unknown>]> = [
			["...\n...\n---\n...\n", [null]],
			["...\n---\na\n", ["a"]],
			["...\na: 1\n", [{ a: 1 }]],
			["# c\n...\n\n...\n- a\n", [["a"]]],
			["...\n%YAML 1.2\n---\na\n...\nb\n", ["a", "b"]],
			["\ufeff...\n\ufeffa\n", ["a"]],
			["...\n---\n---\n", [null, null]],
			["...\n", [null]],
			["...\n# c\n...\n", [null]],
			["", [null]],
		];
		for (const [text, values] of rows) {
			assert.deepStrictEqual(all(text), values, JSON.stringify(text));
			if (values.length === 1) assert.deepStrictEqual(Yaml.parseResult(text), Result.succeed(values[0]), text);
		}
		refused(["... a\n", "... # c\n}\n", "...\n%YAML 1.2\na\n"]);
	});

	it("is not where a second document starts", () => {
		const read = Yaml.parseResult("a\n...\n...\n# c\nb: 1\n");
		assert.isTrue(Result.isFailure(read));
		if (Result.isFailure(read)) assert.strictEqual(read.failure.diagnostics[0]?.offset, 14);
	});

	it("leaves the comments around it to the next document", () => {
		const rows: ReadonlyArray<readonly [string, string]> = [
			["# b\n...\n# c\na: 1\n", "# b\n# c\na: 1\n"],
			["...\n# c\n---\na: 1\n", "# c\n---\na: 1\n"],
			["...\n---\na: 1\n...\n# c\n", "---\na: 1\n...\n# c\n"],
			["a\n...\n...\n# c\nb: 1\n", "a\n...\n# c\nb: 1\n"],
			["...\n# c\n", "...\n# c\n"],
		];
		for (const [text, written] of rows) assert.strictEqual(YamlFormat.formatToString(text), written, text);
	});
});

describe("the entries of a block mapping", () => {
	it("stand at one column", () => {
		refused([
			"- :\n -\n",
			"- a:\n - b\n",
			"a: 'x'\n ? b\n",
			"a: [x]\n ? b\n",
			"a: [x]\n  : b\n",
			" a: [x]\n: b\n",
			"  ? a\n  : [x]\n ? b\n",
			"- a: 'x'\n   : b\n",
		]);
		for (const text of ["? - :\n ?\n", "? [a]\n : 1\n", "? - a: 1\n ? b\n"]) {
			assert.isTrue(Result.isFailure(YamlDocument.parseResult(text)), JSON.stringify(text));
		}
		reads([
			["- a:\n  - b\n  c: 1\n", [{ a: ["b"], c: 1 }]],
			["- ? a\n  : 1\n  b: 2\n  : 3\n", [{ a: 1, b: 2, "": 3 }]],
			["- &x a: 1\n  &y b: 2\n", [{ a: 1, b: 2 }]],
		]);
	});
});

describe("a list on the line of a colon", () => {
	it("needs a question mark in front of the colon", () => {
		refused([": -\n", ": - a\n", "a: 1\n: -\n", "a: -\n", "[k]: -\n", "- : -\n", "? a\n: 1\n: -\n"]);
		reads([
			["? a\n: -\n", { a: [null] }],
			["?\n: -\n", { "": [null] }],
			[":\n-\n", { "": [null] }],
			["? a\n: - - b\n", { a: [["b"]] }],
		]);
	});
});

describe("the lines of a flow collection in a mapping", () => {
	it("are deeper than the entry it stands in", () => {
		for (const text of [
			"? [a,\nb]\n",
			"? {a: 1,\nb: 2}\n",
			"- ? [a,\n  b]\n",
			"? [k]\n: [x,\ny]\n",
			"? [k]\n: 'x\ny'\n",
			": [x,\ny]\n",
			": 'x\ny'\n",
			"[k]: [x,\ny]\n",
			"[k]: 'x\ny'\n",
			"- [k]: 'x\n  y'\n",
			"a: &a 1\n*a : [x,\ny]\n",
			"? a\n: - [x,\n  y]\n",
		]) {
			assert.isTrue(Result.isFailure(YamlDocument.parseResult(text)), JSON.stringify(text));
		}
		for (const text of [
			"? [a,\n b]\n",
			"[k]: [x,\n y]\n",
			"- ? [a,\n   b\n  ]\n",
			"- [k]: 'x\n   y'\n",
			"a: 1\n? [b]\n: 'x\n y'\n",
		]) {
			assert.isTrue(Result.isSuccess(YamlDocument.parseResult(text)), JSON.stringify(text));
		}
	});
});

describe("the lines of a list entry", () => {
	it("are deeper than its dash", () => {
		refused([
			"- 'a\nb'\n",
			'- "a\n\nb"\n',
			"- - 'a\n  b'\n",
			"-\n 'a\nb'\n",
			"a:\n - 'x\n y'\n",
			"- - [x,\n  b]\n",
			"- - {x: 1,\n b: 2}\n",
			"-\n[b]\n",
			"-\n{b: 1}\n",
			"- -\n  [b]\n",
			"? -\n  'b'\n",
		]);
		for (const text of ["? -\n {}\n", "? -\n  {}\n", "- - [x,\n  b]: 1\n"]) {
			assert.isTrue(Result.isFailure(YamlDocument.parseResult(text)), text);
		}
		reads([
			["- 'a\n b'\n", ["a b"]],
			["- - 'a\n   b'\n", [["a b"]]],
			["- - [x,\n   b\n  ]\n", [[["x", "b"]]]],
			["a:\n- 'x\n y'\n- [x,\n y]\n", { a: ["x y", ["x", "y"]] }],
			["-\n [b]\n", [["b"]]],
			["- a: 'x\n   y'\n", [{ a: "x y" }]],
		]);
	});
});

describe("a key without a colon on its line", () => {
	it("is no key, and at the column of the keys no value either", () => {
		refused([
			"a:\nb\n",
			'a:\n"b"\n',
			"a:\n[b]\n",
			"a:\n|\n x\n",
			"a: &x\nb\n",
			"a:\n&x b\n",
			"a:\nb\nc: 1\n",
			"k:\n  a:\n  b\n",
			"- a:\n  b\n",
			"? a\n:\nb\n",
			"a: 1\nb\n",
			'a: 1\n"b"\nc: 2\n',
			"a: &x 1\n*x\n",
			'- a: 1\n  "b"\n',
		]);
	});

	it("does not take the colon of a line below", () => {
		refused([
			"x\n:\n",
			"x\n: 1\n",
			'"x"\n: 1\n',
			"&x x\n: 1\n",
			"|\n x\n: 1\n",
			"a:\nb\n  :\n",
			"a: x\n  : y\n",
			"a:\n  x\n  : y\n",
			"- x\n  : y\n",
			"a: 1\nx\n: 1\n",
		]);
	});

	it("differs from a value that is deeper, and from a list", () => {
		reads([
			["a:\n b\n", { a: "b" }],
			["a:\n- b\nc:\n  - d\n", { a: ["b"], c: ["d"] }],
			["- a:\n   b\n- &x c:\n   d\n", [{ a: "b" }, { c: "d" }]],
			["? a\n:\n b\n? c\n:\n- d\n", { a: "b", c: ["d"] }],
			["? a\n? b\n", { a: null, b: null }],
			["&x\n: 1\n", { "": 1 }],
			["a: x\n: y\n", { a: "x", "": "y" }],
			["a:\nb: 1\n", { a: null, b: 1 }],
		]);
	});
});

describe("a line that starts with a percent sign", () => {
	it("is no directive behind the content of a document or its start", () => {
		refused([
			"a: 1\n%b: 2\n",
			"a:\n%b\n",
			"a:\n  b\n%c\n",
			"a: 1\n%\nb: 2\n",
			"k:\n  a: 1\n%b: 2\n",
			"a:\n- 1\n%b\n",
			"a: |\n  x\n%b\n",
			"? a\n%b\n",
			"- a\n%b\n",
			"---\n%b\n",
			"---\na: 1\n%b: 2\n",
			"--- &x\n%b\n",
			"a: 1\n%YAML 1.2\n---\nb\n",
		]);
	});

	it("belongs to a scalar of several lines, and to a directive in front of a document", () => {
		reads([
			["a\n%b\n", "a %b"],
			["--- a\n%b\n", "a %b"],
			["'a\n%b'\n", "a %b"],
			["--- |\n%b\n", "%b\n"],
			["%YAML 1.2\n---\na: 1\n", { a: 1 }],
			["# c\n%YAML 1.2\n# d\n---\na: 1\n", { a: 1 }],
		]);
	});
});

describe("the header of a block scalar", () => {
	it("holds no text", () => {
		refused([
			"|x\n",
			">x\n",
			"a: |x\n",
			"- >x\n",
			"&k |x\n",
			"? |x\n",
			"|a: 1\n",
			"a: |x\n  y\n",
			"--- |x\n",
			"a:\n  >x: 1\n",
		]);
	});

	it("is not looked for inside a scalar", () => {
		reads([
			["a |x\n", "a |x"],
			["a\n|x\n", "a |x"],
			["a: b\n  >x\n", { a: "b >x" }],
			["a|: 1\n", { "a|": 1 }],
		]);
	});
});

describe("the first character of a plain scalar", () => {
	it("cannot be an indicator that has another meaning or is reserved", () => {
		refused([
			"@a\n",
			"a: `b\n",
			"- @a\n",
			"? @a\n",
			"@a: 1\n",
			"&x @a\n",
			" %a\n",
			"a: %b\n",
			"[%a]\n",
			"[ | ]\n",
			"[ >x ]\n",
			"{ |a: 1}\n",
			"{a: |}\n",
			"[- a]\n",
			"[a, -]\n",
			"[-\n\n?]\n",
		]);
	});

	it("may be any other, and an indicator may follow it", () => {
		reads([
			["a@b: c%\n", { "a@b": "c%" }],
			["a\n @b %c\n |d\n", "a @b %c |d"],
			["[a\n %b, c |d]\n", ["a %b", "c |d"]],
			["{-: 1, -a: 2, ?b: 3, :c: 4}\n", { "-": 1, "-a": 2, "?b": 3, ":c": 4 }],
			["-a: ->\n", { "-a": "->" }],
		]);
	});
});

describe("a tab in front of a block collection", () => {
	it("does not indent it", () => {
		refused([
			"\ta: 1\n",
			"\t- a\n",
			"\t? a\n",
			"\t: a\n",
			" \ta: 1\n",
			"# c\n\ta: 1\n",
			"---\n\t- a\n",
			"a:\n \tb: 1\n",
			"a:\n  \t&x b: 1\n",
			"a:\n \t- b\n",
			"-\n \t- a\n",
			"-\n \t'a': 1\n",
			"a:\n \t? b\n",
			"a:\n \t: b\n",
		]);
		assert.isTrue(Result.isFailure(YamlDocument.parseResult("a:\n \t[b]: 1\n")));
	});

	it("separates a scalar, a flow collection and a comment", () => {
		reads([
			["\ta\n\tb\n", "a b"],
			["\t[a]\n", ["a"]],
			["\t# c\na: 1\n", { a: 1 }],
			["a:\n \tb\n", { a: "b" }],
			["a:\n \t{b: 1}\n", { a: { b: 1 } }],
			["a: 1\n \t\nb: 2\n", { a: 1, b: 2 }],
			["-\n \t'a'\n", ["a"]],
		]);
	});
});

describe("a tab behind an indicator", () => {
	it("separates the indicator from a flow node or a block scalar", () => {
		reads([
			["? \t1\n", { 1: null }],
			["?\t1\n", { 1: null }],
			[": \t[a]\n", { "": ["a"] }],
			["a: 1\n: \tb\n", { a: 1, "": "b" }],
			["? \t\"a\"\n:\t'b'\n", { a: "b" }],
			["? a\n: \t|\n  b\n", { a: "b\n" }],
			["? a\n: \t&x b\nc: *x\n", { a: "b", c: "b" }],
			["? a\n: \t# c\n  b\n", { a: "b" }],
			["- \t1\n", [1]],
			["-\t[a]\n-\t'b'\n-\t|\n c\n", [["a"], "b", "c\n"]],
			["-\t\n  a: 1\n-\t# c\n  a: 1\n", [{ a: 1 }, { a: 1 }]],
			["-\t&x\n  a: 1\n- !!seq\t\n  - 1\n", [{ a: 1 }, [1]]],
		]);
	});

	it("cannot indent a collection on the line of the indicator", () => {
		refused([
			"? \t- 1\n",
			"? \ta: 1\n",
			"? \t? a\n",
			"? \t[a]: 1\n",
			"? a\n: \tb: c\n",
			"? a\n: \t&x b: c\n",
			"? a\n: \t'b' : c\n",
			"? a\n: \t- b\n",
			": \t: a\n",
			"- \t- 1\n",
			"- \t? a\n",
			"-\ta: 1\n",
			"- \ta: 1\n",
			"- -\ta: 1\n",
			"-\t'a' : 1\n",
			"-\t&x a: 1\n",
			"-\t: 1\n",
			"-\t[a]: 1\n",
		]);
	});
});

describe("an entry whose question mark has no key behind it", () => {
	it("keeps its value apart from the entry above", () => {
		reads([
			["? x\n?\n: 1\n", { x: null, "": 1 }],
			["? x\n?\n  # c\n: 1\n", { x: null, "": 1 }],
			["x: 1\n?\n: 2\n", { x: 1, "": 2 }],
			["? x\n?\n:\n", { x: null, "": null }],
			["- ? x\n  ?\n  : [1]\n", [{ x: null, "": [1] }]],
			["?\n: - a\n", { "": ["a"] }],
		]);
	});
});

describe("an entry with an empty key", () => {
	it("may follow a value that is a list or a mapping", () => {
		reads([
			["a:\n- b\n:\n", { a: ["b"], "": null }],
			["a:\n- b\n: 1\nc: 2\n", { a: ["b"], "": 1, c: 2 }],
			["a:\n  - b\n:\n- c\n", { a: ["b"], "": ["c"] }],
			["a:\n  k: 1\n: 2\n", { a: { k: 1 }, "": 2 }],
			["? a\n:\n- b\n:\n", { a: ["b"], "": null }],
			["k:\n  a:\n  - b\n  : 1\n", { k: { a: ["b"], "": 1 } }],
			["- a:\n  - b\n  : 1\n", [{ a: ["b"], "": 1 }]],
			["a:\n  'b\n  c'\n: 1\n", { a: "b c", "": 1 }],
			["a:\n  |\n  x\n: 1\n", { a: "x\n", "": 1 }],
			["a:\n- b\n?\n", { a: ["b"], "": null }],
		]);
	});

	it("is not made by the colon of a key of several lines", () => {
		refused(["a:\n'b\n c': 1\n", "a:\n[b,\n c]: 1\n", "a:\n  'b\n  c': 1\n", ": a\n'b\n c': 1\n"]);
	});
});

describe("a plain scalar of several lines", () => {
	it("goes on through an indicator line that an entry with an empty key follows", () => {
		reads([
			["a: b\n -\n:", { a: "b -", "": null }],
			["0: e\n > r\n:", { "0": "e > r", "": null }],
			["- c: r\n   > r\n  :", [{ c: "r > r", "": null }]],
			["a: b\n |\n: 1\n", { a: "b |", "": 1 }],
			["a: b\n ,\n: 1\n", { a: "b ,", "": 1 }],
			["a: b\n *x\n: 1\n", { a: "b *x", "": 1 }],
			["a: b\n &x\n: 1\n", { a: "b &x", "": 1 }],
			["a: b\n !x\n: 1\n", { a: "b !x", "": 1 }],
			["a: b\n {}\n: 1\n", { a: "b {}", "": 1 }],
			["a: b\n # c\n: 1\n", { a: "b", "": 1 }],
		]);
	});

	it("goes on to the last line above an entry with an empty key", () => {
		reads([
			["k: a\n  b\n: 1\n", { k: "a b", "": 1 }],
			["k: a\n  b\n  c\n: 1\n", { k: "a b c", "": 1 }],
			["k: a\n  b\n\n# c\n: 1\n", { k: "a b", "": 1 }],
			["k: a\r\n  b\r\n: 1\r\n", { k: "a b", "": 1 }],
			["- k: a\n    b\n  : 1\n", [{ k: "a b", "": 1 }]],
			["? k\n: a\n  b\n: 1\n", { k: "a b", "": 1 }],
		]);
	});

	it("ends, as an explicit key, before the next key at the column of the indicator", () => {
		reads([
			["? a\n  b\nc: 1\n", { "a b": null, c: 1 }],
			["? a\n\n  b\nc: 1\nd: 2\n", { "a\nb": null, c: 1, d: 2 }],
			["?\n  a\n  b\nc: 1\n", { "a b": null, c: 1 }],
			["k:\n  ? a\n    b\n  c: 1\n", { k: { "a b": null, c: 1 } }],
			["- ? a\n    b\n  c: 1\n", [{ "a b": null, c: 1 }]],
			["? a\n  b\n: 1\nc: 2\n", { "a b": 1, c: 2 }],
		]);
	});

	it("goes on in a list whose next entry is a mapping", () => {
		reads([
			["- a\n  b\n- c: 1\n", ["a b", { c: 1 }]],
			["- a\n  b\n  d\n- : 1\n", ["a b d", { "": 1 }]],
			["- a\n  b\n- ? c\n", ["a b", { c: null }]],
			["- a\n  b\n- &x : 1\n", ["a b", { "": 1 }]],
			["k:\n  - a\n    b\n  - c: 1\n    d: 2\n", { k: ["a b", { c: 1, d: 2 }] }],
			["- a\r\n  b\r\n- c: 1\r\n", ["a b", { c: 1 }]],
		]);
	});

	it("keeps its blank lines as an explicit key, as it does elsewhere", () => {
		reads([
			["? a\n\n  b\n: 1\n", { "a\nb": 1 }],
			["? a\n  \n\n  b\n  c\n: 1\n", { "a\n\nb c": 1 }],
			["? a\r\n\r\n  b\r\n: 1\r\n", { "a\nb": 1 }],
			["{? a\n\n  b\n: 1}", { "a\nb": 1 }],
			["{a\n\n  b: 1}", { "a\nb": 1 }],
			["? a\n  b\n: 1\n", { "a b": 1 }],
		]);
	});

	it("ends at a value indicator on its next line that the collection's end or a comma follows", () => {
		reads([
			["{a\n:}", { a: null }],
			["{a b\n  :,}", { "a b": null }],
			["{a\n: 2}", { a: 2 }],
			["{a\n:[b]}", { a: ["b"] }],
			["[a\n:b]", ["a :b"]],
		]);
	});

	it("goes on through a line that starts with an indicator", () => {
		for (const line of [
			"| y",
			"> y",
			"- y",
			"? y",
			"& y",
			"&y",
			"*y",
			"!y",
			"[y",
			"{y}",
			"]",
			", y",
			"'y'",
			"'y' z",
			'"y',
			"%y",
			"@y",
			"`y",
			":y",
			"|",
			"---",
		]) {
			reads([
				[`a: x\n  ${line}\n`, { a: `x ${line}` }],
				[`a: x\n  ${line}\n  z\nb: 1\n`, { a: `x ${line} z`, b: 1 }],
				[`- x\n  ${line}\n- 1\n`, [`x ${line}`, 1]],
				[`? x\n  ${line}\n: 1\n`, { [`x ${line}`]: 1 }],
			]);
		}
		reads([
			["x\n| y\n", "x | y"],
			["x\n- y\n", "x - y"],
			["x\n%y\n", "x %y"],
			["a: x\n\n  | y\n", { a: "x\n| y" }],
			["- - x\n  - y\n", [["x", "y"]]],
			["a:\n  - x\n  - y\n", { a: ["x", "y"] }],
		]);
	});

	it("goes on through such a line inside a flow collection", () => {
		for (const line of ["| y", "- y", "? y", "&y", "*y", "!y", "'y'", '"y', "%y"]) {
			reads([
				[`[x\n ${line}]`, [`x ${line}`]],
				[`{a: x\n ${line}}`, { a: `x ${line}` }],
				[`{a: x\n ${line}, b: 1}`, { a: `x ${line}`, b: 1 }],
			]);
		}
		reads([["{a: x\n  y, b: 1}", { a: "x y", b: 1 }]]);
	});

	it("ends at a comment, and at a key", () => {
		refused([
			"a: x\n  # c\n  | y\n",
			"a: x\n  - y: 1\n",
			"a: x\n  | y: 1\n",
			"{a: x\n b: 1}",
			"{a: b: c}",
			"{a: x # c\n | y}",
		]);
		reads([["a\n - #b\n", "a -"]]);
	});

	it("ends at an entry of the collection around it, so an empty block scalar follows there", () => {
		reads([
			["k: v\n  - |\n \t\nz: 1\n", { k: "v - |", z: 1 }],
			["k: v\n  - |\n\nz: 1\n", { k: "v - |", z: 1 }],
			["k: v\n  |\n \t\nz: 1\n", { k: "v |", z: 1 }],
			["k: v\nl: |\n\nz: 1\n", { k: "v", l: "", z: 1 }],
		]);
	});
});

describe("the comma of a flow mapping", () => {
	it("ends a plain value, with a space before it or without", () => {
		reads([
			["{a: b , c}", { a: "b", c: null }],
			["{a: b, c}", { a: "b", c: null }],
			["{a , c}", { a: null, c: null }],
			["{a b , c}", { "a b": null, c: null }],
			["{a: b , c , d}", { a: "b", c: null, d: null }],
			["{a: b\n , c}", { a: "b", c: null }],
			["{a:\n b, c}", { a: "b", c: null }],
			["{a: x\n y , c}", { a: "x y", c: null }],
			["{a: b , c: d}", { a: "b", c: "d" }],
			["{a: x\n y, : 1}", { a: "x y", "": 1 }],
			["{a: 'b' , c}", { a: "b", c: null }],
			["[a: b , c]", [{ a: "b" }, "c"]],
			["[a , c]", ["a", "c"]],
		]);
	});
});

describe("an entry of a flow mapping with an empty key or value", () => {
	it("is bounded by its commas, not by its lines", () => {
		reads([
			["{a:\n 1, : 3}", { a: 1, "": 3 }],
			["{a:\n 1,\n : 3}", { a: 1, "": 3 }],
			["{a:\n 1\n , : 3}", { a: 1, "": 3 }],
			["{a:\n [1], : 3}", { a: [1], "": 3 }],
			["{a: 1, : 3}", { a: 1, "": 3 }],
			["{? a :\n 1, : 3}", { a: 1, "": 3 }],
			["{a:\n , : 3}", { a: null, "": 3 }],
			["{ : \n b, c: 2}", { "": "b", c: 2 }],
			["{a, : 1}", { a: null, "": 1 }],
			["{? , b}", { "": null, b: null }],
			["{?, b: 1}", { "": null, b: 1 }],
			["{?}", { "": null }],
			['{"a"\n: 1}', { a: 1 }],
		]);
		refused(["{ : \n 1, : 2}", "{a:\n b: 1}", "{ : 1, : 2}"]);
	});
});

describe("a comment inside a flow collection", () => {
	it("may stand left of the entries, at any column", () => {
		reads([
			["a: [1,\n# c\n  2]\n", { a: [1, 2] }],
			["a: {b: 1,\n# c\n  c: 2}\n", { a: { b: 1, c: 2 } }],
			["k:\n  a: [1,\n # c\n    2]\n", { k: { a: [1, 2] } }],
			["- [1,\n# c\n  2]\n", [[1, 2]]],
			["a: [1,\n#c\n]\n", { a: [1] }],
			["a: [1\n# c\n  , [2,\n# d\n  3]]\n", { a: [1, [2, 3]] }],
			["a: [1,\r\n# c\r\n  2]\r\n", { a: [1, 2] }],
		]);
	});

	it("leaves an entry refused there, and a quoted line that looks like a comment", () => {
		refused(["a: [1,\n2]\n", "a: [1,\n# c\n2]\n", 'a: ["x\n# c\n  y"]\n', "a: [[1, 'x\n# c\n  y']]\n"]);
	});
});

describe("two entries of a flow collection", () => {
	it("need a comma between them", () => {
		refused([
			'["a" b]',
			'["a"\n b]',
			"[[1] b]",
			"[[1]\n [2]]",
			"[{a: 1} {b: 2}]",
			"[a\n # c\n b]",
			"[a\n # c\n b: 1]",
			'{"a" "b"}',
			'{"a"\n b: 1}',
			"{a\n # c\n b: 1}",
			"{[1] a}",
			'{"a" ? b}',
			'["x" &b]',
			'["x" !t y]',
		]);
		reads([
			['["a", b]', ["a", "b"]],
			['{"a" # c\n : 1}', { a: 1 }],
			["[a\n b]", ["a b"]],
			["{a\n b: 1}", { "a b": 1 }],
			["{? a : 1}", { a: 1 }],
			['[&a !!str "x", !!str &b y]', ["x", "y"]],
			["[a # c\n , b]", ["a", "b"]],
		]);
	});
});

describe("a document marker inside a flow collection", () => {
	it("is refused", () => {
		refused(["[a\n---\n]", "[a,\n...\n]", "{a: 1\n---\n}", "{a: 1\n...\n, b: 2}", "[\n---\n]", "[\n--- ,\n...\n]"]);
		reads([
			["[a\n ---\n]", ["a ---"]],
			["[---a]", ["---a"]],
		]);
	});
});

describe("an explicit key in a flow list", () => {
	it("is a mapping of that key, with a value or without", () => {
		reads([
			["[? a]", [{ a: null }]],
			["[? a, b]", [{ a: null }, "b"]],
			["[? a\n b]", [{ "a b": null }]],
			["[?]", [{ "": null }]],
			["[? , b]", [{ "": null }, "b"]],
			["[? a : 1]", [{ a: 1 }]],
			["[? a # c\n]", [{ a: null }]],
			["[:, b]", [{ "": null }, "b"]],
		]);
	});
});

describe("a tag with a named handle", () => {
	it("needs the handle declared in its own document, the first one too", () => {
		refused([
			"!a!b c",
			"--- !a!b c",
			"k: !a!b c",
			"[!a!b c]",
			"a: 1\n--- !a!b c",
			"%TAG !a! x\n--- !a!b c\n--- !a!b c",
		]);
		reads([
			["%TAG !a! x\n--- !a!b c", "c"],
			["!b c", "c"],
			["!<!a!b> c", "c"],
		]);
	});
});

describe("a tagged scalar", () => {
	const NBSP = "\u00a0";

	it("takes the type of its tag when the whole text has the form of it", () => {
		reads([
			["v: !!int 7", { v: 7 }],
			["v: !!int -7", { v: -7 }],
			["v: !!int 0o7", { v: 7 }],
			["v: !!int 0x1f", { v: 31 }],
			['v: !!int "7"', { v: 7 }],
			["v: !!float 1.", { v: 1 }],
			["v: !!float -.5e1", { v: -5 }],
			["v: !!null ~", { v: null }],
			['v: !!null ""', { v: null }],
			["v: !!null", { v: null }],
			["v: !!bool True", { v: true }],
			["v: !int 7x", { v: "7x" }],
			["%TAG !! x:\n---\nv: !!int 7x", { v: "7x" }],
			[`v: !!str 7${NBSP}`, { v: `7${NBSP}` }],
		]);
		// `yaml` 2.9.1 keeps the text "7" here; YAML 1.2 makes every integer a float too.
		reads([["v: !!float 7", { v: 7 }]]);
	});

	it("has no plain value when its text has another form, and a document keeps the text", () => {
		for (const [scalar, text] of [
			[`!!int ${NBSP}7`, `${NBSP}7`],
			[`!!int 7${NBSP}`, `7${NBSP}`],
			["!!int 7x", "7x"],
			["!!int 7.5", "7.5"],
			["!!int 1e3", "1e3"],
			['!!int " 7"', " 7"],
			["!!int", ""],
			["!<tag:yaml.org,2002:int> 7x", "7x"],
			[`!!float ${NBSP}7`, `${NBSP}7`],
			["!!float 7x", "7x"],
			["!!float 0x10", "0x10"],
			[`!!null ${NBSP}7`, `${NBSP}7`],
			["!!null x", "x"],
			[`!!bool ${NBSP}true`, `${NBSP}true`],
			["!!bool yes", "yes"],
		] as const) {
			for (const source of [`v: ${scalar}\n`, `- [${scalar}]\n`, `? ${scalar}\n: 1\n`]) {
				const label = JSON.stringify(source);
				for (const result of [Yaml.parseResult(source), Yaml.parseAllResult(source)]) {
					assert.isTrue(Result.isFailure(result), label);
					if (Result.isFailure(result)) {
						assert.deepStrictEqual(
							result.failure.diagnostics.map(({ code }) => code),
							["InvalidTagValue"],
							label,
						);
					}
				}
				const document = Result.getOrThrow(YamlDocument.parseResult(source));
				assert.deepStrictEqual(
					document.errors.map(({ code }) => code),
					["InvalidTagValue"],
					label,
				);
				assert.include(JSON.stringify(document.toValue()), JSON.stringify(text), label);
				assert.strictEqual(Yaml.equals(source, source), false, label);
			}
			const source = `v: ${scalar}\n`;
			assert.strictEqual(YamlFormat.formatToString(source), source);
		}
	});

	it("names the text the tag does not fit, or the tag of an empty scalar", () => {
		const at = (source: string) => {
			const [error] = Result.getOrThrow(YamlDocument.parseResult(source)).errors;
			return error === undefined ? undefined : source.slice(error.offset, error.offset + error.length);
		};
		assert.strictEqual(at("v: !!int 7x\n"), "7x");
		assert.strictEqual(at("v: !!int\n"), "!!int");
	});

	it("is refused where the tag holds white space other than a space or a tab", () => {
		for (const space of [NBSP, "\u3000", "\u2028", "\ufeff", "\f"]) {
			refused([
				`v: !!str${space}x`,
				`v: !!str${space} x`,
				`v: !!int${space}7`,
				`v: !a${space}b x`,
				`[!a${space}]`,
				`!<a${space}b> x`,
			]);
		}
		reads([[`v: &a${NBSP}b x`, { v: "x" }]]);
	});
});

describe("a line of tabs short of the column of a block scalar", () => {
	it("is refused, whether the scalar has a body or not", () => {
		for (const header of ["|2", ">2", "|2+", "|2-"]) {
			refused([
				`a: ${header}\n\t\nb: 1\n`,
				`a: ${header}\n \t\nb: 1\n`,
				`a: ${header}\n\n\t\nb: 1\n`,
				`a: ${header}\n  x\n\t\nb: 1\n`,
				`- ${header}\n\t\n- 1\n`,
				`k:\n  a: ${header}\n\t\n  b: 1\n`,
			]);
		}
		refused(["a: |\n  x\n\t\nb: 1\n", "a: |2\r\n\t\r\nb: 1\r\n"]);
		refused(["a: |\n  x\n\t\n# c\nb: 1\n", "- |\n x\n\t\n- b\n", "a: |\n  x\n\t\n%b\n", "a: |\n  x\n\t\n---b\n"]);
	});

	// White space alone is a comment line, and any number of those may follow a document (YAML 1.2.2 productions 78 and 211).
	it("stands behind the last scalar of a document", () => {
		const TAILS = [
			"\t\n",
			"\t",
			" \t \n",
			"\t\n\n\t\n",
			"\t\n# c\n  # d\n",
			"\t\n...\n",
			"\t\n\n--- 1\n",
			"\t\n# c\n---",
		];
		const rows: Array<readonly [string, unknown]> = [
			["a: |\n  x\n", { a: "x\n" }],
			["a: >-\n  x\n", { a: "x" }],
			["a: |+\n  x\n\n", { a: "x\n\n" }],
			["a: |2\n", { a: "" }],
			["|\n  x\n", "x\n"],
			["k:\n  - |\n    x\n", { k: ["x\n"] }],
		];
		for (const [text, value] of rows) {
			for (const tail of TAILS) {
				for (const written of [text + tail, (text + tail).replaceAll("\n", "\r\n")]) {
					const read = Yaml.parseAllResult(written);
					assert.deepStrictEqual(Result.isSuccess(read) ? read.success[0] : read, value, JSON.stringify(written));
				}
			}
		}
	});

	it("may hold a comment there, and follow a scalar with no body", () => {
		reads([
			["a: |\n  x\n\t# c\n", { a: "x\n" }],
			["a: >-\n  x\n \t # c\n\t\n\t# d", { a: "x" }],
			["a: |2\n\t# c\n", { a: "" }],
			["a: |\n\t\n", { a: "" }],
			["a: |+\n\n\t\n", { a: "\n" }],
			["- >\n\t", [""]],
			["k:\n  a: |\n \t\n", { k: { a: "" } }],
		]);
		refused(["a: |\n  x\n\t# c\nb: 1\n", "a: |\n\t\nb: 1\n", "a: |\n\t\n  x\n", "a: |\n\t# c\n  x\n"]);
	});

	it("is text at that column or past it", () => {
		reads([
			["a: |2\n  \t\nb: 1\n", { a: "\t\n", b: 1 }],
			["a: |2\n  x\n  \t\nb: 1\n", { a: "x\n\t\n", b: 1 }],
			["a: |\n  x\n \nb: 1\n", { a: "x\n", b: 1 }],
			["a: |\n  x\n# c\n\t\nb: 1\n", { a: "x\n", b: 1 }],
			["- a: |2\n     \n\n  b: 1\n", [{ a: " \n", b: 1 }]],
		]);
	});
});

describe("content after an entry of a block sequence", () => {
	it("is refused where no indicator opens an entry for it", () => {
		refused([
			"- - |\n  foo\n",
			"- - |\n   foo\n  bar\n",
			"- - 1\n  [2]\n",
			"- - q\n - r\n",
			"- - q\n  foo: 1\n",
			"- 'q'\n  foo\n",
			"- 'q' foo\n",
			"- [q]\n  foo\n",
			"- {a: 1}\n  b: 2\n",
			"k:\n  - - 1\n    'x'\n",
		]);
	});

	it("continues a plain scalar, and an indicator opens the next entry", () => {
		reads([
			["- 1\n  foo\n", ["1 foo"]],
			["- - q\n  - r\n", [["q", "r"]]],
			["- - q\n- r\n", [["q"], "r"]],
			["- !!seq\n  - q\n- &x\n  a: 1\n", [["q"], { a: 1 }]],
			["-\n  - |\n    foo\n-\n  b\n", [["foo\n"], "b"]],
		]);
	});
});

describe("an entry left of its block mapping", () => {
	it("is refused", () => {
		refused([
			"- a: x\n b: 1\n",
			"- a: x\n  b: 1\n c: 2\n",
			"- a: x\n\n b: 1\n",
			"-  a: x\n  b: 1\n",
			"- a:\n    x: 1\n b: 1\n",
			"- - a: x\n   b: 1\n",
			"- ? a\n b: 1\n",
			"- ? a\n : 1\n",
			"- a: x\n ? b\n",
			"- &x a: x\n b: 1\n",
			"- !!map\n  a: x\n b: 1\n",
			"- 'a': x\n 'b': 1\n",
			"- a: x\n y\n",
			"- a:\n x\n",
			"- a: x\n [b]\n",
			"k:\n  - a: x\n   b: 1\n",
			"- a: x\r\n b: 1\r\n",
		]);
	});

	it("is read at the column of the first key, or of its properties", () => {
		reads([
			["- a: x\n  b: 1\n", [{ a: "x", b: 1 }]],
			["- &x a: x\n  b: 1\n", [{ a: "x", b: 1 }]],
			["-  a: x\n   b: 1\n", [{ a: "x", b: 1 }]],
			["- ? a\n  : 1\n  b: 2\n", [{ a: 1, b: 2 }]],
			["- a:\n  - 1\n  b: 1\n", [{ a: [1], b: 1 }]],
			["k:\n  - a: x\nb: 1\n", { k: [{ a: "x" }], b: 1 }],
			["- a: x\n # c\n  b: 1\n", [{ a: "x", b: 1 }]],
		]);
	});
});

describe("an entry right of its block mapping", () => {
	it("is refused in a list as it is outside one", () => {
		refused([
			"- a: x\n   b: 1\n",
			"- a: [1]\n   b: 1\n",
			"- a: 'x'\n   b: 1\n",
			"- ? a\n  : 1\n   b: 2\n",
			"- a: x\n\n    b: 1\n",
			"- - a: x\n     b: 1\n",
			"k:\n  - a: x\n     b: 1\n",
			"a: x\n  b: 1\n",
		]);
	});

	it("is the value where the key before it has none", () => {
		reads([
			["- a:\n   b: 1\n", [{ a: { b: 1 } }]],
			["- a: &x\n   b: 1\n", [{ a: { b: 1 } }]],
			["- ? a\n  :\n   b: 1\n", [{ a: { b: 1 } }]],
		]);
	});
});

describe("an alias of a node that holds aliases", () => {
	it("repeats the value the node has where it stands, when an anchor inside has a later twin", () => {
		reads([
			["s: &k foo\nm: &m {*k : 1}\nk2: &k [1]\nuse: *m\n", { s: "foo", m: { foo: 1 }, k2: [1], use: { foo: 1 } }],
			["- &a 1\n- &b [*a]\n- &a 2\n- *b\n- *a\n", [1, [1], 2, [1], 2]],
			["- &a 1\n- &b [*a]\n- &c [*b]\n- &a 2\n- &b 3\n- *c\n", [1, [1], [[1]], 2, 3, [[1]]]],
			["s: &k foo\nm: &m [*k ]\nk2: &k bar\nuse: *m\n", { s: "foo", m: ["foo"], k2: "bar", use: ["foo"] }],
		]);
	});

	it("leaves the anchors inside the node behind it", () => {
		reads([
			["s: &k foo\nm: &m [&k x]\nk: &k bar\nu: *m\nv: *k\n", { s: "foo", m: ["x"], k: "bar", u: ["x"], v: "bar" }],
			["m: &m {&k x: 1}\nk: &k bar\nu: *m\nv: *k\n", { m: { x: 1 }, k: "bar", u: { x: 1 }, v: "bar" }],
		]);
	});

	it("is refused for a collection key where the node stands, and once", () => {
		const result = Yaml.parseResult("s: &k [1]\nm: &m {*k : 1}\nk2: &k foo\nuse: *m\n");
		assert.deepStrictEqual(
			Result.isFailure(result) ? result.failure.diagnostics.map(({ code, line }) => [code, line]) : [],
			[["CollectionKey", 1]],
		);
	});
});

describe("a bracket that closes nothing", () => {
	it("is refused", () => {
		refused([
			"a: 1\n]\nb: 2\n",
			"a: 1\n}\n",
			"a: ]\n",
			"a:\n  }\n",
			"? ]\n: 1\n",
			"a:\n  - ]\n",
			"a:\n  - 1\n  ]\n",
			"- a: 1\n  ]\n",
			"[? }]\n",
			"[}]\n",
			"{]}\n",
			"{: b\nc]}\n",
			"[[1}]\n",
			"a: [1}]\n",
		]);
	});

	it("is text inside a plain scalar of a block", () => {
		reads([
			["a: 1 ]\n", { a: "1 ]" }],
			["a: b\n  ]\n", { a: "b ]" }],
		]);
	});
});

describe("an alias inside the collection it names", () => {
	it("is refused wherever the collection holds it", () => {
		for (const text of [
			"- &x\n  : *x\n",
			"- &x\n  a: *x\n",
			"- &x\n  - *x\n",
			"&x\n: *x\n",
			"&x\na: *x\n",
			"- &x [*x]\n",
			"- &x { a: *x }\n",
		]) {
			const read = Yaml.parseResult(text);
			assert.isTrue(Result.isFailure(read), text);
			if (Result.isFailure(read)) {
				assert.deepStrictEqual(
					read.failure.diagnostics.map(({ code }) => code),
					["UndefinedAlias"],
					text,
				);
			}
		}
	});

	it("is refused where a node above has the same anchor", () => {
		const read = Yaml.parseResult("- &x 1\n- &x [*x]\n");
		assert.isTrue(Result.isFailure(read));
		if (Result.isFailure(read)) assert.strictEqual(read.failure.diagnostics[0]?.code, "AliasCountExceeded");
	});

	it("is read where the anchor is on the key alone", () => {
		assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult("- &x a: *x\n")), [{ a: "a" }]);
		assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult("- &x : *x\n")), [{ "": null }]);
	});
});

describe("a key of several lines between brackets", () => {
	it("is refused where a list holds it with no question mark", () => {
		refused([
			"[a\n b: v]\n",
			"[a\r\n b: v]\n",
			"[a\n\n b: v]\n",
			"[!!str a\n b: v]\n",
			"[1, a\n b: v]\n",
			"x: [a\n  b: v]\n",
			"['a\n b': v]\n",
			'["a\n b": v]\n',
			"[a\n : v]\n",
		]);
	});

	it("is read behind a question mark, and as a key of a mapping", () => {
		reads([
			["[? a\n b: v]\n", [{ "a b": "v" }]],
			["[? a\n\n b\n : v]\n", [{ "a\nb": "v" }]],
			["[? 'a\n b': v]\n", [{ "a b": "v" }]],
			["{a\n b: v}\n", { "a b": "v" }],
			["[{a\n b\n : v}]\n", [{ "a b": "v" }]],
			["{'a\n b': v}\n", { "a b": "v" }],
			["[a\n b, c: v]\n", ["a b", { c: "v" }]],
		]);
	});
});
