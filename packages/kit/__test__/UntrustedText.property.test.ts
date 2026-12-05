// @module-tag property
import { describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Schema } from "effect";
import { UntrustedText } from "../src/index.js";

const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

// The characters the two forms treat specially, sampled directly instead of hoped for from an arbitrary string:
// joiners, selectors, bidi controls, TAGs, fillers, controls, line breaks, lone surrogates, and the visible
// characters a joiner or a selector is kept beside.
const HOSTILE = [
	c(0x200c),
	c(0x200d),
	c(0xfe0e),
	c(0xfe0f),
	c(0xfe00),
	c(0xe0100),
	c(0x202e),
	c(0x2066),
	c(0x200f),
	c(0x061c),
	c(0xe0041),
	c(0xe007f),
	c(0x200b),
	c(0xfeff),
	c(0x00ad),
	c(0x2800),
	c(0x3164),
	c(0x115f),
	c(0xfff9),
	c(0xe000),
	c(0xfdd0),
	c(0x00),
	c(0x1b),
	c(0x85),
	c(0x2028),
	"\n",
	"\t",
	" ",
	c(0xa0),
	String.fromCharCode(0xd83d),
	String.fromCharCode(0xdc68),
	c(0x1f468),
	c(0x1f3fd),
	c(0x2764),
	c(0x1f1ec),
	c(0x0301),
	c(0x094d),
	c(0x0915),
	c(0x0645),
	c(0xe9),
	c(0x2026),
	"a",
	"1",
	".",
] as const;

const Pieces = Schema.Array(Schema.Union([Schema.Literals(HOSTILE), Schema.String]));
const Limit = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 40 }));

const runs = Depth.pick({ sample: 500, full: 20_000 });
const arbitrary = { runs, size: 60 };

const BIDI_OR_TAG = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/u;
const hasLineBreakOrControl = (text: string): boolean =>
	[...text].some((char) => {
		const cp = char.codePointAt(0) as number;
		return UntrustedText.isControl(cp) || UntrustedText.isLineBreak(cp);
	});

describe("UntrustedText.line: properties", () => {
	it.prop(
		"is idempotent at any limit",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const once = UntrustedText.line(pieces.join(""), { limit });
			return UntrustedText.line(once, { limit }) === once;
		},
		{ arbitrary },
	);

	it.prop(
		"is idempotent uncut",
		{ pieces: Pieces },
		({ pieces }) => {
			const once = UntrustedText.line(pieces.join(""), { limit: Number.POSITIVE_INFINITY });
			return UntrustedText.line(once, { limit: Number.POSITIVE_INFINITY }) === once;
		},
		{ arbitrary },
	);

	it.prop(
		"is one well-formed line within the limit, with no bidi control or TAG character in its JSON",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const out = UntrustedText.line(pieces.join(""), { limit });
			return (
				out.length <= limit &&
				out.isWellFormed() &&
				out === out.trim() &&
				!out.includes("  ") &&
				!hasLineBreakOrControl(out) &&
				!BIDI_OR_TAG.test(JSON.stringify(out)) &&
				![...out].some((char) => UntrustedText.isInvisible(char.codePointAt(0) as number))
			);
		},
		{ arbitrary },
	);

	it.prop(
		"cuts only when the clean line is over the limit, and then ends with the ellipsis",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const whole = UntrustedText.line(pieces.join(""), { limit: Number.POSITIVE_INFINITY });
			const out = UntrustedText.line(pieces.join(""), { limit });
			return whole.length <= limit ? out === whole : out.endsWith(c(0x2026)) && whole.startsWith(out.slice(0, -1));
		},
		{ arbitrary },
	);
});

describe("UntrustedText.verbatim: properties", () => {
	it.prop(
		"is idempotent, and its JSON holds no bidi control, TAG character, control or line break",
		{ pieces: Pieces },
		({ pieces }) => {
			const once = UntrustedText.verbatim(pieces.join(""));
			return (
				UntrustedText.verbatim(once) === once && !BIDI_OR_TAG.test(JSON.stringify(once)) && !hasLineBreakOrControl(once)
			);
		},
		{ arbitrary },
	);

	it.prop(
		"removes exactly the unsafe code points and changes nothing else",
		{ pieces: Pieces },
		({ pieces }) => {
			const text = pieces.join("");
			// Code unit by code unit: every unsafe character is in the BMP or is a TAG, and a lone surrogate must survive.
			const expected = [...text]
				.filter((char) => {
					const cp = char.codePointAt(0) as number;
					return !(
						UntrustedText.isControl(cp) ||
						UntrustedText.isLineBreak(cp) ||
						UntrustedText.isBidiControl(cp) ||
						UntrustedText.isTag(cp)
					);
				})
				.join("");
			return UntrustedText.verbatim(text) === expected;
		},
		{ arbitrary },
	);
});
