// @module-tag property
import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Schema } from "effect";
import type { UntrustedTextHazard } from "../src/index.js";
import { UntrustedText } from "../src/index.js";

const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

// One or two of each class `line` judges, and the neighbours that decide whether a joiner or a selector is kept.
const HOSTILE = [
	c(0x200c),
	c(0x200d),
	c(0xfe0e),
	c(0xfe0f),
	c(0xe0100),
	c(0x202e),
	c(0x2069),
	c(0x200f),
	c(0x061c),
	c(0xe0041),
	c(0x200b),
	c(0xfeff),
	c(0x3164),
	c(0x2800),
	c(0xe000),
	c(0xffff),
	c(0x1b),
	c(0x2028),
	String.fromCharCode(0xd83d),
	String.fromCharCode(0xdc68),
	c(0x1f468),
	c(0x1f3fd),
	c(0x2764),
	c(0x0301),
	c(0x0645),
	c(0xe9),
	c(0xa0),
	"\n",
	"\t",
	" ",
	"a",
	"1",
	"<U+202E>",
] as const;

const Pieces = Schema.Array(Schema.Union([Schema.Literals(HOSTILE), Schema.String]));
const arbitrary = { runs: Depth.pick({ sample: 500, full: 20_000 }), size: 60 };

/** Every string of three pieces of the alphabet, so the neighbour rules do not depend on what a generator drew. */
const CORPUS: ReadonlyArray<string> = HOSTILE.flatMap((a) =>
	HOSTILE.flatMap((b) => HOSTILE.map((d) => `${a}${b}${d}`)),
);

/** What `line` puts in place of a hazard, written from the documented rule and not from the implementation. */
const replacementOf = (hazard: UntrustedTextHazard): string =>
	hazard.kind === "lone-surrogate"
		? c(0xfffd)
		: hazard.kind === "control" || hazard.kind === "line-break" || hazard.kind === "filler"
			? " "
			: "";

/** `text` with exactly the given spans replaced. */
const replaced = (
	text: string,
	hazards: ReadonlyArray<UntrustedTextHazard>,
	replacement: (hazard: UntrustedTextHazard) => string,
): string => {
	let out = "";
	let from = 0;
	for (const hazard of hazards) {
		out += text.slice(from, hazard.offset) + replacement(hazard);
		from = hazard.offset + hazard.length;
	}
	return out + text.slice(from);
};

const WHOLE = { limit: Number.POSITIVE_INFINITY } as const;

const PROPERTIES: ReadonlyArray<readonly [string, (text: string) => boolean]> = [
	[
		"replacing exactly the reported spans and folding white space is line",
		(text) =>
			replaced(text, UntrustedText.hazards(text), replacementOf).replace(/\s+/gu, " ").trim() ===
			UntrustedText.line(text, WHOLE),
	],
	[
		"replacing exactly the reported spans is line with white space preserved, but for the space look-alikes",
		(text) =>
			replaced(text, UntrustedText.hazards(text), replacementOf).replace(/[^\S ]/gu, " ") ===
			UntrustedText.line(text, { ...WHOLE, whitespace: "preserve" }),
	],
	[
		"removing exactly the spans flagged verbatim is verbatim",
		(text) =>
			replaced(
				text,
				UntrustedText.hazards(text).filter((hazard) => hazard.verbatim),
				() => "",
			) === UntrustedText.verbatim(text),
	],
	[
		"each entry is one code point of the original text, in order, and none is left in what line returns",
		(text) => {
			let end = 0;
			for (const { offset, length, codePoint } of UntrustedText.hazards(text)) {
				if (offset < end || text.codePointAt(offset) !== codePoint) return false;
				if (length !== (codePoint > 0xffff ? 2 : 1)) return false;
				end = offset + length;
			}
			return end <= text.length && UntrustedText.hazards(UntrustedText.line(text, WHOLE)).length === 0;
		},
	],
	[
		"marked replaces exactly the reported spans with their markers",
		(text) =>
			UntrustedText.marked(text) ===
			replaced(text, UntrustedText.hazards(text), (hazard) => UntrustedText.marker(hazard.codePoint)),
	],
];

describe("UntrustedText.hazards: agreement with the sanitisers", () => {
	for (const [name, holds] of PROPERTIES) {
		it.prop(name, { pieces: Pieces }, ({ pieces }) => holds(pieces.join("")), { arbitrary });

		it(`${name}, over the whole corpus`, () => {
			assert.isUndefined(CORPUS.find((text) => !holds(text)));
		});
	}

	it("control: judging a joiner while the invisible characters still stand is not line", () => {
		// A wrong locator: the zero-width spaces are found, and everything else is judged with a letter in their place.
		const wrong = (text: string): string => {
			const hazards = UntrustedText.hazards(text.replaceAll(c(0x200b), "a"));
			return replaced(text, hazards, replacementOf).replaceAll(c(0x200b), "").replace(/\s+/gu, " ").trim();
		};
		const found = CORPUS.find((text) => wrong(text) !== UntrustedText.line(text, WHOLE));
		assert.isTrue(found?.includes(c(0x200b)));
	});
});
