// @module-tag property
// Every structural edit of a CRLF document gives a CRLF text that reads back,
// with the value the same edit gives on the document's LF twin. The documents
// are all pairs of entries below, in every spacing, so a sample run takes a
// stride of them and a full run takes all.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import type * as YamlEdit from "../src/YamlEdit.js";
import * as YamlFormat from "../src/YamlFormat.js";

const ENTRIES: ReadonlyArray<string> = [
	"a: 1",
	"b: x # note",
	"c:\n  - 1\n\n  # own\n  - [2, 3]\n  - d: 4",
	"e: { p: 1, q: 2 }",
	"f: [1, 2]",
	"g: [1, { p: [1, 2], q: { r: 3, s: [] } }, []]",
	"h: {\n  p: 1, # note\n\n  q: [1, 2]\n}",
	"i: [\n  1,\n\n  { p: 1, q: 2 },\n  # own\n  3\n]",
	"j:\n  # own\n  k:\n    - l: 1\n\n      m: { p: 1, q: 2 }\n\n  n: 5",
	"o: |\n  t\n\n  u",
];
const SEPARATORS: ReadonlyArray<string> = ["\n", "\n\n", "\n# own\n", "\n\n# own\n\n"];
const HEADERS: ReadonlyArray<string> = ["", "# header\n", "# header\n\n", "---\n"];

/** Each pair of entries as a root mapping, and as a mapping in a root list; and flow collections at the root. */
const DOCUMENTS: ReadonlyArray<string> = HEADERS.flatMap((header) => [
	...ENTRIES.flatMap((first) =>
		ENTRIES.filter((second) => second !== first).flatMap((second) =>
			SEPARATORS.flatMap((separator) => {
				const body = `${first}${separator}${second}`;
				return [`${header}${body}\n`, `${header}- ${body.replace(/\n(?=.)/g, "\n  ")}\n\n- z\n`];
			}),
		),
	),
	`${header}{ p: 1, q: [1, 2] }\n`,
	`${header}[1, { p: 1, q: 2 }, [3]]\n`,
	`${header}{\n  p: 1, # note\n\n  q: { r: 1, s: 2 }\n}\n`,
]);

interface Edit {
	readonly path: YamlEdit.Path;
	readonly value: unknown;
	readonly expected: unknown;
}

const withEdit = (root: unknown, path: YamlEdit.Path, value: unknown): Edit => {
	const expected = structuredClone(root);
	const parent = path.slice(0, -1).reduce<unknown>((node, key) => Reflect.get(node as object, key), expected);
	const last = path[path.length - 1] as string | number;
	if (value !== undefined) Reflect.set(parent as object, last, value);
	else if (Array.isArray(parent)) parent.splice(last as number, 1);
	else Reflect.deleteProperty(parent as object, last);
	return { path, value, expected };
};

/** At each collection: add or append a scalar and a list. At each entry: remove it, and write a list over it. */
const editsOf = (root: unknown): ReadonlyArray<Edit> => {
	const edits: Array<Edit> = [];
	const visit = (node: unknown, path: YamlEdit.Path): void => {
		if (typeof node !== "object" || node === null) return;
		const end = Array.isArray(node) ? node.length : "added";
		for (const value of [7, ["v", "w"]]) edits.push(withEdit(root, [...path, end], value));
		for (const key of Array.isArray(node) ? node.keys() : Object.keys(node)) {
			const at = [...path, key];
			edits.push(withEdit(root, at, undefined), withEdit(root, at, ["v", "w"]));
			visit(Reflect.get(node, key), at);
		}
	};
	visit(root, []);
	return edits;
};

const STRIDE = Depth.pick({ sample: 37, full: 1 });

describe("a structural edit of a CRLF document", () => {
	it(
		"reads back as the same edit of the LF twin",
		() => {
			const failed: Array<string> = [];
			let checked = 0;
			for (let i = 0; i < DOCUMENTS.length; i += STRIDE) {
				const lf = DOCUMENTS[i] ?? "";
				const crlf = lf.replaceAll("\n", "\r\n");
				const root = Result.getOrThrow(Yaml.parseResult(lf));
				const source = Yaml.parseResult(crlf);
				if (Result.isFailure(source) || JSON.stringify(source.success) !== JSON.stringify(root)) {
					failed.push(`source: ${JSON.stringify(crlf)}`);
					continue;
				}
				for (const { path, value, expected } of editsOf(root)) {
					checked++;
					const label = `${JSON.stringify(crlf)} at ${path.join(".")}: ${JSON.stringify(value)}`;
					const written = Result.getOrThrow(YamlFormat.modifyToStringResult(crlf, path, value));
					const twin = Result.getOrThrow(YamlFormat.modifyToStringResult(lf, path, value));
					if (written !== twin.replaceAll("\n", "\r\n")) failed.push(`layout: ${label}`);
					const read = Yaml.parseResult(written);
					if (Result.isFailure(read)) failed.push(`refused: ${label}`);
					else if (JSON.stringify(read.success) !== JSON.stringify(expected)) failed.push(`value: ${label}`);
				}
			}
			assert.isAbove(checked, 500);
			assert.deepStrictEqual(failed.slice(0, 5), [], `${failed.length} of ${checked}`);
		},
		Depth.pick({ sample: 10_000, full: 300_000 }),
	);
});
