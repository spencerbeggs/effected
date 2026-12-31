// A flow collection that holds a comment is written one entry to a line, at any
// depth: a comment runs to the end of its line, so anything written behind it,
// a closing bracket included, is lost to the reader.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import type * as YamlEdit from "../src/YamlEdit.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlNode from "../src/YamlNode.js";

const read = (text: string): unknown => Result.getOrThrow(Yaml.parseResult(text));
const edit = (text: string, path: YamlEdit.Path, value: unknown): string =>
	Result.getOrThrow(YamlFormat.modifyToStringResult(text, path, value));

/** Three entries in brackets, a comment behind the one at `position`; `nested` is the middle entry. */
const inBrackets = (kind: "seq" | "map", nested: string, position: number | undefined): string => {
	const entries = (kind === "seq" ? ["1", nested, "3"] : ["p: 1", `q: ${nested}`, "r: 3"]).map(
		(entry, i) => `${entry}${i < 2 ? "," : ""}${i === position ? " # note\n    " : " "}`,
	);
	return kind === "seq" ? `[${entries.join("")}]` : `{${entries.join("")}}`;
};

const KINDS = ["seq", "map"] as const;
/** Each nesting of two and of three collections, a comment behind each entry of the innermost one. */
const FLOWS: ReadonlyArray<string> = [0, 1, 2].flatMap((position) =>
	KINDS.flatMap((inner) =>
		KINDS.flatMap((middle) => {
			const two = inBrackets(middle, inBrackets(inner, "2", position), undefined);
			return [two, ...KINDS.map((outer) => inBrackets(outer, two, undefined))];
		}),
	),
);
const PLACES: ReadonlyArray<readonly [name: string, place: (flow: string) => string, path: YamlEdit.Path]> = [
	["the whole document", (flow) => `${flow}\n`, []],
	["a value", (flow) => `x: ${flow}\ny: 4\n`, ["x"]],
	["a list entry", (flow) => `- ${flow}\n- 4\n`, [0]],
	["a value in a list", (flow) => `- x: ${flow}\n  y: 4\n`, [0, "x"]],
];

/** Every collection in `value`, by path. */
const collections = (value: unknown, path: YamlEdit.Path = []): ReadonlyArray<YamlEdit.Path> => {
	if (typeof value !== "object" || value === null) return [];
	const entries: ReadonlyArray<readonly [string | number, unknown]> = Array.isArray(value)
		? value.map((item, i) => [i, item] as const)
		: Object.entries(value);
	return [path, ...entries.flatMap(([key, item]) => collections(item, [...path, key]))];
};
const at = (value: unknown, path: YamlEdit.Path): unknown =>
	path.reduce<unknown>((node, key) => (node as Record<string | number, unknown>)[key], value);

const ORACLE: ReadonlyArray<{ readonly source: string; readonly written: string; readonly reads: unknown }> =
	JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/oracle-readings/flow-comments.json"), "utf8"));

