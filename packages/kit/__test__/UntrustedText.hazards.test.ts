import { assert, describe, it } from "@effect/vitest";
import type { UntrustedTextHazard, UntrustedTextHazardKind } from "../src/index.js";
import { UntrustedText } from "../src/index.js";

// What each entry of `hazards` says, by code point number. That the entries agree with `line` and `verbatim` on any
// text is `UntrustedText.hazards.property.test.ts`.

const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);
const HIGH = String.fromCharCode(0xd83d);
const WHOLE = { limit: Number.POSITIVE_INFINITY } as const;

const kinds = (text: string): ReadonlyArray<UntrustedTextHazardKind> =>
	UntrustedText.hazards(text).map((hazard) => hazard.kind);

describe("UntrustedText.hazards", () => {
	it("gives each character's offset and length in the original text, in order", () => {
		const text = `a${c(0x202e)}b${c(0x1f468)}${c(0xe0041)}${c(0x0a)}${HIGH}z`;
		const expected: ReadonlyArray<UntrustedTextHazard> = [
			{ offset: 1, length: 1, codePoint: 0x202e, kind: "bidi", verbatim: true },
			{ offset: 5, length: 2, codePoint: 0xe0041, kind: "tag", verbatim: true },
			{ offset: 7, length: 1, codePoint: 0x0a, kind: "line-break", verbatim: true },
			{ offset: 8, length: 1, codePoint: 0xd83d, kind: "lone-surrogate", verbatim: false },
		];
		assert.deepStrictEqual(UntrustedText.hazards(text), expected);
	});

	it("is empty for text with nothing to change but white space", () => {
		for (const text of ["", "  plain   text  ", `wide${c(0x3000)}space${c(0xa0)}`, "x".repeat(5000)]) {
			assert.deepStrictEqual(UntrustedText.hazards(text), []);
		}
	});

	it("names the class of each character", () => {
		const table: ReadonlyArray<readonly [UntrustedTextHazardKind, ReadonlyArray<number>]> = [
			["control", [0x00, 0x09, 0x1b, 0x7f, 0x9f]],
			["line-break", [0x0a, 0x0b, 0x0c, 0x0d, 0x85, 0x2028, 0x2029]],
			["bidi", [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]],
			["bidi-mark", [0x061c, 0x200e, 0x200f]],
			["tag", [0xe0000, 0xe0001, 0xe0041, 0xe007f]],
			["joiner", [0x200c, 0x200d]],
			["variation-selector", [0x180b, 0x180d, 0x180f, 0xfe00, 0xfe0e, 0xfe0f, 0xe0100, 0xe01ef]],
			["filler", [0x2800, 0x3164, 0x115f, 0x1160, 0xffa0]],
			["private-use", [0xe000, 0xf8ff, 0xf0000, 0x10fffd]],
			["noncharacter", [0xfdd0, 0xfdef, 0xfffe, 0xffff, 0x1fffe, 0x10ffff]],
			["invisible", [0x200b, 0x2060, 0xfeff, 0xad, 0x034f, 0xfff9, 0xfffc]],
		];
		for (const [kind, codePoints] of table) {
			for (const codePoint of codePoints) {
				const char = c(codePoint);
				const [hazard, ...rest] = UntrustedText.hazards(`a${char}b`);
				assert.deepStrictEqual(rest, []);
				assert.strictEqual(hazard?.kind, kind, UntrustedText.marker(codePoint));
				assert.strictEqual(hazard?.codePoint, codePoint);
				assert.strictEqual(hazard?.length, char.length);
			}
		}
		assert.deepStrictEqual(kinds(`a${HIGH}b`), ["lone-surrogate"]);
	});

	it("leaves out a joiner or a selector that does its work, and reports a stray one", () => {
		const persian = c(0x0645, 0x06cc, 0x200c, 0x062e, 0x0648, 0x0627, 0x0647, 0x0645);
		const family = c(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467);
		const heart = c(0x2764, 0xfe0f);
		for (const text of [persian, family, heart]) assert.deepStrictEqual(UntrustedText.hazards(text), []);
		assert.deepStrictEqual(kinds(`a${c(0x200c)}b`), ["joiner"]);
		assert.deepStrictEqual(kinds(`${c(0x0645, 0x200c, 0x200c, 0x062e)}`), ["joiner", "joiner"]);
		const second = UntrustedText.hazards(`${heart}${c(0xfe0f)}`);
		assert.deepStrictEqual(
			second.map(({ offset, kind }) => [offset, kind]),
			[[2, "variation-selector"]],
		);
	});

	it("judges a joiner by the neighbours it has once the characters beside it are removed", () => {
		// The zero-width space goes first, which leaves the joiner between two letters; a filler becomes a space, which
		// leaves it beside one.
		assert.deepStrictEqual(
			UntrustedText.hazards(c(0xe9, 0x200b, 0x200d, 0xe9)).map(({ offset }) => offset),
			[1],
		);
		assert.deepStrictEqual(
			UntrustedText.hazards(c(0xe9, 0x3164, 0x200d, 0xe9)).map(({ offset }) => offset),
			[1, 2],
		);
	});

	it("reports every code point line changes for more than white space, and flags what verbatim removes", () => {
		const mismatches: Array<string> = [];
		for (let cp = 0; cp <= 0x10ffff; cp++) {
			const char = cp >= 0xd800 && cp <= 0xdfff ? String.fromCharCode(cp) : c(cp);
			const text = `a${char}b`;
			const found = UntrustedText.hazards(text);
			const folded =
				/\s/u.test(char) && !UntrustedText.isControl(cp) && !UntrustedText.isLineBreak(cp) && cp !== 0xfeff;
			const changed = UntrustedText.line(text, WHOLE) !== text && !folded;
			if (found.length !== (changed ? 1 : 0)) mismatches.push(`line ${UntrustedText.marker(cp)}`);
			if ((found[0]?.verbatim === true) !== (UntrustedText.verbatim(text) === "ab"))
				mismatches.push(`verbatim ${UntrustedText.marker(cp)}`);
		}
		assert.deepStrictEqual(mismatches, []);
	}, 60_000);
});

