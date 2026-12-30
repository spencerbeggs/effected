// Each comment field of a node has one meaning. `comment` stands behind the node, `commentInside` between the brackets
// of a flow collection, and the `comment` of a pair on the line of its `:`. The `placement` of a comment event tells
// the same places apart.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Result, Schema, Stream } from "effect";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlNode from "../src/YamlNode.js";
import * as YamlVisitor from "../src/YamlVisitor.js";

const parse = (text: string): YamlDocument.YamlDocument => Result.getOrThrow(YamlDocument.parseResult(text));

/** The first entry of the mapping that `text` holds. */
const firstPair = (text: string): YamlNode.YamlPair => {
	const { contents } = parse(text);
	if (!(contents instanceof YamlNode.YamlMap) || contents.items[0] === undefined) throw new Error(`no entry: ${text}`);
	return contents.items[0];
};

/** The comment fields a node or an entry has. */
const commentsOf = (node: YamlNode.YamlNode | YamlNode.YamlPair | null): Record<string, unknown> =>
	Object.fromEntries(Object.entries(node ?? {}).filter(([name]) => name.startsWith("comment")));

/** The text the nodes of `text` are written as, which is written the same again. */
const written = (text: string): string => {
	const once = Result.getOrThrow(parse(text).stringifyResult());
	assert.strictEqual(Result.getOrThrow(parse(once).stringifyResult()), once);
	return once;
};

const placements = (text: string) =>
	Stream.runCollect(YamlVisitor.visit(text)).pipe(
		Effect.map((events) =>
			events.filter(YamlVisitor.Event.$is("Comment")).map(({ placement, text }) => [placement, text]),
		),
	);

describe("the comment behind a flow collection", () => {
	it("is its `comment` on one line", () => {
		const { value } = firstPair("a: [1, 2] # c\n");
		assert.deepStrictEqual(commentsOf(value), { comment: " c" });
		assert.strictEqual(written("a: [1, 2] # c\n"), "a: [1, 2] # c\n");
	});

	it("is its `comment` on several lines", () => {
		const { value } = firstPair("a: [\n  1,\n  2\n] # c\n");
		assert.deepStrictEqual(commentsOf(value), { comment: " c" });
		assert.strictEqual(written("a: [\n  1,\n  2\n] # c\n"), "a: [1, 2] # c\n");
	});

	it("is another one than the comment inside the brackets", () => {
		const { value } = firstPair("a: [\n  1,\n  # in\n] # c\n");
		assert.deepStrictEqual(commentsOf(value), { comment: " c", commentInside: " in" });
		assert.strictEqual(written("a: [\n  1,\n  # in\n] # c\n"), "a:\n  [\n    1\n    # in\n  ] # c\n");
		const map = firstPair("a: {\n  b: 1\n  # in\n} # c\n").value;
		assert.deepStrictEqual(commentsOf(map), { comment: " c", commentInside: " in" });
	});

	it("is the `comment` of a collection that is a key", () => {
		const pair = firstPair("? [a] # k\n: # c\n  - 1\n");
		assert.deepStrictEqual([commentsOf(pair.key), commentsOf(pair)], [{ comment: " k" }, { comment: " c" }]);
		assert.strictEqual(written("? [a] # k\n: # c\n  - 1\n"), "? [a] # k\n: # c\n  - 1\n");
	});

	it("is written with the comment inside behind an empty collection", () => {
		const { value } = firstPair("a: [ # in\n] # c\n");
		assert.deepStrictEqual(commentsOf(value), { comment: " c", commentInside: " in" });
		assert.strictEqual(written("a: [ # in\n] # c\nb: 1\n"), "a: [] # in\n# c\nb: 1\n");
	});
});

