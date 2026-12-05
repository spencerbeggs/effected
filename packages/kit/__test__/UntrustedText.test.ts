import { assert, describe, it } from "@effect/vitest";
import { UntrustedText } from "../src/index.js";

// Every character under test is spelled as a code point number, never as a literal: an invisible character in a test
// file is one a reviewer cannot see.
const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

const ZWNJ = c(0x200c);
const ZWJ = c(0x200d);
const VS15 = c(0xfe0e);
const VS16 = c(0xfe0f);
const E_ACUTE = c(0xe9);
const MAN = c(0x1f468);
const WOMAN = c(0x1f469);
const GIRL = c(0x1f467);
const FAMILY = `${MAN}${ZWJ}${WOMAN}${ZWJ}${GIRL}`;
const HEART = c(0x2764);
const FIRE = c(0x1f525);
const BLACK_FLAG = c(0x1f3f4);
const ELLIPSIS = c(0x2026);

const BIDI = [0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069];
const LINE_BREAKS = [0x0a, 0x0b, 0x0c, 0x0d, 0x85, 0x2028, 0x2029];
const FILLERS = [0x2800, 0x3164, 0x115f, 0x1160, 0xffa0];

/** Whether `text` holds a bidi control or a TAG character, by a scan independent of the predicates. */
const hasBidiOrTag = (text: string): boolean =>
	[...text].some((char) => {
		const cp = char.codePointAt(0) as number;
		return BIDI.includes(cp) || (cp >= 0xe0000 && cp <= 0xe007f);
	});