describe("UntrustedText.marked", () => {
	it("writes every hazard as a marker and leaves the rest of the text as it stands", () => {
		assert.strictEqual(
			UntrustedText.marked(`  a${c(0x202e)}  b${c(0x0a)}${c(0xe0041)}${HIGH}`),
			"  a<U+202E>  b<U+000A><U+E0041><U+D83D>",
		);
		assert.strictEqual(UntrustedText.marked("  plain  "), "  plain  ");
		assert.strictEqual(UntrustedText.marked(""), "");
	});

	it("marks only what the second argument selects", () => {
		const text = `a${c(0x200b)}b${c(0x09)}c${c(0xe000)}`;
		assert.strictEqual(
			UntrustedText.marked(text, (hazard) => hazard.verbatim),
			`a${c(0x200b)}b<U+0009>c${c(0xe000)}`,
		);
	});

	it("tells two keys apart that differ only by a bidi mark", () => {
		const of = (mark: number): string =>
			UntrustedText.marked(`${c(0x05d0)}${c(mark)}${c(0x05d1)}`, (hazard) => hazard.verbatim);
		assert.strictEqual(of(0x200e), `${c(0x05d0)}<U+200E>${c(0x05d1)}`);
		assert.notStrictEqual(of(0x200e), of(0x200f));
	});
});

describe("UntrustedText.cutAt", () => {
	it("is the limit in plain text, and the length of text within it", () => {
		assert.strictEqual(UntrustedText.cutAt("abcdef", 3), 3);
		assert.strictEqual(UntrustedText.cutAt("abc", 3), 3);
		assert.strictEqual(UntrustedText.cutAt("abc", Number.POSITIVE_INFINITY), 3);
		assert.strictEqual(UntrustedText.cutAt("", 3), 0);
	});

	it("reads a fraction, a negative and NaN as a whole number of code units", () => {
		assert.strictEqual(UntrustedText.cutAt("abcdef", 3.9), 3);
		assert.strictEqual(UntrustedText.cutAt("abcdef", -2), 0);
		assert.strictEqual(UntrustedText.cutAt("abcdef", Number.NaN), 0);
	});

	it("falls back to the start of a surrogate pair or a marker, from every offset inside it", () => {
		assert.strictEqual(UntrustedText.cutAt(`a${c(0x1f468)}b`, 2), 1);
		for (const codePoint of [0x0b, 0x202e, 0xe0041, 0x10ffff]) {
			const marker = UntrustedText.marker(codePoint);
			const text = `ab${marker}cd`;
			for (let limit = 2; limit < 2 + marker.length; limit++) assert.strictEqual(UntrustedText.cutAt(text, limit), 2);
			assert.strictEqual(UntrustedText.cutAt(text, 2 + marker.length), 2 + marker.length);
		}
	});

	it("cuts where asked in text that only starts like a marker", () => {
		assert.strictEqual(UntrustedText.cutAt("a<U+20zz>bcdef", 5), 5);
		assert.strictEqual(UntrustedText.cutAt("a<b and c", 4), 4);
	});
});
