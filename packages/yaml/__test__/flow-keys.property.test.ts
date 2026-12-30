// @module-tag property
// Entries between brackets and braces, in a grid of keys, line breaks and
// surroundings. What each text means is built with it from YAML 1.2.2: the
// key of a pair in a flow sequence is an implicit one, which stands on one
// line with its `:` (productions 150 to 155), unless a `?` opens the pair. An
// entry of a flow mapping has no such limit (productions 142 to 149).

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";

/** What a text means, or `undefined` for one that the grammar has no reading for. */
type Expected = { readonly value: unknown } | undefined;

/** The source of each key and its text. */
const KEYS: ReadonlyArray<readonly [source: string, text: string]> = [
	["a", "a"],
	["'a'", "a"],
	['"a"', "a"],
	...["", "'", '"'].flatMap(
		(quote): ReadonlyArray<readonly [string, string]> => [
			[`${quote}a b${quote}`, "a b"],
			[`${quote}a\n  b${quote}`, "a b"],
			[`${quote}a \n \tb${quote}`, "a b"],
			[`${quote}a\n\n  b${quote}`, "a\nb"],
			[`${quote}a\n  b\n  c${quote}`, "a b c"],
		],
	),
	['"a\\\n  b"', "ab"],
];
const PROPERTIES = ["", "&p ", "!!str ", "&p !!str "];
/** What stands between the key and its `:`. */
const GAPS = ["", " ", "\n  ", " # c\n  "];
/** The source behind the `:` and the value of it. */
const VALUES: ReadonlyArray<readonly [source: string, value: unknown]> = [
	["", null],
	[" v", "v"],
	["\n  v", "v"],
	[" 'v\n  w'", "v w"],
	[" [v\n  ]", ["v"]],
];

/** The flow collections an entry stands in: the text round it and the value round that of the entry. */
const AROUND: ReadonlyArray<{
	readonly isMapping: boolean;
	readonly text: (entry: string) => string;
	readonly value: (entry: unknown) => unknown;
}> = [
	{ isMapping: false, text: (entry) => `[${entry}]`, value: (entry) => [entry] },
	{ isMapping: false, text: (entry) => `[ x,\n ${entry}\n , y ]`, value: (entry) => ["x", entry, "y"] },
	{
		isMapping: false,
		text: (entry) => `k:\n  - {z: [${entry.replaceAll("\n", "\n    ")} ]}`,
		value: (entry) => ({ k: [{ z: [entry] }] }),
	},
	{ isMapping: true, text: (entry) => `{${entry}}`, value: (entry) => entry },
	{
		isMapping: true,
		text: (entry) => `{ x: 1, ${entry}\n , y }`,
		value: (entry) => ({ x: 1, ...Object(entry), y: null }),
	},
	{ isMapping: true, text: (entry) => `k: [{${entry} }]`, value: (entry) => ({ k: [entry] }) },
];

function* cases(): Generator<readonly [text: string, expected: Expected]> {
	for (const { isMapping, text, value } of AROUND) {
		for (const [source, name] of KEYS) {
			for (const properties of PROPERTIES) {
				for (const mark of ["", "? ", "?\n  "]) {
					const key = mark + properties + source;
					// With no `:`, a list holds the text itself, on as many lines as it takes.
					yield [text(key), { value: value(isMapping || mark !== "" ? { [name]: null } : name) }];
					for (const gap of GAPS) {
						const isRead = isMapping || mark !== "" || !`${source}${gap}`.includes("\n");
						for (const [behind, item] of VALUES) {
							yield [text(`${key}${gap}:${behind}`), isRead ? { value: value({ [name]: item }) } : undefined];
						}
					}
				}
			}
		}
	}
}

describe("an entry between brackets or braces", () => {
	// An odd stride that shares no factor with a grid axis visits every value of each.
	const stride = Depth.pick({ sample: 11, full: 1 });
	const sample = [...cases()].filter((_, i) => i % stride === 0);

	it(
		"is read as the grammar has it, or refused",
		() => {
			assert.isAbove(sample.filter(([, expected]) => expected === undefined).length, 200);
			assert.isAbove(sample.filter(([, expected]) => expected !== undefined).length, 1000);
			const failed: Array<unknown> = [];
			for (const [text, expected] of sample) {
				for (const written of [`${text}\n`, `${text}\n`.replaceAll("\n", "\r\n")]) {
					const read = Yaml.parseResult(written);
					const actual: Expected = Result.isSuccess(read) ? { value: read.success } : undefined;
					if (JSON.stringify(actual) !== JSON.stringify(expected)) failed.push({ written, expected, actual });
				}
			}
			assert.deepStrictEqual({ count: failed.length, shown: failed.slice(0, 5) }, { count: 0, shown: [] });
		},
		Depth.pick({ sample: 10_000, full: 120_000 }),
	);
});