describe("UntrustedText.line", () => {
	it("leaves plain prose alone", () => {
		assert.strictEqual(
			UntrustedText.line("A plain sentence, with (punctuation)."),
			"A plain sentence, with (punctuation).",
		);
		assert.strictEqual(UntrustedText.line(""), "");
	});

	it("turns every C0 and C1 control character into a space", () => {
		for (const cp of [0x00, 0x07, 0x08, 0x09, 0x1b, 0x1f, 0x7f, 0x80, 0x85, 0x9b, 0x9f]) {
			assert.strictEqual(UntrustedText.line(`a${c(cp)}b`), "a b", `U+${cp.toString(16)}`);
		}
	});

	it("turns every line break into one space, U+0085, U+2028 and U+2029 included", () => {
		for (const cp of LINE_BREAKS) {
			assert.strictEqual(UntrustedText.line(`a${c(cp)}b`), "a b", `U+${cp.toString(16)}`);
		}
		assert.strictEqual(UntrustedText.line("a\r\nb\n\n\nc"), "a b c");
	});

	it("leaves the visible text of an escape sequence and drops its ESC", () => {
		assert.strictEqual(UntrustedText.line(`a${c(0x1b)}[31mb`), "a [31mb");
	});

	it("collapses white space of any kind and trims the ends", () => {
		assert.strictEqual(UntrustedText.line(`  a \t ${c(0xa0)}${c(0x3000)}${c(0x2003)} b  `), "a b");
	});

	it("removes every bidi control", () => {
		for (const cp of BIDI) {
			assert.strictEqual(UntrustedText.line(`a${c(cp)}b`), "ab", `U+${cp.toString(16)}`);
		}
	});

	it("removes every TAG character, so a subdivision flag becomes its base flag", () => {
		for (const cp of [0xe0000, 0xe0001, 0xe0020, 0xe0041, 0xe007e, 0xe007f]) {
			assert.strictEqual(UntrustedText.line(`a${c(cp)}b`), "ab", `U+${cp.toString(16)}`);
		}
		const england = `${BLACK_FLAG}${c(0xe0067, 0xe0062, 0xe0065, 0xe006e, 0xe0067, 0xe007f)}`;
		assert.strictEqual(UntrustedText.line(england), BLACK_FLAG);
	});

	it("keeps a single joiner between pictographs, with a skin tone or an emoji selector before it", () => {
		assert.strictEqual(UntrustedText.line(FAMILY), FAMILY);
		const astronaut = `${WOMAN}${c(0x1f3fd)}${ZWJ}${c(0x1f680)}`;
		assert.strictEqual(UntrustedText.line(astronaut), astronaut);
		const heartOnFire = `${HEART}${VS16}${ZWJ}${FIRE}`;
		assert.strictEqual(UntrustedText.line(heartOnFire), heartOnFire);
	});

	it("keeps a single joiner between letters outside ASCII and after a combining mark", () => {
		const persian = `${c(0x0645, 0x06cc)}${ZWNJ}${c(0x062e, 0x0648)}`;
		assert.strictEqual(UntrustedText.line(persian), persian);
		// Devanagari ka, virama, joiner, ssa: the joiner follows a combining mark.
		const conjunct = `${c(0x0915, 0x094d)}${ZWJ}${c(0x0937)}`;
		assert.strictEqual(UntrustedText.line(conjunct), conjunct);
	});

	it("removes a joiner anywhere else: in a run, at an edge, beside a space, punctuation or an ASCII letter", () => {
		assert.strictEqual(UntrustedText.line(`${E_ACUTE}${ZWJ}${ZWJ}${E_ACUTE}`), `${E_ACUTE}${E_ACUTE}`);
		assert.strictEqual(UntrustedText.line(`${E_ACUTE}${ZWJ}${ZWNJ}${ZWJ}${E_ACUTE}`), `${E_ACUTE}${E_ACUTE}`);
		assert.strictEqual(UntrustedText.line(`${ZWJ}${E_ACUTE}${ZWNJ}`), E_ACUTE);
		assert.strictEqual(UntrustedText.line(`${E_ACUTE}${ZWJ} ${E_ACUTE}`), `${E_ACUTE} ${E_ACUTE}`);
		assert.strictEqual(UntrustedText.line(`${E_ACUTE}${ZWJ}.`), `${E_ACUTE}.`);
		assert.strictEqual(UntrustedText.line(`a${ZWJ}b`), "ab");
		assert.strictEqual(UntrustedText.line(`a${ZWNJ}${E_ACUTE}`), `a${E_ACUTE}`);
	});

	it("judges a joiner after the invisible characters around it are gone", () => {
		// A zero-width space between two joiners would otherwise hide that they are a run.
		assert.strictEqual(UntrustedText.line(`${E_ACUTE}${ZWJ}${c(0x200b)}${ZWJ}${E_ACUTE}`), `${E_ACUTE}${E_ACUTE}`);
		assert.strictEqual(UntrustedText.line(`${E_ACUTE}${c(0x200b)}${ZWJ}${E_ACUTE}`), `${E_ACUTE}${ZWJ}${E_ACUTE}`);
		// A filler is a letter to Unicode, and a space here: the joiner beside it goes.
		assert.strictEqual(UntrustedText.line(`${c(0x3164)}${ZWJ}${c(0x3164)}`), "");
	});

	it("keeps one presentation selector directly after a character with an emoji form", () => {
		assert.strictEqual(UntrustedText.line(`${HEART}${VS16}`), `${HEART}${VS16}`);
		assert.strictEqual(UntrustedText.line(`${HEART}${VS15}`), `${HEART}${VS15}`);
		const keycap = `1${VS16}${c(0x20e3)}`;
		assert.strictEqual(UntrustedText.line(keycap), keycap);
		assert.strictEqual(UntrustedText.line(`${HEART}${VS16}${VS16}${VS15}`), `${HEART}${VS16}`);
	});

	it("removes a presentation selector anywhere else, and every other variation selector", () => {
		assert.strictEqual(UntrustedText.line(`x${VS16}y${VS15}`), "xy");
		assert.strictEqual(UntrustedText.line(`${VS16}x`), "x");
		for (const cp of [0xfe00, 0xfe0d, 0xe0100, 0xe01ef, 0x180b, 0x180d, 0x180f]) {
			assert.strictEqual(UntrustedText.line(`${HEART}${c(cp)}b`), `${HEART}b`, `U+${cp.toString(16)}`);
		}
	});

	it("removes the other invisible characters", () => {
		const invisible = [
			0x00ad, // soft hyphen
			0x034f, // combining grapheme joiner
			0x180e, // Mongolian vowel separator
			0x200b, // zero-width space
			0x2060, // word joiner
			0x2061, // function application
			0x2064, // invisible plus
			0x206a, // deprecated format characters
			0x206f,
			0xfeff, // byte order mark, zero-width no-break space
			0xfff9, // interlinear annotation anchor, separator, terminator
			0xfffa,
			0xfffb,
			0xfffc, // object replacement character
			0x17b4, // Khmer inherent vowels
			0x1d173, // musical format control
			0xe0080, // a reserved default-ignorable code point
		];
		for (const cp of invisible) {
			assert.strictEqual(UntrustedText.line(`a${c(cp)}b`), "ab", `U+${cp.toString(16)}`);
		}
	});

	it("leaves interlinear annotation text in plain view once its controls are gone", () => {
		assert.strictEqual(UntrustedText.line(`base${c(0xfff9)}hidden${c(0xfffa)}note${c(0xfffb)}`), "basehiddennote");
	});

	it("keeps the format characters that draw a glyph", () => {
		for (const cp of [0x0600, 0x0605, 0x06dd, 0x070f, 0x0890, 0x08e2, 0x110bd, 0x110cd]) {
			assert.strictEqual(UntrustedText.line(`a${c(cp)}b`), `a${c(cp)}b`, `U+${cp.toString(16)}`);
		}
	});

	it("turns each blank filler into a space", () => {
		for (const cp of FILLERS) {
			assert.strictEqual(UntrustedText.line(`a${c(cp)}b`), "a b", `U+${cp.toString(16)}`);
			assert.strictEqual(UntrustedText.line(`a${c(cp)}`), "a", `U+${cp.toString(16)} at the end`);
		}
	});

	it("replaces a lone surrogate with U+FFFD and leaves a pair alone", () => {
		const high = String.fromCharCode(0xd83d);
		const low = String.fromCharCode(0xdc68);
		assert.strictEqual(UntrustedText.line(`a${high}b${low}c`), `a${c(0xfffd)}b${c(0xfffd)}c`);
		assert.strictEqual(UntrustedText.line(`${low}${high}`), c(0xfffd, 0xfffd));
		assert.strictEqual(UntrustedText.line(`a${high}${low}b`), `a${MAN}b`);
		assert.isTrue(UntrustedText.line(`${high}x${low}`).isWellFormed());
	});

	it("removes private-use code points and noncharacters, and keeps the replacement character", () => {
		for (const cp of [0xe000, 0xf8ff, 0xf0000, 0x10fffd, 0xfdd0, 0xfdef, 0xfffe, 0xffff, 0x1fffe, 0x10ffff]) {
			assert.strictEqual(UntrustedText.line(`a${c(cp)}b`), "ab", `U+${cp.toString(16)}`);
		}
		assert.strictEqual(UntrustedText.line(`a${c(0xfffd)}b`), `a${c(0xfffd)}b`);
	});

	it("answers an empty string when nothing visible is left", () => {
		assert.strictEqual(UntrustedText.line(`${c(0x200b)} \n${c(0x00)}${c(0x202e)}${ZWJ}${c(0x2800)}`), "");
	});

	it("writes no bidi control and no TAG character into JSON", () => {
		const hostile = `{"note":"${c(0x202e)}safe${c(0x2066)}${c(0xe0049, 0xe0067, 0xe006e)}${c(0x200f)}"}`;
		assert.isTrue(hasBidiOrTag(JSON.stringify(hostile)), "JSON.stringify alone lets them through (control)");
		assert.isFalse(hasBidiOrTag(JSON.stringify(UntrustedText.line(hostile))));
		assert.isFalse(hasBidiOrTag(JSON.stringify({ path: UntrustedText.verbatim(hostile) })));
	});
});