describe("a nested flow collection with a comment", () => {
	it("is written one entry to a line, as is every collection around it", () => {
		assert.strictEqual(
			YamlFormat.formatToString("x: [a, [1, # c\n  2], 3]\n"),
			"x:\n  [\n    a,\n    [\n        1, # c\n        2\n      ],\n    3\n  ]\n",
		);
		assert.strictEqual(
			YamlFormat.formatToString("x: {a: {b: 1, # c\n  d: 2}, e: [3, 4]}\n"),
			"x:\n  {\n    a:\n      {\n        b: 1, # c\n        d: 2\n      },\n    e: [3, 4]\n  }\n",
		);
		assert.strictEqual(
			YamlFormat.formatToString("- [a, &q {b: 1, # c\n  d: 2}]\n"),
			"- [\n    a,\n    &q {\n        b: 1, # c\n        d: 2\n      }\n  ]\n",
		);
	});

	it("keeps its value and its comment through a format, which a second format leaves alone", () => {
		for (const [name, place] of PLACES) {
			for (const flow of FLOWS) {
				const text = place(flow);
				const written = YamlFormat.formatToString(text);
				assert.deepStrictEqual(read(written), read(text), `${name}: ${text}`);
				assert.strictEqual(written.split("# note").length, 2, `${name}: ${written}`);
				assert.strictEqual(YamlFormat.formatToString(written), written, name);
			}
		}
	});

	it("keeps its value and its comment through an edit of the document around it, at every level", () => {
		for (const [name, place, path] of PLACES) {
			for (const flow of FLOWS) {
				const text = place(flow);
				const check = (target: YamlEdit.Path, value: unknown, change: (holder: unknown) => void): void => {
					const expected = structuredClone(read(text));
					change(at(expected, target.slice(0, -1)));
					const written = edit(text, target, value);
					const shown = `${name}: ${JSON.stringify(text)} at ${JSON.stringify(target)}\n${written}`;
					assert.deepStrictEqual(read(written), expected, shown);
					assert.strictEqual(written.split("# note").length, 2, shown);
				};
				for (const holder of collections(at(read(text), path), path)) {
					const value = at(read(text), holder);
					const isList = Array.isArray(value);
					// Its middle entry is what holds the comment, unless it is the innermost collection.
					const around = Object.values(value as object).some((entry) => typeof entry === "object");
					for (const added of [5, [5, { k: [] }]]) {
						if (isList) check([...holder, 3], added, (list) => (list as Array<unknown>).push(added));
						else check([...holder, "new"], added, (map) => Object.assign(map as object, { new: added }));
						if (around && isList) check([...holder, 0], added, (list) => (list as Array<unknown>).splice(0, 1, added));
						else if (around) check([...holder, "p"], added, (map) => Object.assign(map as object, { p: added }));
					}
					if (!around) continue;
					if (isList) check([...holder, 0], undefined, (list) => (list as Array<unknown>).shift());
					else check([...holder, "p"], undefined, (map) => delete (map as Record<string, unknown>).p);
				}
			}
		}
	});

	it("keeps its value where an entry with an empty key follows", () => {
		for (const nested of ["[1, # note\n  2]", "{b: 1, # note\n  c: 2}", "[[1 # note\n  ]]"]) {
			for (const text of [`x: {a: ${nested}, : 3}\n`, `{a: ${nested}, : 3, d: 4}\n`, `- {? a : ${nested}, : 3}\n`]) {
				const written = YamlFormat.formatToString(text);
				assert.deepStrictEqual(read(written), read(text), written);
				assert.strictEqual(written.split("# note").length, 2, written);
				assert.strictEqual(YamlFormat.formatToString(written), written);
			}
		}
	});

	it("keeps a comment behind its closing bracket, and writes it once", () => {
		const text = "x: [[1, # one\n  2], # two\n  3]\n";
		const written = YamlFormat.formatToString(text);
		assert.deepStrictEqual(read(written), { x: [[1, 2], 3] });
		assert.strictEqual(written.split("# one").length, 2, written);
		assert.strictEqual(written.split("# two").length, 2, written);
		assert.strictEqual(YamlFormat.formatToString(written), written);
	});

	it("writes a comment once when the nodes say nothing of the lines they came from", () => {
		const at = { offset: 0, length: 0 };
		const one = YamlNode.YamlScalar.make({ value: 1, style: "plain", comment: " one", ...at });
		const inner = YamlNode.YamlSeq.make({ items: [one], style: "flow", ...at });
		const outer = YamlNode.YamlSeq.make({ items: [inner], style: "flow", commentInside: " two", ...at });
		const key = YamlNode.YamlScalar.make({ value: "x", style: "plain", ...at });
		const contents = YamlNode.YamlMap.make({
			items: [YamlNode.YamlPair.make({ key, value: outer })],
			style: "block",
			...at,
		});
		const document = YamlDocument.YamlDocument.make({
			...Result.getOrThrow(YamlDocument.parseResult("x: 1\n")),
			contents,
		});
		assert.strictEqual(
			Result.getOrThrow(document.stringifyResult()),
			"x:\n  [\n    [\n        1 # one\n      ]\n    # two\n  ]\n",
		);
	});

	it("leaves one that holds a blank line and no comment on its line", () => {
		const written = YamlFormat.formatToString("x: [0, {a: 1,\n\n  b: 2}]\n");
		assert.strictEqual(written.trimEnd().split("\n").length, 1, written);
		assert.deepStrictEqual(read(written), { x: [0, { a: 1, b: 2 }] });
	});

	it("is written as an explicit key when it is one", () => {
		const text = "x: {? [1, # c\n  2]\n  : [3, # d\n  4], b: 5}\n";
		const written = YamlFormat.formatToString(text);
		assert.strictEqual(
			written,
			"x:\n  {\n    ? [\n        1, # c\n        2\n      ]\n    :\n      [\n        3, # d\n        4\n      ],\n    b: 5\n  }\n",
		);
		assert.isTrue(Result.isSuccess(YamlDocument.parseResult(written)));
		assert.strictEqual(YamlFormat.formatToString(written), written);
	});

	it("is written as text another parser reads as the same value", () => {
		assert.isAbove(ORACLE.length, 100);
		for (const { source, written, reads } of ORACLE) {
			assert.strictEqual(YamlFormat.formatToString(source), written, source);
			assert.deepStrictEqual(read(written), reads, source);
			assert.deepStrictEqual(read(source), reads, source);
		}
	});
});
