import { assert, describe, it } from "@effect/vitest";
import * as TerminalText from "../src/TerminalText.js";

const c = (codePoint: number): string => String.fromCodePoint(codePoint);

/** Every code point but the surrogates, which are no characters. */
const everyCodePoint = function* (): Generator<number> {
	for (let codePoint = 0; codePoint <= 0x10ffff; codePoint++) {
		if (codePoint < 0xd800 || codePoint > 0xdfff) yield codePoint;
	}
};

describe("TerminalText's classes", () => {
	// Unicode's own properties are the oracle, so a class cannot drift from the name it carries.
	it("are Unicode's Cc, Zl and Zp, and Bidi_Control, over every code point", () => {
		const control = /^\p{Cc}$/u;
		const separator = /^[\p{Zl}\p{Zp}]$/u;
		const bidi = /^\p{Bidi_Control}$/u;
		for (const codePoint of everyCodePoint()) {
			const char = c(codePoint);
			const expected = [control.test(char), separator.test(char), bidi.test(char)];
			const actual = [
				TerminalText.isControl(codePoint),
				TerminalText.isLineSeparator(codePoint),
				TerminalText.isBidiControl(codePoint),
			];
			if (expected.join() !== actual.join()) assert.deepStrictEqual(actual, expected, codePoint.toString(16));
			if (TerminalText.isUnsafeCodePoint(codePoint) !== expected.includes(true)) {
				assert.fail(`isUnsafe is wrong for ${codePoint.toString(16)}`);
			}
		}
	});

	it("isBlankFiller is the braille blank and the Hangul fillers, none of them unsafe", () => {
		const fillers = [...everyCodePoint()].filter((codePoint) => TerminalText.isBlankFiller(codePoint));
		assert.deepStrictEqual(fillers, [0x115f, 0x1160, 0x2800, 0x3164, 0xffa0]);
		for (const filler of fillers) assert.isFalse(TerminalText.isUnsafeCodePoint(filler));
	});

	it("HIDDEN_CONTROLS is every control that is not white space, with and without the u flag", () => {
		for (const flags of ["", "u"]) {
			const hidden = new RegExp(`^[${TerminalText.HIDDEN_CONTROLS}]$`, flags);
			for (let codePoint = 0; codePoint <= 0x3000; codePoint++) {
				const whiteSpace = codePoint === 0x85 || /^\s$/.test(c(codePoint));
				assert.strictEqual(
					hidden.test(c(codePoint)),
					TerminalText.isControl(codePoint) && !whiteSpace,
					codePoint.toString(16),
				);
			}
		}
		assert.match(TerminalText.HIDDEN_CONTROLS, /^[ -~]+$/);
	});
});

describe("TerminalText.replaceUnsafeCodePoints", () => {
	const name = (codePoint: number): string => `<${codePoint.toString(16)}>`;

	it("replaces each unsafe character where it stands and keeps everything else", () => {
		const text = `${c(0x1b)}[31ma${c(0x202e)}b\t\n${c(0x9b)}${c(0x2028)}${c(0x1f600)}${c(0x2800)}${c(0xd83d)}`;
		assert.strictEqual(
			TerminalText.replaceUnsafeCodePoints(text, name),
			`<1b>[31ma<202e>b<9><a><9b><2028>${c(0x1f600)}${c(0x2800)}${c(0xd83d)}`,
		);
		assert.strictEqual(
			TerminalText.replaceUnsafeCodePoints(text, () => ""),
			`[31mab${c(0x1f600)}${c(0x2800)}${c(0xd83d)}`,
		);
	});

	it("returns safe text as given", () => {
		for (const text of ["", "plain", `caf${c(0xe9)} ${c(0x200d)}`]) {
			assert.strictEqual(TerminalText.replaceUnsafeCodePoints(text, name), text);
		}
	});

	it("does not read what it wrote again", () => {
		assert.strictEqual(
			TerminalText.replaceUnsafeCodePoints(c(7), () => c(7)),
			c(7),
		);
	});
});

describe("TerminalText.jsonEscape", () => {
	it("spells each code unit so that JSON reads the text back", () => {
		assert.strictEqual(TerminalText.jsonEscape(c(0x85)), "\\u0085");
		assert.strictEqual(TerminalText.jsonEscape(c(0xe0001)), "\\udb40\\udc01");
		const text = `a${c(0x202e)}${c(0x1f600)}${c(0)}`;
		assert.strictEqual(JSON.parse(`"${TerminalText.jsonEscape(text)}"`), text);
	});
});