describe("UntrustedText.line: the cap", () => {
	it("caps at LINE_LIMIT code units by default, the ellipsis counted", () => {
		assert.strictEqual(UntrustedText.LINE_LIMIT, 500);
		assert.strictEqual(UntrustedText.line("x".repeat(500)), "x".repeat(500));
		assert.strictEqual(UntrustedText.line("x".repeat(501)), `${"x".repeat(499)}${ELLIPSIS}`);
	});

	it("cuts to the given limit and leaves text at or under it alone", () => {
		assert.strictEqual(UntrustedText.line("abcdef", { limit: 6 }), "abcdef");
		assert.strictEqual(UntrustedText.line("abcdefg", { limit: 6 }), `abcde${ELLIPSIS}`);
		assert.strictEqual(UntrustedText.line("abcdefg", { limit: 6.9 }), `abcde${ELLIPSIS}`);
	});

	it("measures the cleaned line, not the input", () => {
		assert.strictEqual(UntrustedText.line(`  a${c(0x200b).repeat(50)}b  `, { limit: 2 }), "ab");
	});

	it("reads a limit below 1 as 1, NaN as the default and Infinity as no cap", () => {
		assert.strictEqual(UntrustedText.line("abc", { limit: 1 }), ELLIPSIS);
		assert.strictEqual(UntrustedText.line("abc", { limit: 0 }), ELLIPSIS);
		assert.strictEqual(UntrustedText.line("abc", { limit: -5 }), ELLIPSIS);
		assert.strictEqual(UntrustedText.line("x".repeat(600), { limit: Number.NaN }).length, 500);
		assert.strictEqual(UntrustedText.line("x".repeat(5000), { limit: Number.POSITIVE_INFINITY }).length, 5000);
		assert.strictEqual(UntrustedText.line("abc", { limit: undefined }), "abc");
	});

	it("never ends on half of a surrogate pair, at every cut around one", () => {
		// U+1F525 is two code units, at indexes 3 and 4.
		const text = `abc${FIRE}defgh`;
		assert.strictEqual(UntrustedText.line(text, { limit: 4 }), `abc${ELLIPSIS}`);
		assert.strictEqual(UntrustedText.line(text, { limit: 5 }), `abc${ELLIPSIS}`, "the cut would fall inside the pair");
		assert.strictEqual(UntrustedText.line(text, { limit: 6 }), `abc${FIRE}${ELLIPSIS}`);
		for (let limit = 1; limit <= text.length; limit++) {
			const out = UntrustedText.line(text, { limit });
			assert.isTrue(out.isWellFormed(), `limit ${limit}`);
			assert.isAtMost(out.length, limit);
		}
	});

	it("falls back to the start of the grapheme the cut lands in", () => {
		// FAMILY is eight code units; every cut inside the second one drops it whole.
		const text = `ab${FAMILY}${FAMILY}`;
		for (let limit = 12; limit <= 17; limit++) {
			assert.strictEqual(UntrustedText.line(text, { limit }), `ab${FAMILY}${ELLIPSIS}`, `limit ${limit}`);
		}
		const accented = `e${c(0x0301)}`.repeat(10);
		assert.strictEqual(UntrustedText.line(accented, { limit: 6 }), `${`e${c(0x0301)}`.repeat(2)}${ELLIPSIS}`);
	});

	it("cuts inside a grapheme longer than the look-back instead of dropping it", () => {
		const stacked = `e${c(0x0301).repeat(300)}`;
		const out = UntrustedText.line(stacked, { limit: 100 });
		assert.strictEqual(out, `e${c(0x0301).repeat(98)}${ELLIPSIS}`);
	});

	it("drops the space or joiner the cut would leave before the ellipsis", () => {
		assert.strictEqual(UntrustedText.line("abc defgh", { limit: 5 }), `abc${ELLIPSIS}`);
		// A non-joiner between Persian letters is a grapheme boundary on its far side: cut there, it would dangle.
		const persian = `${c(0x0645, 0x06cc)}${ZWNJ}${c(0x062e, 0x0648, 0x0627)}`;
		assert.strictEqual(UntrustedText.line(persian, { limit: 4 }), `${c(0x0645, 0x06cc)}${ELLIPSIS}`);
	});
});

