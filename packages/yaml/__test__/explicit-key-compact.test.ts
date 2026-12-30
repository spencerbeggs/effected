// Explicit entries (`? key`) in compact position: opened by a sequence entry,
// by another `?`, or by the `:` of an explicit entry (YAML 1.2.2 8.2.1, 8.2.2).
//
// The expected structures are the answers of `yaml` 2.9.1, an INDEPENDENT
// parser, taken once outside the test run. Never regenerate them with our own
// parser: a round trip through a parser that misreads a document agrees with
// itself.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import type * as YamlNode from "../src/YamlNode.js";

/** The node tree with collection keys and anchors kept, which a plain value drops. */
const render = (node: YamlNode.YamlNode | null): string => {
	if (node === null) return "null";
	if (node._tag === "YamlAlias") return `*${node.name}`;
	const anchor = node.anchor === undefined ? "" : `&${node.anchor} `;
	switch (node._tag) {
		case "YamlScalar":
			return anchor + JSON.stringify(node.value ?? null);
		case "YamlMap":
			return `${anchor}{${node.items.map((pair) => `${render(pair.key)}: ${render(pair.value)}`).join(", ")}}`;
		case "YamlSeq":
			return `${anchor}[${node.items.map(render).join(", ")}]`;
	}
};

const COMPOSES: ReadonlyArray<readonly [input: string, structure: string]> = [
	// Opened by a sequence entry.
	["- ? a\n", '[{"a": null}]'],
	["- ? b: 1\n  : c: 2\n", '[{{"b": 1}: {"c": 2}}]'],
	["- ? a\n  ? b\n- c\n", '[{"a": null, "b": null}, "c"]'],
	["- ? a\n  : b\n  c: d\n", '[{"a": "b", "c": "d"}]'],
	["- a: 1\n  ? b: 2\n  : c: 3\n", '[{"a": 1, {"b": 2}: {"c": 3}}]'],
	["k:\n  - ? a: b\n    : c\n  - d\n", '{"k": [{{"a": "b"}: "c"}, "d"]}'],
	["- &x\n  ? a\n", '[&x {"a": null}]'],
	// Opened by another `?`: the key is itself a compact mapping.
	["? ? a\n", '{{"a": null}: null}'],
	["? ? a\n  : b\n: c\n", '{{"a": "b"}: "c"}'],
	["? a: 1\n  b: 2\n: c\n", '{{"a": 1, "b": 2}: "c"}'],
	["? : a\n: b\n", '{{null: "a"}: "b"}'],
	["? [a, b]: c\n: d\n", '{{["a", "b"]: "c"}: "d"}'],
	["? &x a: b\n: c\n", '{{&x "a": "b"}: "c"}'],
	["? a: b\nc: d\n", '{{"a": "b"}: null, "c": "d"}'],
	["? a: b # note\n: c\n", '{{"a": "b"}: "c"}'],
	// Opened by the `:` of an explicit entry: so is the value.
	["? a\n: ? b\n", '{"a": {"b": null}}'],
	["? a\n: ? b\n  : c\n  d: e\n", '{"a": {"b": "c", "d": "e"}}'],
	["? a\n: : b\n", '{"a": {null: "b"}}'],
	["? a\n: &x b: c\n", '{"a": {&x "b": "c"}}'],
	["- ? - ? a\n", '[{[{"a": null}]: null}]'],
	["? - a\n  - b\n: - c\n  - d\n", '{["a", "b"]: ["c", "d"]}'],
	// A dedented `-` is the next entry of the sequence it lines up with.
	["- ? a:\n- b\n", '[{{"a": null}: null}, "b"]'],
	["? - ? a:\n\n  - b\n", '{[{{"a": null}: null}, "b"]: null}'],
	["? a\n: b:\n  - c\n", '{"a": {"b": ["c"]}}'],
	// A property on a key's line belongs to that key, not to the empty value above.
	["a:\n&x b: 1\n", '{"a": null, &x "b": 1}'],
	["a: &y\n&x b: 1\n", '{"a": &y null, &x "b": 1}'],
	["a: 1\n? b\n&x c: 3\n", '{"a": 1, "b": null, &x "c": 3}'],
	["- a:\n  &x b: 1\n", '[{"a": null, &x "b": 1}]'],
	["? - a: 1\n: - b: 2\n", '{[{"a": 1}]: [{"b": 2}]}'],
	// A `?` with nothing after it has an empty key.
	["?\n", "{null: null}"],
	["? \n: a\n", '{null: "a"}'],
	["?\n? a\n", '{null: null, "a": null}'],
	["?\na: 1\n", '{null: null, "a": 1}'],
	["? &x\n? a\n", '{&x null: null, "a": null}'],
	["- ?\n- a\n", '[{null: null}, "a"]'],
	// Controls: these composed before compact entries did.
	["? a\nb: 1\n", '{"a": null, "b": 1}'],
	["&x\n? a\n: b\n", '&x {"a": "b"}'],
	["k:\n  &x\n  ? a\n", '{"k": &x {"a": null}}'],
	["?\n- a\n", '{["a"]: null}'],
	["- ? # note\n   a\n", '[{"a": null}]'],
	[": b\n c\n", '{null: "b c"}'],
	["? a\n: b\n c\n", '{"a": "b c"}'],
];

