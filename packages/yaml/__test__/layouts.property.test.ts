// @module-tag property
// Texts built next to the value they mean, by the productions of YAML 1.2.2: the
// value is known before the reader sees the text, so nothing here depends on
// another parser or on the kit's own writer. The layouts are the ones a writer
// does not choose: a value that goes on on lines led by an indicator, entries
// with a `?` or with no key, properties on a line of their own, tabs that
// separate, and comments between all of them.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";

/** A text and the value it means. */
type Built = readonly [text: string, value: unknown];

/** A seeded generator, so that a failure names a text that comes back. */
const createRandom = (seed: number) => {
	let state = seed >>> 0;
	const next = (): number => {
		state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
		return state / 4_294_967_296;
	};
	const pick = <A>(from: ReadonlyArray<A>): A => from[Math.floor(next() * from.length)] as A;
	return { chance: (share: number) => next() < share, pick };
};

/** Builds texts from `seed`. `column` is the column of the entry a node stands in, and -1 at the root. */
const createBuilder = (seed: number) => {
	const { chance, pick } = createRandom(seed);
	let keys = 0;
	const indent = (column: number): string => " ".repeat(column);
	const deeper = (column: number): number => column + pick([1, 2, 3]);
	const comment = (): string => (chance(0.1) ? " # c: - 'd" : "");
	// Right behind the body of a block scalar a blank line is text, and a tab indents nothing.
	const between = (before: string): string =>
		chance(0.1) ? (before.endsWith("# m\n") ? "# c\n" : pick(["\n", "# c\n", "\t# c\n", "  \n"])) : "";

	// Plain scalars: the first word, and what a further line may open with.
	const FIRST = ["a", "b c", "x:y", "-d", "?e", ":f", "g#h", "it's", "http://i"];
	const FURTHER = [
		"j",
		"- k",
		"-",
		"| l",
		"> m",
		"&n",
		"*o",
		"!p",
		"'q",
		'"r"',
		"[s",
		"{t}",
		"%u",
		"@v",
		"? w",
		"?",
		", x",
	];
	const lines = (words: ReadonlyArray<string>, column: number): Built => {
		let text = words[0] as string;
		let value = text;
		for (const word of words.slice(1)) {
			const blank = chance(0.15);
			// The spaces indent, and a tab behind them separates.
			text += `${blank ? "\n\n" : "\n"}${indent(deeper(column))}${chance(0.1) ? "\t" : ""}${word}`;
			value += (blank ? "\n" : " ") + word;
		}
		return [text, value];
	};
	const plain = (column: number): Built =>
		lines([pick(FIRST), ...(chance(0.4) ? [pick(FURTHER), pick(FURTHER)] : [])], column);
	const quoted = (column: number): Built => {
		const [text, value] = lines(
			[pick(["a", "# b", "c: d"]), ...(chance(0.4) ? [pick(["- e", "? f", ": g", "]"])] : [])],
			column,
		);
		const quote = pick(["'", '"']);
		return [quote + text + quote, value];
	};
	const flow = (depth: number, column: number): Built => {
		if (depth === 0 || chance(0.4))
			return pick([() => ["h", "h"] as const, () => ["-1", -1] as const, () => quoted(column)])();
		const space = (): string =>
			pick([
				"",
				" ",
				`\n${indent(deeper(column))}`,
				` # c\n${indent(deeper(column))}`,
				`\n${indent(deeper(column))}\t`,
			]);
		const items = pick([[], [0], [0, 1]]).map(() => [`f${keys++}`, flow(depth - 1, column)] as const);
		const isMap = chance(0.5);
		const body = items
			.map(([key, [text]]) => space() + (isMap ? `${pick(["", "? "])}${key}: ` : "") + text + space())
			.join(",");
		return [
			isMap ? `{${body}${space()}}` : `[${body}${space()}]`,
			isMap ? Object.fromEntries(items.map(([key, [, value]]) => [key, value])) : items.map(([, [, value]]) => value),
		];
	};

	/** What stands behind an indicator at `column`, from the space behind it to the end of the line. */
	const node = (depth: number, column: number, below: "-" | ":"): Built => {
		if (depth > 0 && chance(0.55)) {
			// A list below a colon may stand at the column of the colon's entry.
			const sameColumn = below === ":" && chance(0.4);
			const [text, value] = chance(0.5)
				? sequence(depth - 1, sameColumn ? column : deeper(column))
				: mapping(depth - 1, deeper(column));
			return [`${pick(["", "", ` &x${keys++}`])}${comment()}\n${text}`, value];
		}
		const [text, value] = pick([
			() => plain(column),
			() => quoted(column),
			() => flow(2, column),
			() => ["", null] as const,
			(): Built => {
				const body = indent(deeper(column));
				const header = pick(["|", "|-", "|+"]);
				return [`${header}\n${body}- l: 1\n${body} # m`, `- l: 1\n # m${header === "|-" ? "" : "\n"}`];
			},
		])();
		const own = text !== "" && !/^[|]/.test(text) && chance(0.2);
		return [`${own ? `\n${indent(deeper(column))}` : " "}${text}${/^[|]/.test(text) ? "" : comment()}\n`, value];
	};
	const sequence = (depth: number, column: number): Built => {
		const items = pick([[0], [0, 1], [0, 1, 2]]).map(() => {
			if (depth > 0 && chance(0.3)) {
				// A compact collection: its first entry is on the line of the dash.
				const gap = pick([1, 2]);
				const build = chance(0.5) ? sequence : mapping;
				const [text, value] = build(depth - 1, column + 1 + gap);
				return [`-${indent(gap)}${text.trimStart()}`, value] as const;
			}
			const [text, value] = node(depth, column, "-");
			return [`-${text}`, value] as const;
		});
		let text = "";
		for (const [item] of items) text += (text === "" ? "" : between(text)) + indent(column) + item;
		return [text, items.map(([, value]) => value)];
	};
	const mapping = (depth: number, column: number): Built => {
		const value: Record<string, unknown> = {};
		let text = "";
		const emptyKeyAt = chance(0.3) ? pick([0, 1]) : -1;
		for (const i of pick([[0], [0, 1], [0, 1, 2]])) {
			const key = i === emptyKeyAt ? "" : `k${keys++}`;
			const [rest, item] = node(depth, column, ":");
			const [first, name] = key === "" ? ["", ""] : chance(0.3) ? lines([key, pick(FURTHER)], column) : [key, key];
			const explicit = name !== key || (key !== "" && chance(0.15));
			text += (i > 0 ? between(text) : "") + indent(column);
			// White space ends a property, so one in front of an empty key stands off the colon.
			const own = chance(0.15) ? `${pick(["&", "!"])}p${keys++} ` : "";
			text += explicit ? `? ${own}${first}${comment()}\n${indent(column)}:${rest}` : `${own}${key}:${rest}`;
			value[name as string] = item;
		}
		return [text, value];
	};
	return (): Built => {
		const [text, value] = pick([
			() => mapping(3, 0),
			() => sequence(3, 0),
			() => flow(3, -1),
			() => plain(-1),
			() => quoted(-1),
		])();
		const tail = chance(0.2)
			? (text.endsWith("\n") ? "" : "\n") +
				pick(["\t", "\t\n", "\t \t\n\n", "\t\n# c\n\t\n", "\t\n...\n", "\t# c\n", "\t# c"])
			: "";
		return [`${chance(0.15) ? "--- # c\n" : ""}${text}${tail}`, value];
	};
};

describe("a text reads as the value it was built from", () => {
	it(
		"in every layout, with either line break",
		() => {
			const build = createBuilder(20_261_229);
			const failed: Array<string> = [];
			for (let i = 0; i < Depth.pick({ sample: 3000, full: 150_000 }) && failed.length < 5; i++) {
				const [text, value] = build();
				for (const written of [text, text.replaceAll("\n", "\r\n")]) {
					const read = Yaml.parseResult(written);
					if (Result.isSuccess(read) && JSON.stringify(read.success) === JSON.stringify(value)) continue;
					const got = Result.isSuccess(read) ? JSON.stringify(read.success) : read.failure.message;
					failed.push(`${JSON.stringify(written)}\n  means ${JSON.stringify(value)}\n  read ${got}`);
				}
			}
			assert.deepStrictEqual(failed, []);
		},
		Depth.pick({ sample: 10_000, full: 300_000 }),
	);
});