describe("UntrustedText.line: idempotence", () => {
	it("gives the same line when applied to its own result", () => {
		const inputs = [
			"plain",
			`  a \n b${c(0x202e)}  `,
			FAMILY.repeat(5),
			`${E_ACUTE}${ZWJ}${ZWJ}${E_ACUTE}${c(0x200b)}${ZWJ}${E_ACUTE}`,
			`${HEART}${VS16}${VS16}${ZWJ}${FIRE}`,
			`${c(0x3164)}${ZWJ}${c(0x3164)}x${ZWJ}${c(0x2800)}`,
			`${String.fromCharCode(0xd83d)}${ZWJ}${String.fromCharCode(0xdc68)}`,
			`${c(0x0645, 0x06cc)}${ZWNJ}${c(0x062e, 0x0648, 0x0627)}`.repeat(4),
		];
		for (const input of inputs) {
			for (const limit of [1, 2, 3, 4, 5, 7, 11, 500]) {
				const once = UntrustedText.line(input, { limit });
				assert.strictEqual(UntrustedText.line(once, { limit }), once, JSON.stringify([input, limit]));
			}
		}
	});
});

describe("UntrustedText.verbatim", () => {
	it("removes line breaks, controls, bidi controls and TAG characters, to nothing", () => {
		for (const cp of [...LINE_BREAKS, 0x00, 0x09, 0x1b, 0x7f, 0x9f, ...BIDI, 0xe0000, 0xe0041, 0xe007f]) {
			assert.strictEqual(UntrustedText.verbatim(`a${c(cp)}b`), "ab", `U+${cp.toString(16)}`);
		}
	});

	it("collapses and trims nothing, and cuts nothing", () => {
		assert.strictEqual(UntrustedText.verbatim("  My  notes .md  "), "  My  notes .md  ");
		assert.strictEqual(UntrustedText.verbatim("x".repeat(5000)).length, 5000);
		assert.strictEqual(UntrustedText.verbatim(""), "");
	});

	it("keeps everything else a real name can hold", () => {
		const kept = [
			`a${ZWJ}b`,
			`a${ZWNJ}b`,
			FAMILY,
			`${HEART}${VS16}`,
			`a${c(0xfeff)}b`,
			`a${c(0x00ad)}b`,
			`a${c(0x200b)}b`,
			`a${c(0x2800)}b`,
			`a${c(0x3164)}b`,
			`a${c(0xa0)}b`,
			`a${c(0xe000)}b`,
			`a${c(0xfff9)}b`,
			`a${String.fromCharCode(0xd83d)}b`,
		];
		for (const name of kept) {
			assert.strictEqual(UntrustedText.verbatim(name), name, JSON.stringify(name));
		}
	});

	it("gives the same name when applied to its own result", () => {
		const once = UntrustedText.verbatim(`a${c(0x202e)}${c(0x0a)}b${c(0xe0041)}  c`);
		assert.strictEqual(once, "ab  c");
		assert.strictEqual(UntrustedText.verbatim(once), once);
	});
});