describe("the comment on the line of the `:` of an entry with a `?`", () => {
	it("is the `comment` of the entry when the key is a collection", () => {
		const pair = firstPair("? [a]\n: # c\n  - 1\n");
		assert.strictEqual(pair.comment, " c");
		assert.deepStrictEqual(commentsOf(pair.key), {});
		assert.strictEqual(written("? [a]\n: # c\n  - 1\n"), "? [a]\n: # c\n  - 1\n");
	});

	it("is the `comment` of the entry when the key is a scalar", () => {
		const pair = firstPair("? a\n: # c\n  - 1\n");
		assert.strictEqual(pair.comment, " c");
		assert.deepStrictEqual(commentsOf(pair.key), {});
		assert.strictEqual(written("? a\n: # c\n  - 1\n"), "a: # c\n- 1\n");
	});

	it("is the `comment` of the entry when the key is a block scalar", () => {
		const pair = firstPair("? |\n  a\n: # c\n  - 1\n");
		assert.strictEqual(pair.comment, " c");
		assert.deepStrictEqual(commentsOf(pair.value), {});
		assert.strictEqual(written("? |\n  a\n: # c\n  - 1\n"), "? |\n  a\n: # c\n  - 1\n");
	});

	it("is the `comment` of an entry with no value", () => {
		for (const key of ["a", "[a]", "|\n  a"]) {
			const pair = firstPair(`? ${key}\n: # c\n`);
			assert.deepStrictEqual([commentsOf(pair), commentsOf(pair.key), pair.value], [{ comment: " c" }, {}, null]);
		}
		assert.strictEqual(written("? [a]\n: # c\nb: 1\n"), "? [a]\n: # c\nb: 1\n");
	});

	it("stays the `comment` of the key where the entry has no `?`", () => {
		const pair = firstPair("a: # c\n  - 1\n");
		assert.deepStrictEqual([commentsOf(pair), commentsOf(pair.key)], [{}, { comment: " c" }]);
	});

	it("stays the `comment` of a value that ends on the line", () => {
		const pair = firstPair("? [a]\n: 1 # c\n");
		assert.deepStrictEqual([commentsOf(pair), commentsOf(pair.value)], [{}, { comment: " c" }]);
	});

	it("stays when an edit replaces the value, sorts the keys or quotes a scalar", () => {
		const text = "b: 1\n? a\n: # c\n  - 'x'\n";
		const sortKeys = YamlFormat.FormatOptions.make({ sortKeys: true });
		assert.strictEqual(YamlFormat.formatToString(text, undefined, sortKeys), "a: # c\n- 'x'\nb: 1\n");
		const requoted = YamlFormat.FormatOptions.make({ requoteScalars: true, quoteStyle: "double" });
		assert.strictEqual(YamlFormat.formatToString(text, undefined, requoted), 'b: 1\na: # c\n- "x"\n');
		const edit = (path: ReadonlyArray<string | number>, value: unknown): string =>
			Result.getOrThrow(YamlFormat.modifyToStringResult(text, [...path], value));
		assert.strictEqual(edit(["a"], [2]), "b: 1\na: # c\n- 2\n");
		assert.strictEqual(edit(["a", 1], "y"), "b: 1\na: # c\n- 'x'\n- y\n");
	});
});

describe("the comment lines below the last entry of a block collection", () => {
	it("are its `comment`", () => {
		const { value } = firstPair("a:\n  b: 1\n  # t\n");
		assert.deepStrictEqual(commentsOf(value), { comment: " t" });
		assert.strictEqual(written("a:\n  b: 1\n  # t\n"), "a:\n  b: 1\n  # t\n");
	});
});

describe("the comments round an entry with no value", () => {
	for (const [name, source, expected] of [
		["ahead of the colon and behind it", "? a # k\n: # c\nb: 1\n", "a: # k\n# c\nb: 1\n"],
		["on lines ahead of the colon", "? a # k\n# l\n: # c\n\n? b # m\n", "a: # k\n# l\n# c\n\nb: # m\n"],
		["below a key that is a list", "? [a] # k\n# l\n: # c\nb: 1\n", "? [a] # k\n# l\n: # c\nb: 1\n"],
		["ahead of the next question mark", "? - a # k\n# l\n: # c\n\n? b\n", "? - a # k\n: # l\n# c\n\nb:\n"],
		["between braces", "{? a # k\n: # c\n, # d\n b: 1}\n", "{\n  a: null, # k\n  # c\n  # d\n  b: 1\n}\n"],
		["behind a comma", "{? [a] # k\n: # c\n, # d\n b: 1}\n", "{\n  [a]: null, # k\n  # c\n  # d\n  b: 1\n}\n"],
		["of an implicit key", "{1: # a\n, # b\n c: 1}\n", "{\n  1: null, # a\n  # b\n  c: 1\n}\n"],
		["with a blank line that the key keeps", "? |+\n  a\n\n: # c\n\nb: 1\n", "? |+\n  a\n\n: # c\n\nb: 1\n"],
	] as const) {
		it(`keep their order: ${name}`, () => {
			assert.strictEqual(written(source), expected);
			assert.strictEqual(YamlFormat.formatToString(source), expected);
		});
	}
});

