import { assert, describe, it } from "@effect/vitest";
import * as CommandNeutralizer from "../src/CommandNeutralizer.js";
import { isCommand } from "./helpers/runnerCommands.js";

/** A string of the given code points, so the source carries no invisible character. */
const cp = (...points: ReadonlyArray<number>): string => String.fromCodePoint(...points);

/**
 * What a reader cannot see, or what changes what a reader sees, written as explicit ranges and independently of the
 * property escapes the implementation uses: the C0 and C1 controls and DEL, the line and paragraph separators, the bidi
 * controls and marks, the zero-width and joiner characters, U+FEFF, the soft hyphen, the variation selectors, the
 * Hangul fillers, the TAG characters, private use, the braille blank and every space other than U+0020.
 */
const UNSEEN: ReadonlyArray<readonly [number, number]> = [
	[0x0000, 0x001f],
	[0x007f, 0x009f],
	[0x00a0, 0x00a0],
	[0x00ad, 0x00ad],
	[0x061c, 0x061c],
	[0x115f, 0x1160],
	[0x1680, 0x1680],
	[0x180b, 0x180f],
	[0x2000, 0x200f],
	[0x2028, 0x202f],
	[0x205f, 0x206f],
	[0x2800, 0x2800],
	[0x3000, 0x3000],
	[0x3164, 0x3164],
	[0xe000, 0xf8ff],
	[0xfe00, 0xfe0f],
	[0xfeff, 0xfeff],
	[0xffa0, 0xffa0],
	[0xe0000, 0xe0fff],
	[0xf0000, 0x10ffff],
];

const isUnseen = (char: string): boolean => {
	const point = char.codePointAt(0) ?? 0;
	return (point >= 0xd800 && point <= 0xdfff) || UNSEEN.some(([low, high]) => point >= low && point <= high);
};

/**
 * The two tests that walk all 1,114,112 code points take several seconds on a shared CI runner, past the default
 * five. The timeout only stops a hang; nothing asserts how long the walk takes.
 */
const EVERY_CODE_POINT = 60_000;