describe("UntrustedText predicates", () => {
	it("name the classes by code point", () => {
		assert.isTrue(UntrustedText.isControl(0x09));
		assert.isTrue(UntrustedText.isControl(0x7f));
		assert.isTrue(UntrustedText.isControl(0x9f));
		assert.isFalse(UntrustedText.isControl(0x20));
		assert.isFalse(UntrustedText.isControl(0xa0));
		assert.deepStrictEqual(
			LINE_BREAKS.map(UntrustedText.isLineBreak),
			LINE_BREAKS.map(() => true),
		);
		assert.isFalse(UntrustedText.isLineBreak(0x09));
		assert.deepStrictEqual(
			BIDI.map(UntrustedText.isBidiControl),
			BIDI.map(() => true),
		);
		assert.isFalse(UntrustedText.isBidiControl(0x200d));
		assert.isTrue(UntrustedText.isTag(0xe0000));
		assert.isTrue(UntrustedText.isTag(0xe007f));
		assert.isFalse(UntrustedText.isTag(0xe0080));
		assert.deepStrictEqual(
			FILLERS.map(UntrustedText.isBlankFiller),
			FILLERS.map(() => true),
		);
		assert.isTrue(UntrustedText.isJoiner(0x200c));
		assert.isTrue(UntrustedText.isJoiner(0x200d));
		assert.isFalse(UntrustedText.isJoiner(0x200b));
		assert.isTrue(UntrustedText.isPresentationSelector(0xfe0f));
		assert.isFalse(UntrustedText.isPresentationSelector(0xfe0d));
	});

	it("isInvisible is false for what line judges by context or turns into a space, and for no code point at all", () => {
		assert.isTrue(UntrustedText.isInvisible(0x200b));
		assert.isTrue(UntrustedText.isInvisible(0x202e));
		assert.isTrue(UntrustedText.isInvisible(0xe0041));
		assert.isTrue(UntrustedText.isInvisible(0xfe00));
		assert.isTrue(UntrustedText.isInvisible(0xe000));
		for (const cp of [0x200c, 0x200d, 0xfe0e, 0xfe0f, ...FILLERS, 0x0a, 0x20, 0x41, 0x0600, 0xd800, 0xfffd]) {
			assert.isFalse(UntrustedText.isInvisible(cp), `U+${cp.toString(16)}`);
		}
		assert.isFalse(UntrustedText.isInvisible(1.5));
		for (const notACodePoint of [-1, 0x110000, Number.NaN, Number.POSITIVE_INFINITY]) {
			assert.isFalse(UntrustedText.isInvisible(notACodePoint), String(notACodePoint));
			assert.isFalse(UntrustedText.isControl(notACodePoint), String(notACodePoint));
			assert.isFalse(UntrustedText.isTag(notACodePoint), String(notACodePoint));
		}
	});

	it("agree with line and verbatim on every code point", () => {
		// The grid: each code point between two letters outside ASCII, where a lone joiner is kept.
		const mismatches: Array<string> = [];
		let removedByVerbatim = 0;
		let removedByLine = 0;
		for (let cp = 0; cp <= 0x10ffff; cp++) {
			if (cp >= 0xd800 && cp <= 0xdfff) continue;
			const char = c(cp);
			const unsafe =
				UntrustedText.isControl(cp) ||
				UntrustedText.isLineBreak(cp) ||
				UntrustedText.isBidiControl(cp) ||
				UntrustedText.isTag(cp);
			if ((UntrustedText.verbatim(char) === "") !== unsafe) mismatches.push(`verbatim U+${cp.toString(16)}`);
			if (unsafe) removedByVerbatim++;

			const expected =
				UntrustedText.isInvisible(cp) || UntrustedText.isPresentationSelector(cp)
					? `${E_ACUTE}${E_ACUTE}`
					: UntrustedText.isControl(cp) || UntrustedText.isBlankFiller(cp) || /^\s$/u.test(char)
						? `${E_ACUTE} ${E_ACUTE}`
						: `${E_ACUTE}${char}${E_ACUTE}`;
			if (UntrustedText.line(`${E_ACUTE}${char}${E_ACUTE}`) !== expected) mismatches.push(`line U+${cp.toString(16)}`);
			if (expected === `${E_ACUTE}${E_ACUTE}`) removedByLine++;
			// Everything verbatim removes, line removes or spaces: the prose form is never the weaker one.
			if (unsafe && expected.length === 3 && expected !== `${E_ACUTE} ${E_ACUTE}`)
				mismatches.push(`weaker U+${cp.toString(16)}`);
		}
		assert.deepStrictEqual(mismatches, []);
		// 65 controls, U+2028, U+2029, 12 bidi controls and 128 TAG characters.
		assert.strictEqual(removedByVerbatim, 65 + 2 + 12 + 128);
		assert.isAbove(removedByLine, 137_000, "the private-use planes alone are 137,468 code points");
	});
});
