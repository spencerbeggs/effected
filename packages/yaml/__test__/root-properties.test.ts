// Which node an anchor or tag ahead of a root block mapping decorates.
//
// YAML 1.2.2 section 6.9 puts a node's properties ahead of its content. A
// block mapping's content starts on the line of its first key, so a property
// on that line is the KEY's, and a property a line break separates from the
// key is the MAPPING's. A `---` marker is not part of either node: with or
// without one, the same property decorates the same node.
//
// Provenance (the convention of `oracle-differential.test.ts`):
// - Oracle: `yaml@2.9.1` (`parseAllDocuments`, the anchor and tag read off
//   the root collection and its first key)
// - Authored: 2026-12-05, offline, in a scratch script outside the test run
// - The oracle is NOT a dependency of this suite: the committed literals are
//   the contract. Never regenerate them with our own parser.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlNode from "../src/YamlNode.js";

type Owner = "map" | "key";

interface PlacementCase {
	readonly input: string;
	/** Which node carries the anchor `x`. */
	readonly anchor?: Owner;
	/** Which node carries a tag. */
	readonly tag?: Owner;
}

interface Properties {
	readonly anchor: string | undefined;
	readonly tag: string | undefined;
}

const propertiesOf = (node: object): Properties => ({
	anchor: "anchor" in node && typeof node.anchor === "string" ? node.anchor : undefined,
	tag: "tag" in node && typeof node.tag === "string" ? node.tag : undefined,
});

const properties = (input: string): { readonly map: Properties; readonly key: Properties } => {
	const result = YamlDocument.parseAllResult(input);
	if (Result.isFailure(result)) throw new Error(`parse failed for ${JSON.stringify(input)}`);
	const contents = result.success[result.success.length - 1]?.contents;
	if (!(contents instanceof YamlNode.YamlMap)) throw new Error(`root is not a mapping for ${JSON.stringify(input)}`);
	const key = contents.items[0]?.key;
	if (key === null || key === undefined) throw new Error(`no first key for ${JSON.stringify(input)}`);
	return { map: propertiesOf(contents), key: propertiesOf(key) };
};

const parsed = (text: string): string => {
	const result = Yaml.parseAllResult(text);
	return Result.isSuccess(result) ? JSON.stringify(result.success) : "ERR";
};

const cases: ReadonlyArray<PlacementCase> = [
	// On the key's line: the key's.
	{ input: "&x a: 1\n", anchor: "key" },
	{ input: "---\n&x a: 1\n", anchor: "key" },
	{ input: "---\n&x a: 1\n...\n", anchor: "key" },
	{ input: "%YAML 1.2\n---\n&x a: 1\n", anchor: "key" },
	{ input: "---\n# c\n&x a: 1\n", anchor: "key" },
	{ input: '---\n&x "a": 1\n', anchor: "key" },
	{ input: "---\n!!str a: 1\n", tag: "key" },
	{ input: "---\n&x !t a: 1\n", anchor: "key", tag: "key" },
	{ input: "&x [a]: 1\n", anchor: "key" },
	{ input: "---\n&x [a]: 1\n", anchor: "key" },
	{ input: "---\n&x {a: 1}: 2\n", anchor: "key" },
	// On the line of an empty key: still the key's.
	{ input: "&x : 1\n", anchor: "key" },
	{ input: "---\n&x : 1\n", anchor: "key" },
	{ input: "!t : 1\n", tag: "key" },
	{ input: "---\n!t : 1\n", tag: "key" },
	// A line break before the key: the mapping's.
	{ input: "&x\na: 1\n", anchor: "map" },
	{ input: "---\n&x\na: 1\n", anchor: "map" },
	{ input: "--- &x\na: 1\n", anchor: "map" },
	{ input: "--- &x # c\na: 1\n", anchor: "map" },
	{ input: "&x # c\na: 1\n", anchor: "map" },
	{ input: "&x\n\na: 1\n", anchor: "map" },
	{ input: "--- !!map\na: 1\n", tag: "map" },
	{ input: '&x\n"a": 1\n', anchor: "map" },
	{ input: "&x\n[a]: 1\n", anchor: "map" },
	{ input: "--- &x\n[a]: 1\n", anchor: "map" },
	{ input: "&x\n: 1\n", anchor: "map" },
	{ input: "--- &x\n: 1\n", anchor: "map" },
	{ input: "&x\n? a\n: b\n", anchor: "map" },
	{ input: "--- !!map\n? a\n: b\n", tag: "map" },
];

describe("properties ahead of a root block mapping", () => {
	for (const { input, anchor, tag } of cases) {
		it(`${JSON.stringify(input)}: ${[anchor && `anchor on the ${anchor}`, tag && `tag on the ${tag}`].filter(Boolean).join(", ")}`, () => {
			const { map, key } = properties(input);
			if (anchor !== undefined) {
				assert.strictEqual(map.anchor, anchor === "map" ? "x" : undefined, "mapping anchor");
				assert.strictEqual(key.anchor, anchor === "key" ? "x" : undefined, "key anchor");
			}
			if (tag !== undefined) {
				assert.strictEqual(map.tag !== undefined, tag === "map", "mapping tag");
				assert.strictEqual(key.tag !== undefined, tag === "key", "key tag");
			}
		});
	}

	it("one property on each line: the first is the mapping's, the second the key's", () => {
		for (const input of ["&m\n&x a: 1\n", "--- &m\n&x a: 1\n", "&m\n&x : 1\n", "--- &m\n&x : 1\n"]) {
			const { map, key } = properties(input);
			assert.strictEqual(map.anchor, "m", input);
			assert.strictEqual(key.anchor, "x", input);
		}
	});

	it("an alias to a key's anchor resolves whether or not a marker leads the document", () => {
		assert.strictEqual(parsed("&x a: *x\n"), '[{"a":"a"}]');
		assert.strictEqual(parsed("---\n&x a: *x\n"), '[{"a":"a"}]');
		assert.strictEqual(parsed("a: 1\n---\n&x b: *x\n"), '[{"a":1},{"b":"b"}]');
		assert.strictEqual(parsed("&x : *x\n"), '[{"":null}]');
		assert.strictEqual(parsed("---\n&x : *x\n"), '[{"":null}]');
	});

	it("prepending a marker never moves a property", () => {
		for (const { input } of cases) {
			if (input.startsWith("---") || input.startsWith("%")) continue;
			const bare = properties(input);
			const marked = properties(`---\n${input}`);
			assert.strictEqual(marked.map.anchor, bare.map.anchor, input);
			assert.strictEqual(marked.key.anchor, bare.key.anchor, input);
			assert.strictEqual(marked.map.tag, bare.map.tag, input);
			assert.strictEqual(marked.key.tag, bare.key.tag, input);
		}
	});

	it("format keeps every property on its node", () => {
		for (const { input } of cases) {
			const formatted = YamlFormat.formatToString(input);
			const before = properties(input);
			const after = properties(formatted);
			const note = `${JSON.stringify(input)} -> ${JSON.stringify(formatted)}`;
			assert.strictEqual(after.map.anchor, before.map.anchor, note);
			assert.strictEqual(after.key.anchor, before.key.anchor, note);
			assert.strictEqual(after.map.tag, before.map.tag, note);
			assert.strictEqual(after.key.tag, before.key.tag, note);
			assert.strictEqual(YamlFormat.formatToString(formatted), formatted, note);
		}
	});
});