describe("CommandNeutralizer.quote", () => {
	it("is JSON.stringify for plain text", () => {
		for (const name of ["id", "", " x ", 'say "hi"', "back\\slash", "a.b-c_d", "line\nbreak", "tab\there"]) {
			assert.strictEqual(CommandNeutralizer.quote(name), JSON.stringify(name));
		}
	});

	it("spells what JSON leaves raw and a reader cannot see as \\u escapes", () => {
		assert.strictEqual(CommandNeutralizer.quote(`i${cp(0x200b)}d`), '"i\\u200bd"');
		assert.strictEqual(CommandNeutralizer.quote(`a${cp(0x202e)}b`), '"a\\u202eb"');
		assert.strictEqual(CommandNeutralizer.quote(`x${cp(0x7f, 0x85, 0x9f)}`), '"x\\u007f\\u0085\\u009f"');
		assert.strictEqual(CommandNeutralizer.quote(cp(0x2028, 0x2029)), '"\\u2028\\u2029"');
		assert.strictEqual(CommandNeutralizer.quote(`a${cp(0xa0)}b${cp(0x3000)}`), '"a\\u00a0b\\u3000"');
		assert.strictEqual(CommandNeutralizer.quote(cp(0x2800)), '"\\u2800"');
		// Above the BMP, as JSON spells it: a surrogate pair of escapes.
		assert.strictEqual(CommandNeutralizer.quote(`k${cp(0xe0041)}`), '"k\\udb40\\udc41"');
	});

	it("keeps visible text of every script as written", () => {
		for (const name of ["café", `e${cp(0x0301)}`, "名前", "مفتاح", "ключ", cp(0x1f642), "a`b*c_<d>"]) {
			assert.strictEqual(CommandNeutralizer.quote(name), JSON.stringify(name));
		}
	});

	it("escapes a combining mark that is the first code point, so it cannot draw over the opening quote", () => {
		assert.strictEqual(CommandNeutralizer.quote(cp(0x0301)), '"\\u0301"');
		assert.strictEqual(CommandNeutralizer.quote(`${cp(0x0301)}a`), '"\\u0301a"');
		// Spacing (Mc) and enclosing (Me) marks are marks too.
		assert.strictEqual(CommandNeutralizer.quote(`${cp(0x0903)}x`), '"\\u0903x"');
		assert.strictEqual(CommandNeutralizer.quote(cp(0x20dd)), '"\\u20dd"');
		// Above the BMP: a surrogate pair of escapes.
		assert.strictEqual(CommandNeutralizer.quote(cp(0x1d165)), '"\\ud834\\udd65"');
		// Only the first: a second leading mark is kept raw, combining with the escape before it.
		assert.strictEqual(CommandNeutralizer.quote(cp(0x0301, 0x0302)), `"\\u0301${cp(0x0302)}"`);
	});

	it("keeps a combining mark after the first code point raw, so a decomposed name quotes apart from its look-alike", () => {
		const decomposed = CommandNeutralizer.quote(`a${cp(0x0301)}`);
		assert.strictEqual(decomposed, `"a${cp(0x0301)}"`);
		assert.notStrictEqual(decomposed, CommandNeutralizer.quote(cp(0x00e1)));
		assert.strictEqual(CommandNeutralizer.quote(cp(0x00e1)), `"${cp(0x00e1)}"`);
		// After a quote inside the name, too: only the opening quote is guarded.
		assert.strictEqual(CommandNeutralizer.quote(`"${cp(0x0301)}`), `"\\"${cp(0x0301)}"`);
	});

	it(
		"renders no input code point wider than twelve characters, and reaches twelve above the BMP",
		() => {
			// The bound the TSDoc budgets: a name of n code points quotes to at most 12n + 2 characters.
			let widest = 0;
			let widestPoint = 0;
			for (let point = 0; point <= 0x10ffff; point++) {
				const char = point >= 0xd800 && point <= 0xdfff ? String.fromCharCode(point) : String.fromCodePoint(point);
				// Alone (the leading-mark rule applies) and after a letter (it does not).
				const width =
					Math.max(CommandNeutralizer.quote(char).length, CommandNeutralizer.quote(`a${char}`).length - 1) - 2;
				if (width > widest) {
					widest = width;
					widestPoint = point;
				}
			}
			assert.strictEqual(widest, 12, `widest is U+${widestPoint.toString(16)}`);
			assert.isAbove(widestPoint, 0xffff);
			// The `[` of a `##[` is one escape, six characters.
			assert.strictEqual(CommandNeutralizer.quote("##[").length - 2, 2 + 6);
			// The worst case a caller budgets for: 64 escaped supplementary code points.
			assert.strictEqual(CommandNeutralizer.quote(cp(0xe0041).repeat(64)).length, 770);
		},
		EVERY_CODE_POINT,
	);

	it("respells the [ of ##[, with what the runner skips between its characters", () => {
		assert.strictEqual(CommandNeutralizer.quote("x##[error]y"), '"x##\\u005berror]y"');
		assert.strictEqual(CommandNeutralizer.quote("##[a##[b"), '"##\\u005ba##\\u005bb"');
		// A combining mark is visible and kept, and the runner skips this one (a Hebrew accent) inside `##[`.
		assert.strictEqual(CommandNeutralizer.quote(`#${cp(0x0591)}#[`), `"#${cp(0x0591)}#\\u005b"`);
		// A bare `##` is no command and is left alone.
		assert.strictEqual(CommandNeutralizer.quote("## heading"), '"## heading"');
	});

	it("never yields a line the runner reads as a command, wherever it is placed", () => {
		const hostile = [
			"##[add-mask]x",
			"::add-mask::x",
			`${cp(0x200b)}::error::x`,
			`:${cp(0x200b)}:x`,
			`#${cp(0x200b)}#[x`,
			`#${cp(0x0591)}#${cp(0x0592)}[x`,
			`a\n::error::b`,
			`a\r##[group]b`,
			`${cp(0x85)}::x`,
		];
		for (const name of hostile) {
			const quoted = CommandNeutralizer.quote(name);
			// The control: without the quoting, each is a command on some line.
			assert.isTrue(name.split(/\r\n|\r|\n/).some(isCommand), `control: ${JSON.stringify(name)}`);
			for (const line of [quoted, `prefix ${quoted}`, `${quoted} suffix`, `#${quoted}`]) {
				assert.isFalse(isCommand(line), `${JSON.stringify(line)} is a command`);
			}
		}
	});

	it(
		"gives one line of visible characters that parses back to the input, for every code point",
		() => {
			// Every code point, lone surrogates included, alone and between letters.
			for (let point = 0; point <= 0x10ffff; point++) {
				const char = point >= 0xd800 && point <= 0xdfff ? String.fromCharCode(point) : String.fromCodePoint(point);
				const quoted = CommandNeutralizer.quote(`a${char}b`);
				if (JSON.parse(quoted) !== `a${char}b`) assert.fail(`U+${point.toString(16)} does not round-trip`);
				for (const shown of quoted) {
					if (isUnseen(shown)) assert.fail(`U+${point.toString(16)} leaves U+${shown.codePointAt(0)?.toString(16)}`);
				}
			}
		},
		EVERY_CODE_POINT,
	);
});