describe("the comment of a key of an entry with no value", () => {
	/** The comment fields of a node and of every node in it. */
	const allCommentsOf = (node: YamlNode.YamlNode | YamlNode.YamlPair | null): unknown => {
		if (node === null) return null;
		const own = commentsOf(node);
		if (node instanceof YamlNode.YamlPair) return [own, allCommentsOf(node.key), allCommentsOf(node.value)];
		return "items" in node ? [own, node.items.map(allCommentsOf)] : own;
	};
	const long = "k".repeat(1100);

	for (const [name, source, expected, fields] of [
		["a flow list", "? [a] # k\n:\n", "? [a] # k\n:\n", { comment: " k" }],
		[
			"a flow list of several lines",
			"? [\n a,\n # in\n] # k\n:\n",
			"? [\n    a\n    # in\n  ] # k\n:\n",
			{ comment: " k", commentInside: " in" },
		],
		["a flow mapping", "? {a: 1} # k\n:\n", "? {a: 1} # k\n:\n", { comment: " k" }],
		["a block scalar", "? |- # h\n  a\n:\n", "? |- # h\n  a\n:\n", { comment: " h" }],
		["a quoted text of several lines", '? "a\\nb" # k\n:\n', '? "a\\nb" # k\n:\n', { comment: " k" }],
		["a long text", `? ${long} # k\n:\n`, `? ${long} # k\n:\n`, { comment: " k" }],
	] as const) {
		for (const [where, below] of [
			["at the end", ""],
			["with an entry below", "b: 1\n"],
		]) {
			it.effect(`stays with ${name}, ${where}`, () =>
				Effect.gen(function* () {
					const text = source + below;
					const once = written(text);
					assert.strictEqual(once, expected + below);
					assert.strictEqual(YamlFormat.formatToString(text), once);
					const pair = firstPair(text);
					assert.deepStrictEqual(commentsOf(pair.key), fields);
					assert.deepStrictEqual(commentsOf(pair), {});
					assert.deepStrictEqual(allCommentsOf(parse(once).contents), allCommentsOf(parse(text).contents));
					const places = yield* placements(text);
					assert.deepStrictEqual(places[0], ["trailing", fields.comment]);
					assert.deepStrictEqual(yield* placements(once), places);
				}),
			);
		}
	}

	it("is not one that stands below the text of a block scalar", () => {
		for (const below of ["", "b: 1\n"]) {
			const text = `? |- # h\n  a\n# k\n:\n${below}`;
			assert.deepStrictEqual(commentsOf(firstPair(text)), { comment: " k" });
			assert.strictEqual(written(text), `? |- # h\n  a\n: # k\n${below}`);
			assert.strictEqual(written(text.replace(":\n", "")), `? |- # h\n  a\n:\n# k\n${below}`);
		}
	});
});

describe("the comment behind an entry of a flow list that is a mapping without braces", () => {
	it("stays behind the entry", () => {
		assert.strictEqual(written("[a: 1 # x\n # c\n, b]\n"), "[\n  {\n      a: 1 # x\n    }, # c\n  b\n]\n");
	});
});

describe("a node with a `commentAfter`", () => {
	const fields = { items: [], style: "flow", offset: 0, length: 2, commentAfter: " c" };

	it("does not decode", () => {
		for (const [schema, _tag] of [
			[YamlNode.YamlMap, "YamlMap"],
			[YamlNode.YamlSeq, "YamlSeq"],
			[YamlNode.YamlNode, "YamlSeq"],
		] as const) {
			const decoded = Schema.decodeUnknownResult(schema)({ _tag, ...fields });
			assert.isTrue(Result.isFailure(decoded));
			if (Result.isFailure(decoded)) assert.include(String(decoded.failure), "commentAfter");
		}
	});

	it("decodes without it", () => {
		const { commentAfter: comment, ...others } = fields;
		const decoded = Schema.decodeUnknownResult(YamlNode.YamlMap)({ _tag: "YamlMap", ...others, comment });
		assert.strictEqual(Result.getOrThrow(decoded).comment, " c");
	});
});

describe("the placement of a comment event", () => {
	it.effect("is `inside` for the comment before the closing bracket, ahead of the end event", () =>
		Effect.gen(function* () {
			const text = "a: [\n  1,\n  # in\n] # c\n";
			assert.deepStrictEqual(yield* placements(text), [
				["trailing", " c"],
				["inside", " in"],
			]);
			const tags = (yield* Stream.runCollect(YamlVisitor.visit(text))).map(({ _tag }) => _tag);
			assert.deepStrictEqual(tags.slice(4, 10), ["Comment", "SeqStart", "Scalar", "Comment", "SeqEnd", "MapEnd"]);
			assert.deepStrictEqual(yield* placements("a: {\n  b: 1\n  # in\n}\n"), [["inside", " in"]]);
		}),
	);

	it.effect("is `entry` for the comment on the line of the `:`, between the key and the value", () =>
		Effect.gen(function* () {
			for (const text of ["? [a]\n: # c\n  - 1\n", "? a\n: # c\n  - 1\n"]) {
				const events = yield* Stream.runCollect(YamlVisitor.visit(text));
				const at = events.findIndex(YamlVisitor.Event.$is("Comment"));
				const comment = events[at];
				assert.deepInclude(comment, { placement: "entry", text: " c" });
				const pair = Option.getOrThrow(Option.fromUndefinedOr(events.find(YamlVisitor.Event.$is("Pair"))));
				assert.deepInclude(comment, { path: pair.path, depth: pair.depth });
				assert.include(["Scalar", "SeqEnd"], events[at - 1]?._tag);
				assert.strictEqual(events[at + 1]?._tag, "SeqStart");
			}
		}),
	);
});
