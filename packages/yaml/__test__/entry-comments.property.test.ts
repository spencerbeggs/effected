// @module-tag property
// Comments round an entry with a `?` whose key is a scalar: a grid of every
// style of key, the places a comment can stand at, the kinds of value and what
// stands round the entry. The writer spells a key of several lines in another
// style than the source has, so where a comment is read must not depend on it.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlNode from "../src/YamlNode.js";

/** The key behind the `?`, with a comment behind it where `behind` is one. The entry stands in column 0. */
type Key = (behind: string) => string;

/** Keys that are written on one line, and so without the `?`. */
const SIMPLE: ReadonlyArray<Key> = [
	(behind) => `a${behind}\n`,
	(behind) => `a\n  b${behind}\n`,
	(behind) => `'a'${behind}\n`,
	(behind) => `"a"${behind}\n`,
];

/** Keys whose text has a line break: plain, single-quoted and double-quoted ones. */
const OF_LINES: ReadonlyArray<Key> = [
	(behind) => `a\n\n  b${behind}\n`,
	(behind) => `'a\n\n  b'${behind}\n`,
	(behind) => `"a\n\n  b"${behind}\n`,
	(behind) => `"a\\nb"${behind}\n`,
];

/** Block scalars, of one line and of several. */
const BLOCK: ReadonlyArray<Key> = ["|", "|-", "|+", ">", ">-", ">+"].flatMap(
	(header): ReadonlyArray<Key> => [
		(behind) => `${header}${behind}\n  a\n`,
		(behind) => `${header}${behind}\n  a\n\n  b\n`,
	],
);

const VALUES = [undefined, "v", "'v'", '"v\\nw"', "|\n    v", "- v\n  - w", "v: 1\n  w: 2", "[v, w]", "[\n    v ]"];

/** Block contexts, and one between braces, where no block scalar stands. */
const AROUND: ReadonlyArray<(entry: string) => string> = [
	(entry) => entry,
	(entry) => `${entry}z: 1\n`,
	(entry) => `- ${entry.replace(/\n(?=.)/g, "\n  ")}- z\n`,
	(entry) => `x:\n  ${entry.replace(/\n(?=.)/g, "\n  ")}z: 1\n`,
];
const BRACES = (entry: string): string => `{\n  ${entry.replace(/\n(?=.)/g, "\n  ")}  , z: 1 }\n`;

interface Case {
	readonly text: string;
	readonly comments: ReadonlyArray<string>;
	/**
	 * Whether each comment is read in the same field from the written text. One is not where the writer drops the
	 * `?`, where it writes an entry between braces, with the comments behind the value, and where two comments of a
	 * pair are written on two lines, of which the second is the value's.
	 */
	readonly isSettled: boolean;
}

function* cases(): Generator<Case> {
	for (const keys of [SIMPLE, OF_LINES, BLOCK]) {
		for (const key of keys) {
			for (const value of VALUES) {
				const isBlockValue = value !== undefined && /^(?:\||- |v: )/.test(value);
				for (const around of keys === BLOCK || isBlockValue ? AROUND : [...AROUND, BRACES]) {
					for (const onKey of [0, 1]) {
						for (const ahead of [0, 1, 2]) {
							for (const onColon of [0, 1]) {
								for (const below of value === undefined ? [0] : [0, 1, 2]) {
									const comments: Array<string> = [];
									const lines = (count: number, indent: string): string =>
										Array.from({ length: count }, () => {
											comments.push(` c${comments.length}`);
											return `${indent}#${comments.at(-1)}\n`;
										}).join("");
									let entry = `? ${key(lines(onKey, " ").trimEnd())}`;
									entry += `${lines(ahead, "")}:`;
									const behind = lines(onColon, " ").trimEnd();
									const above = lines(below, "  ");
									entry +=
										behind +
										(value === undefined ? "\n" : behind + above === "" ? ` ${value}\n` : `\n${above}  ${value}\n`);
									yield {
										text: around(entry),
										comments,
										isSettled: keys !== SIMPLE && around !== BRACES && ahead + onColon < 2,
									};
								}
							}
						}
					}
				}
			}
		}
	}
}

/** The comments of a node and of all in it: where each stands, and its lines. */
const commentsOf = (node: YamlNode.YamlNode | YamlNode.YamlPair | null, at = ""): ReadonlyArray<string> => {
	if (node === null) return [];
	const own = Object.entries(node).flatMap(([name, text]) =>
		name.startsWith("comment") && typeof text === "string" ? [`${at}.${name}:${text}`] : [],
	);
	if (node instanceof YamlNode.YamlPair) {
		return [...own, ...commentsOf(node.key, `${at}.key`), ...commentsOf(node.value, `${at}.value`)];
	}
	if (!("items" in node)) return own;
	return [...own, ...node.items.flatMap((item, i) => commentsOf(item, `${at}[${i}]`))];
};

const parse = (text: string): YamlDocument.YamlDocument => Result.getOrThrow(YamlDocument.parseResult(text));
const placesOf = ({ contents, commentBefore, comment }: YamlDocument.YamlDocument) => [
	commentBefore,
	comment,
	...commentsOf(contents),
];

/** Fails with the number of `failed` cases and the first of them, each with what it is written as. */
const assertNone = (failed: ReadonlyArray<Case>): void => {
	const shown = failed.slice(0, 5).map(({ text }) => [text, YamlFormat.formatToString(text)]);
	assert.deepStrictEqual({ count: failed.length, shown }, { count: 0, shown: [] });
};

describe("the comments round an entry with a question mark", () => {
	// An odd stride that shares no factor with a grid axis visits every value of each.
	const stride = Depth.pick({ sample: 13, full: 1 });
	const sample = [...cases()].filter((_, i) => i % stride === 0);

	const timeout = Depth.pick({ sample: 10_000, full: 120_000 });

	it(
		"are kept in their order, in a text that is written the same again",
		() => {
			assert.isAbove(sample.length, 1000);
			const failed = sample.filter(({ text, comments }) => {
				const once = YamlFormat.formatToString(text);
				return !(
					YamlFormat.formatToString(once) === once &&
					Result.getOrThrow(parse(text).stringifyResult()) === once &&
					Array.from(once.matchAll(/#( c\d+)/g), ([, comment]) => comment).join() === comments.join() &&
					JSON.stringify(Result.getOrThrow(Yaml.parseResult(once))) ===
						JSON.stringify(Result.getOrThrow(Yaml.parseResult(text)))
				);
			});
			assertNone(failed);
		},
		timeout,
	);

	it(
		"are read in the same fields from the written text, where each has a place of its own",
		() => {
			const settled = sample.filter(({ isSettled }) => isSettled);
			assert.isAbove(settled.length, 500);
			assertNone(
				settled.filter(({ text }) => {
					const document = parse(text);
					const again = parse(Result.getOrThrow(document.stringifyResult()));
					return placesOf(again).join("\n") !== placesOf(document).join("\n");
				}),
			);
		},
		timeout,
	);
});