const REJECTED: ReadonlyArray<readonly [input: string, reason: string]> = [
	["&x ? a\n: b\n", "an anchor on the line of the root mapping's `?`"],
	["!!map ? a\n: b\n", "a tag on the line of the root mapping's `?`"],
	["- &x ? a\n", "an anchor between `-` and `?`"],
	// The oracle accepts these two, though it rejects the root form. YAML 1.2.2
	// 8.2.3 puts a line break between a block mapping's properties and its
	// first entry everywhere, so one rule covers all of them.
	["k:\n  &x ? a\n", "an anchor on the line of a nested mapping's `?`"],
	["? &x ? a\n", "an anchor between two `?`"],
	["? [a] ? b\n", "a second `?` on an entry's line"],
	["? [a] b\n", "a second key on an entry's line"],
	["- ? [a] - b\n", "a sequence entry on a mapping entry's line"],
	["a: 1\n&x\n", "an anchor with no node after the last entry"],
	["? # note\na\n", "a key with no `:` below an empty explicit key"],
	// A second root node used to replace the first, which was then lost.
	["  a: 1\nb: 2\n", "a mapping entry dedented below an indented root mapping"],
	["  a: 1\n- b\n", "a sequence dedented below an indented root mapping"],
	["  a: 1\nb\n", "a scalar dedented below an indented root mapping"],
	["  - a\n- b\n", "a sequence entry dedented below an indented root sequence"],
	["  ? b\n- c\n", "a sequence dedented below an indented explicit entry"],
	["a: ? b\n", "a mapping on the line of an implicit key"],
	["- a: ? b\n", "a mapping on the line of an implicit key in a sequence entry"],
	[" - :\na  :", "an entry line dedented below an indented root sequence"],
	[" - :\na: 1", "a mapping after an indented root sequence"],
	[":  b\r\nb\r\n  a  :", "a plain scalar continued at its mapping's own column"],
	[": b\nc\n", "a plain scalar after an empty key, continued at the mapping's column"],
	["? a\n: b\nc\n", "a plain scalar after an explicit `:`, continued at the mapping's column"],
];

describe("explicit entries in compact position", () => {
	for (const [input, structure] of COMPOSES) {
		it.effect(`composes ${JSON.stringify(input)}`, () =>
			Effect.gen(function* () {
				const document = yield* YamlDocument.parse(input);
				assert.strictEqual(render(document.contents), structure);
			}),
		);
	}

	for (const [input] of COMPOSES) {
		it.effect(`keeps the structure of ${JSON.stringify(input)} through a format`, () =>
			Effect.gen(function* () {
				const before = yield* YamlDocument.parse(input);
				const formatted = YamlFormat.formatToString(input);
				const after = yield* YamlDocument.parse(formatted);
				assert.strictEqual(render(after.contents), render(before.contents), formatted);
			}),
		);
	}

	for (const [input, reason] of REJECTED) {
		it.effect(`rejects ${reason}: ${JSON.stringify(input)}`, () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(Yaml.parse(input));
				assert.isAbove(error.diagnostics.length, 0);
			}),
		);
	}
});

// Texts the formatter writes for corpus documents, which did not parse back.
describe("formatter output that did not parse back", () => {
	for (const [text, value] of [
		["--- |2\n  a\n", "a\n"],
		["--- |2-\n   a\n  b\n", " a\nb"],
		["--- >2\n\n  a\n", "\na\n"],
		["a:\n&x b: 1\n", { a: null, b: 1 }],
		["a: 1\nb:\n&x c: 3\n", { a: 1, b: null, c: 3 }],
		["a:\n&x !!str b: 1\n", { a: null, b: 1 }],
		["- a:\n  &x b: 1\n", [{ a: null, b: 1 }]],
		// A `?` on the next line opens the next entry, whether or not it has a value.
		["a:\n? b\n", { a: null, b: null }],
		["a:\n? b\nc: 1\n", { a: null, b: null, c: 1 }],
		["a: # note\n? b # note\n: c\n", { a: null, b: "c" }],
		["a:\n? b # note\n: c\n", { a: null, b: "c" }],
		["a: &x\n? b\n", { a: null, b: null }],
		["? a\n:\n? b\n", { a: null, b: null }],
		["- a:\n  ? b\n", [{ a: null, b: null }]],
	] as const) {
		it(`parses ${JSON.stringify(text)}`, () => {
			assert.deepStrictEqual<unknown>(Yaml.parseResult(text), Result.succeed(value));
		});
	}

	for (const text of ["a:\n&x\n- b\n", "a:\n&x b\n", "a:\n&x\nb: 1\n"]) {
		it(`still rejects a property at the key's column that opens no key: ${JSON.stringify(text)}`, () => {
			assert.isTrue(Result.isFailure(Yaml.parseResult(text)));
		});
	}
});
