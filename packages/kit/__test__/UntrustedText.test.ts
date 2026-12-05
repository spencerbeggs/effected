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

describe("UntrustedText.line: preserved white space", () => {
	const preserve = (text: string, limit: number = Number.POSITIVE_INFINITY): string =>
		UntrustedText.line(text, { limit, whitespace: "preserve" });
	const collapse = (text: string): string => UntrustedText.line(text, { limit: Number.POSITIVE_INFINITY });
	/** The cleaner this mode replaces: split on a space and clean each word on its own. */
	const perWord = (text: string): string => text.split(" ").map(collapse).join(" ");

	const ROW = "  alpha     draft    2 files  ";
	const HOSTILE_ROW = [
		`  al${c(0x202e)}pha`, // a bidi override inside a word
		`    dr${c(0xe0041, 0xe0042)}aft`, // TAG characters spelling hidden ASCII
		`   2${c(0x200b)} fi${c(0xfeff)}les`, // a zero-width space and a BOM
		`  a${c(0x1b)}[31mb`, // an escape sequence
		`  c\nd  `, // a line feed
	].join("");

	it("keeps a padded row's columns: every space, both ends", () => {
		assert.strictEqual(preserve(ROW), ROW);
		assert.strictEqual(UntrustedText.line(ROW), "alpha draft 2 files");
		assert.strictEqual(preserve("   "), "   ");
		assert.strictEqual(preserve(""), "");
	});

	it("is the default mode when the option is absent, undefined or collapse", () => {
		for (const text of [ROW, HOSTILE_ROW, `a \t ${c(0xa0)} b`]) {
			const expected = UntrustedText.line(text);
			assert.strictEqual(UntrustedText.line(text, {}), expected);
			assert.strictEqual(UntrustedText.line(text, { whitespace: undefined }), expected);
			assert.strictEqual(UntrustedText.line(text, { whitespace: "collapse" }), expected);
		}
	});

	it("neutralises hostile content inside a padded row and keeps the padding", () => {
		assert.strictEqual(preserve(HOSTILE_ROW), "  alpha    draft   2 files  a [31mb  c d  ");
	});

	it("differs from the default mode in white space alone", () => {
		for (const text of [ROW, HOSTILE_ROW, `${c(0x2800)} a${c(0x0a, 0x0d)}b ${FAMILY} ${c(0x3000)}`, "   "]) {
			const kept = preserve(text);
			assert.strictEqual(collapse(kept), collapse(text));
			assert.strictEqual(kept.replace(/ +/g, " ").trim(), collapse(text));
			assert.isFalse(hasBidiOrTag(kept));
			for (const char of kept) {
				const cp = char.codePointAt(0) as number;
				assert.isFalse(UntrustedText.isControl(cp) || UntrustedText.isLineBreak(cp) || UntrustedText.isInvisible(cp));
			}
		}
	});

	it("turns each control, line break and blank filler into one space, one for one", () => {
		for (const cp of [0x00, 0x09, 0x1b, 0x7f, 0x85, 0x9b, ...LINE_BREAKS, ...FILLERS]) {
			assert.strictEqual(preserve(`a${c(cp)}b`), "a b", `U+${cp.toString(16)}`);
			assert.strictEqual(preserve(`a ${c(cp, cp)} b`), "a    b", `U+${cp.toString(16)}`);
		}
		assert.strictEqual(preserve("a\r\nb"), "a  b");
	});

	it("turns each white-space character that is not a space into one space", () => {
		const others = [0xa0, 0x1680, 0x2000, 0x2003, 0x200a, 0x202f, 0x205f, 0x3000];
		for (const cp of others) {
			assert.strictEqual(preserve(`a${c(cp)}b`), "a b", `U+${cp.toString(16)}`);
			assert.strictEqual(preserve(`${c(cp)}a${c(cp, cp)}`), " a  ", `U+${cp.toString(16)}`);
		}
		// Nothing but U+0020 is left as white space.
		assert.isFalse(/[^\S ]/u.test(preserve(`${c(...others)}\t\n x`)));
	});

	it("removes a joiner or a selector beside padding, as the default mode does", () => {
		assert.strictEqual(preserve(`${E_ACUTE}${ZWJ}  ${ZWNJ}${E_ACUTE}`), `${E_ACUTE}  ${E_ACUTE}`);
		assert.strictEqual(preserve(`a ${VS16} b${VS15}`), "a  b");
		assert.strictEqual(preserve(`  ${FAMILY}  ${HEART}${VS16}  `), `  ${FAMILY}  ${HEART}${VS16}  `);
	});

	it("answers what cleaning each word on its own answers, for a row padded with spaces", () => {
		for (const text of [ROW, `  al${c(0x202e)}pha   dr${c(0xe0041)}aft  ${c(0x200b)}x${ZWJ}  a${c(0x1b)}[31mb c\nd `]) {
			assert.strictEqual(preserve(text), perWord(text));
		}
		// The two part where a word is, or ends in, a character that becomes a space: cleaned alone it is trimmed
		// away, and here it holds its place.
		assert.strictEqual(perWord("a \t b\n c"), "a  b c");
		assert.strictEqual(preserve("a \t b\n c"), "a   b  c");
	});

	it("caps the whole row, padding counted, and keeps the spaces before the ellipsis", () => {
		assert.strictEqual(preserve("  ab      cd", 6), `  ab ${ELLIPSIS}`);
		assert.strictEqual(preserve("abc       def", 8), `abc    ${ELLIPSIS}`);
		assert.strictEqual(UntrustedText.line("abc       def x", { limit: 8 }), `abc def${ELLIPSIS}`);
		assert.strictEqual(preserve("          x", 4), `   ${ELLIPSIS}`);
		assert.strictEqual(preserve("    ", 4), "    ");
		assert.strictEqual(preserve("  ab  ", 1), ELLIPSIS);
		assert.strictEqual(preserve(" ".repeat(600), UntrustedText.LINE_LIMIT).length, UntrustedText.LINE_LIMIT);
		assert.strictEqual(UntrustedText.line(" ".repeat(600), { whitespace: "preserve" }).length, 500);
	});

	it("never leaves a joiner, half a pair or half a grapheme before the ellipsis", () => {
		// The cut lands after the joiner of a kept pair: the joiner goes, the spaces before the letter stay.
		assert.strictEqual(preserve(`  ${E_ACUTE}${ZWJ}${E_ACUTE}${E_ACUTE}`, 5), `  ${E_ACUTE}${ELLIPSIS}`);
		assert.strictEqual(preserve(`  ${MAN}${MAN}`, 4), `  ${ELLIPSIS}`);
		assert.strictEqual(preserve(`  ${FAMILY} x`, 6), `  ${ELLIPSIS}`);
	});

	it("is idempotent, cut or not", () => {
		for (const text of [ROW, HOSTILE_ROW, `  ${E_ACUTE}${ZWJ}${E_ACUTE}${E_ACUTE}   `, `${c(0xa0)}\t x ${FAMILY}  `]) {
			for (const limit of [1, 2, 3, 5, 8, 13, 40, Number.POSITIVE_INFINITY]) {
				const once = preserve(text, limit);
				assert.strictEqual(preserve(once, limit), once, `limit ${limit}`);
				assert.isAtMost(once.length, limit);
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

describe("UntrustedText.block", () => {
	const RLM = c(0x200f);
	const HEBREW = c(0x5e9, 0x5dc, 0x5d5, 0x5dd);
	const PERSIAN = `${c(0x645, 0x6cc)}${ZWNJ}${c(0x62e, 0x648, 0x627, 0x647, 0x645)}`;
	const REPLACEMENT = c(0xfffd);

	it("returns plain text, its tabs, line breaks and spacing as given", () => {
		const table = "name\tstatus\r\n  first    ok  \n\n  second   failed\n";
		assert.strictEqual(UntrustedText.block(table), table);
		assert.strictEqual(UntrustedText.block(""), "");
	});

	it("keeps every space of any kind, collapsing and trimming nothing", () => {
		const text = `  a${c(0xa0)}${c(0xa0)}b${c(0x3000)}c${c(0x2003)}  ${E_ACUTE}  `;
		assert.strictEqual(UntrustedText.block(text), text);
	});

	it("removes bidi embeddings, overrides and isolates", () => {
		for (const cp of [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]) {
			assert.strictEqual(UntrustedText.block(`a${c(cp)}b`), "ab", `U+${cp.toString(16)}`);
			assert.strictEqual(UntrustedText.block(`${HEBREW}${c(cp)}b`), `${HEBREW}b`, `U+${cp.toString(16)} beside Hebrew`);
		}
	});

	it("keeps one bidi mark per run on a line with a right-to-left letter, and none on any other line", () => {
		for (const cp of [0x200e, 0x200f, 0x061c]) {
			const mark = c(cp);
			assert.strictEqual(UntrustedText.block(`a${mark}!`), "a!", `U+${cp.toString(16)} in left-to-right text`);
			assert.strictEqual(UntrustedText.block(`${HEBREW}${mark}!`), `${HEBREW}${mark}!`, `U+${cp.toString(16)} kept`);
			assert.strictEqual(
				UntrustedText.block(`${HEBREW}${mark}${mark}${RLM}!`),
				`${HEBREW}${mark}!`,
				"a run is one mark",
			);
		}
		// The rule is per line: the Hebrew on the first line licenses nothing on the second or the third.
		assert.strictEqual(UntrustedText.block(`${HEBREW}${RLM}.\na${RLM}.\r\nb${RLM}`), `${HEBREW}${RLM}.\na.\r\nb`);
		// A lone carriage return ends no line: it is a space, and what follows it is on the same line.
		assert.strictEqual(UntrustedText.block(`a${RLM}.\r${HEBREW}`), `a${RLM}. ${HEBREW}`);
		// An override removed from between two marks leaves a run, which is still one mark.
		assert.strictEqual(UntrustedText.block(`${HEBREW}${RLM}${c(0x202e)}${RLM}x`), `${HEBREW}${RLM}x`);
	});

	it("removes TAG characters, zero-width and other invisible characters", () => {
		for (const cp of [0xe0001, 0xe0041, 0xe007f, 0x200b, 0x2060, 0xfeff, 0x00ad, 0x2061, 0x034f, 0x180e, 0xfff9]) {
			assert.strictEqual(UntrustedText.block(`a${c(cp)}b`), "ab", `U+${cp.toString(16)}`);
		}
		// A subdivision flag is its base once the TAGs are gone.
		assert.strictEqual(UntrustedText.block(`${BLACK_FLAG}${c(0xe0067, 0xe0062, 0xe007f)}`), BLACK_FLAG);
	});

	it("keeps a joiner and a presentation selector only where they do their work", () => {
		assert.strictEqual(UntrustedText.block(FAMILY), FAMILY);
		assert.strictEqual(UntrustedText.block(PERSIAN), PERSIAN);
		assert.strictEqual(UntrustedText.block(`${HEART}${VS16}${ZWJ}${FIRE}`), `${HEART}${VS16}${ZWJ}${FIRE}`);
		assert.strictEqual(UntrustedText.block(`${HEART}${VS15}`), `${HEART}${VS15}`);
		assert.strictEqual(UntrustedText.block(`a${ZWJ}b${ZWNJ} c`), "ab c");
		assert.strictEqual(UntrustedText.block(`a${VS16}${VS15}`), "a");
		assert.strictEqual(UntrustedText.block(`${E_ACUTE}${ZWJ}${ZWJ}${E_ACUTE}`), `${E_ACUTE}${E_ACUTE}`);
	});

	it("removes every variation selector but the two presentation selectors", () => {
		for (const cp of [0xfe00, 0xfe0d, 0xe0100, 0xe01ef, 0x180b]) {
			assert.strictEqual(UntrustedText.block(`${c(0x845b)}${c(cp)}x`), `${c(0x845b)}x`, `U+${cp.toString(16)}`);
		}
	});

	it("keeps tab, line feed and a CR LF line end, turns the other line breaks to a space, removes other controls", () => {
		assert.strictEqual(UntrustedText.block(`a\tb\nc\r\nd${E_ACUTE}`), `a\tb\nc\r\nd${E_ACUTE}`);
		for (const cp of [0x0b, 0x0c, 0x85, 0x2028, 0x2029]) {
			assert.strictEqual(UntrustedText.block(`a${c(cp)}b`), "a b", `U+${cp.toString(16)}`);
		}
		for (const cp of [0x00, 0x07, 0x08, 0x1b, 0x7f, 0x80, 0x9b, 0x9f]) {
			assert.strictEqual(UntrustedText.block(`a${c(cp)}b`), "ab", `U+${cp.toString(16)}`);
		}
	});

	it("turns a Hangul filler to a space and keeps the braille blank", () => {
		for (const cp of [0x3164, 0x115f, 0x1160, 0xffa0]) {
			assert.strictEqual(UntrustedText.block(`a${c(cp)}b`), "a b", `U+${cp.toString(16)}`);
		}
		assert.strictEqual(UntrustedText.block(`${c(0x2800)}::a${c(0x2800)}b`), `${c(0x2800)}::a${c(0x2800)}b`);
	});

	it("keeps private-use code points, unassigned code points and the object replacement character", () => {
		const text = `${c(0xe0b0)}${c(0xf8ff)}${c(0xf0001)}${c(0x10fffd)}${c(0x0378)}${c(0xfffc)}`;
		assert.strictEqual(UntrustedText.block(text), text);
		// The stronger form removes the private-use ones.
		assert.strictEqual(UntrustedText.line(`a${c(0xe0b0)}b`), "ab");
	});

	it("replaces a lone surrogate and a noncharacter with U+FFFD, and never touches a valid pair", () => {
		const high = String.fromCharCode(0xd83d);
		const low = String.fromCharCode(0xdc68);
		assert.strictEqual(UntrustedText.block(`a${high}b${low}c`), `a${REPLACEMENT}b${REPLACEMENT}c`);
		assert.strictEqual(UntrustedText.block(`${high}${low}`), MAN);
		for (const cp of [0xfdd0, 0xfdef, 0xfffe, 0xffff, 0x1fffe, 0x10ffff]) {
			assert.strictEqual(UntrustedText.block(`a${c(cp)}b`), `a${REPLACEMENT}b`, `U+${cp.toString(16)}`);
		}
		assert.isTrue(UntrustedText.block(`${low}${high}${c(0x202e)}`).isWellFormed());
	});

	it("keeps the format characters that draw a glyph, and stacked combining marks", () => {
		const text = `${c(0x0600)}123 ${c(0x06dd)} e${c(0x0301).repeat(5)}`;
		assert.strictEqual(UntrustedText.block(text), text);
	});

	it("does not remove an escape sequence as a unit: the ESC goes and its text stays", () => {
		assert.strictEqual(UntrustedText.block(`a${c(0x1b)}[31mb`), "a[31mb");
	});

	it("leaves no bidi control but a mark, and no TAG, in a mixed hostile text", () => {
		const out = UntrustedText.block(`${HEBREW}${RLM}${c(0x202e)}x${c(0xe0041)}\n${c(0x2066)}y${c(0x200e)}${c(0x200b)}`);
		assert.strictEqual(out, `${HEBREW}${RLM}x\ny`);
	});
});

describe("UntrustedText.marker", () => {
	it("writes a code point as <U+ and at least four upper-case hexadecimal digits", () => {
		assert.strictEqual(UntrustedText.marker(0x202e), "<U+202E>");
		assert.strictEqual(UntrustedText.marker(0x0b), "<U+000B>");
		assert.strictEqual(UntrustedText.marker(0xad), "<U+00AD>");
		assert.strictEqual(UntrustedText.marker(0xe0041), "<U+E0041>");
		assert.strictEqual(UntrustedText.marker(0x10ffff), "<U+10FFFF>");
		assert.strictEqual(UntrustedText.marker(0xd83d), "<U+D83D>");
	});

	it("is ASCII, ten code units at most, and holds nothing reveal would mark, for every code point", () => {
		const SHAPE = /^<U\+[0-9A-F]{4,6}>$/;
		const wrong: Array<string> = [];
		for (let cp = 0; cp <= 0x10ffff; cp++) {
			const marker = UntrustedText.marker(cp);
			if (!SHAPE.test(marker) || UntrustedText.block(marker, { invisible: "reveal" }) !== marker) {
				wrong.push(cp.toString(16));
			}
		}
		assert.deepStrictEqual(wrong, []);
	});

	it("control: a marker that held the character itself would be marked again", () => {
		const wrongMarker = (cp: number): string => `[${c(cp)}]`;
		assert.notStrictEqual(UntrustedText.block(wrongMarker(0x202e), { invisible: "reveal" }), wrongMarker(0x202e));
	});
});

describe("UntrustedText.block with invisible: reveal", () => {
	const reveal = (text: string): string => UntrustedText.block(text, { invisible: "reveal" });
	const HEBREW = c(0x5e9, 0x5dc, 0x5d5, 0x5dd);

	it("writes a marker for everything the default removes", () => {
		for (const cp of [
			0x202a, 0x202e, 0x2066, 0x2069, 0x200b, 0x2060, 0xfeff, 0xad, 0xe0041, 0xfe00, 0xe0100, 0x07, 0x1b,
		]) {
			assert.strictEqual(reveal(`a${c(cp)}b`), `a${UntrustedText.marker(cp)}b`, cp.toString(16));
			assert.strictEqual(UntrustedText.block(`a${c(cp)}b`), "ab", `control: U+${cp.toString(16)} is removed`);
		}
	});

	it("writes a marker for everything the default turns to a space or to U+FFFD", () => {
		for (const cp of [0x0b, 0x0c, 0x85, 0x2028, 0x2029, 0x3164, 0x115f, 0x1160, 0xffa0, 0xfdd0, 0xfdd1, 0xffff]) {
			assert.strictEqual(reveal(`a${c(cp)}b`), `a${UntrustedText.marker(cp)}b`, cp.toString(16));
		}
		assert.strictEqual(reveal(`a${String.fromCharCode(0xd83d)}b`), "a<U+D83D>b");
		assert.strictEqual(reveal(`a${String.fromCharCode(0xdc68)}b`), "a<U+DC68>b");
	});

	it("marks a stray joiner, selector or bidi mark, and leaves one that does its work unmarked", () => {
		assert.strictEqual(reveal(`a${ZWJ}b`), "a<U+200D>b");
		assert.strictEqual(reveal(`a${VS16}`), "a<U+FE0F>");
		assert.strictEqual(reveal(`a${c(0x200f)}!`), "a<U+200F>!");
		assert.strictEqual(reveal(FAMILY), FAMILY);
		assert.strictEqual(reveal(`${HEART}${VS16}`), `${HEART}${VS16}`);
		assert.strictEqual(reveal(`${HEBREW}${c(0x200f)}!`), `${HEBREW}${c(0x200f)}!`);
		// The first mark of a run is the one kept; the rest are marked.
		assert.strictEqual(reveal(`${HEBREW}${c(0x200f)}${c(0x200e)}!`), `${HEBREW}${c(0x200f)}<U+200E>!`);
	});

	it("leaves what the default leaves: layout, private-use glyphs, the braille blank, plain text", () => {
		const text = `name\tstatus\r\n  ${c(0xe0b0)} ${c(0x2800)}::x ${E_ACUTE}\n`;
		assert.strictEqual(reveal(text), text);
		assert.strictEqual(reveal("<U+202E> typed by hand"), "<U+202E> typed by hand");
	});

	it("marks a joiner whose only neighbour was itself marked: reveal marks at least what removal changes", () => {
		// Removal takes the zero-width space first and the joiner then stands between two letters; revealed, the
		// joiner stands beside a marker, which is no letter.
		const text = `${E_ACUTE}${c(0x200b)}${ZWJ}${E_ACUTE}`;
		assert.strictEqual(UntrustedText.block(text), `${E_ACUTE}${ZWJ}${E_ACUTE}`);
		assert.strictEqual(reveal(text), `${E_ACUTE}<U+200B><U+200D>${E_ACUTE}`);
	});

	it("is unchanged by a second reveal and by the default", () => {
		const once = reveal(`a${c(0x202e)}${ZWJ}${c(0x2028)}${HEBREW}${c(0x200f)}${c(0x200f)}${c(0xffff)}`);
		assert.strictEqual(reveal(once), once);
		assert.strictEqual(UntrustedText.block(once), once);
	});
});

describe("UntrustedText.revealed", () => {
	it("gives the kept text and each marker apart, and joins to what block reveals", () => {
		const text = `a${c(0x202e)}b${c(0xe0041)}${c(0x200b)}`;
		assert.deepStrictEqual(UntrustedText.revealed(text), [
			{ text: "a" },
			{ text: "<U+202E>", codePoint: 0x202e },
			{ text: "b" },
			{ text: "<U+E0041>", codePoint: 0xe0041 },
			{ text: "<U+200B>", codePoint: 0x200b },
		]);
	});

	it("tells a marker from the same characters typed into the text", () => {
		assert.deepStrictEqual(UntrustedText.revealed(`<U+202E>${c(0x202e)}`), [
			{ text: "<U+202E>" },
			{ text: "<U+202E>", codePoint: 0x202e },
		]);
	});

	it("marks the two noncharacters it brackets with when the text holds them itself", () => {
		const text = `${c(0xfdd0)}<U+0041>${c(0xfdd1)}`;
		assert.deepStrictEqual(UntrustedText.revealed(text), [
			{ text: "<U+FDD0>", codePoint: 0xfdd0 },
			{ text: "<U+0041>" },
			{ text: "<U+FDD1>", codePoint: 0xfdd1 },
		]);
		assert.strictEqual(UntrustedText.block(text, { invisible: "reveal" }), "<U+FDD0><U+0041><U+FDD1>");
	});

	it("is no piece for empty text and one piece for text with nothing to reveal", () => {
		assert.deepStrictEqual(UntrustedText.revealed(""), []);
		assert.deepStrictEqual(UntrustedText.revealed("plain"), [{ text: "plain" }]);
		assert.deepStrictEqual(UntrustedText.revealed(E_ACUTE), [{ text: E_ACUTE }]);
	});
});

describe("UntrustedText.block with invisible: keep", () => {
	const keep = (text: string): string => UntrustedText.block(text, { invisible: "keep" });

	it("returns bidi controls, isolates, invisible characters, TAGs, fillers and lone surrogates as given", () => {
		const text = [0x202e, 0x2066, 0x2069, 0x200b, 0xfeff, 0xad, 0xe0041, 0xfe00, 0x200d, 0x2028, 0x3164, 0xffff, 0x200f]
			.map((cp) => `a${c(cp)}`)
			.join("");
		assert.strictEqual(keep(text), text);
		assert.strictEqual(keep(`a${String.fromCharCode(0xd83d)}b`), `a${String.fromCharCode(0xd83d)}b`);
	});

	it("still applies the control rule: the exemption is for the invisible and bidi classes alone", () => {
		assert.strictEqual(keep(`a${c(0x1b)}[31mb${c(0x07)}${c(0x9b)}c\td\r\ne`), "a[31mbc\td\r\ne");
		for (const cp of [0x0b, 0x0c, 0x85]) assert.strictEqual(keep(`a${c(cp)}b`), "a b", cp.toString(16));
	});

	it("is unchanged by a second pass", () => {
		const once = keep(`a${c(0x1b)}${c(0x202e)}${c(0x0b)}${c(0x200b)}`);
		assert.strictEqual(keep(once), once);
	});
});

describe("bidi isolates are not kept by the default, balanced or not", () => {
	const HEBREW = c(0x5e9, 0x5dc, 0x5d5, 0x5dd);
	const RLI = c(0x2067);
	const LRI = c(0x2066);
	const FSI = c(0x2068);
	const PDI = c(0x2069);

	// Inside a right-to-left isolate the bidi algorithm draws a number before a Latin word that follows it in the
	// text, and draws nested left-to-right isolates in the opposite order. Each of these is balanced and properly
	// nested, stands on a line with a right-to-left letter, and would show Latin text in an order it is not stored in.
	const REORDERING: ReadonlyArray<readonly [name: string, text: string, without: string]> = [
		["a number and a word in one pair", `${HEBREW} ${RLI}123 abc${PDI}`, `${HEBREW} 123 abc`],
		[
			"two nested pairs swapped by the pair around them",
			`${HEBREW} ${RLI}${LRI}first${PDI} ${LRI}second${PDI}${PDI}`,
			`${HEBREW} first second`,
		],
		["a first-strong isolate", `${HEBREW} ${FSI}${HEBREW} 1 abc${PDI}`, `${HEBREW} ${HEBREW} 1 abc`],
	];

	for (const [name, text, without] of REORDERING) {
		it(`${name}: removed by default, marked by reveal, returned by keep`, () => {
			assert.strictEqual(UntrustedText.block(text), without);
			assert.notInclude(UntrustedText.block(text, { invisible: "reveal" }), RLI);
			assert.notInclude(UntrustedText.block(text, { invisible: "reveal" }), PDI);
			assert.include(UntrustedText.block(text, { invisible: "reveal" }), "<U+2069>");
			assert.strictEqual(UntrustedText.block(text, { invisible: "keep" }), text);
		});
	}

	it("the letters, the joiners and one direction mark of right-to-left text survive without them", () => {
		const label = `${HEBREW}${c(0x200f)} (${c(0x645, 0x6cc)}${ZWNJ}${c(0x62e)}) 12`;
		assert.strictEqual(UntrustedText.block(`${RLI}${label}${PDI}`), label);
	});
});

describe("UntrustedText.line with invisible: reveal", () => {
	const whole = { invisible: "reveal", limit: Number.POSITIVE_INFINITY } as const;

	it("marks what line removes, private-use code points and fillers included", () => {
		assert.strictEqual(UntrustedText.line(`a${c(0x202e)}b`, whole), "a<U+202E>b");
		assert.strictEqual(UntrustedText.line(`a${c(0xe0b0)}b`, whole), "a<U+E0B0>b");
		assert.strictEqual(UntrustedText.line(`a${c(0x2800)}b`, whole), "a<U+2800>b");
		assert.strictEqual(UntrustedText.line(`a${c(0x07)}b`, whole), "a<U+0007>b");
		assert.strictEqual(UntrustedText.line(`a${ZWJ}b`, whole), "a<U+200D>b");
		assert.strictEqual(UntrustedText.line(`a${String.fromCharCode(0xd83d)}b`, whole), "a<U+D83D>b");
		assert.strictEqual(UntrustedText.line(FAMILY, whole), FAMILY);
	});

	it("still folds a line break and a tab to a space, and still collapses white space", () => {
		assert.strictEqual(UntrustedText.line(`a\n\tb${c(0x85)}c${c(0x2028)}  d `, whole), "a b c d");
		assert.strictEqual(
			UntrustedText.line(`  a\tb${c(0x200b)}  `, { ...whole, whitespace: "preserve" }),
			"  a b<U+200B>  ",
		);
	});

	it("counts the markers in the limit and never cuts inside one", () => {
		const text = `ab${c(0x202e)}cd${c(0xe0041)}ef`;
		const full = "ab<U+202E>cd<U+E0041>ef";
		assert.strictEqual(UntrustedText.line(text, whole), full);
		for (let limit = 1; limit <= full.length + 1; limit++) {
			const cut = UntrustedText.line(text, { invisible: "reveal", limit });
			assert.isAtMost(cut.length, limit, `limit ${limit}`);
			if (cut === full) continue;
			assert.isTrue(cut.endsWith(ELLIPSIS), `limit ${limit}`);
			const body = cut.slice(0, -1);
			assert.isTrue(full.startsWith(body), `limit ${limit}`);
			// Whatever is kept ends on a whole marker or outside one.
			assert.notMatch(body, /<[^>]*$/, `limit ${limit}: ${cut}`);
		}
	});

	it("control: the same cut without the marker rule would leave half a marker", () => {
		const full = "ab<U+202E>cd";
		assert.match(`${full.slice(0, 5)}`, /<[^>]*$/);
		assert.strictEqual(UntrustedText.line(`ab${c(0x202e)}cd`, { invisible: "reveal", limit: 6 }), `ab${ELLIPSIS}`);
	});

	it("is unchanged by a second pass at the same limit, and by block", () => {
		for (const limit of [5, 12, 40]) {
			const once = UntrustedText.line(`ab${c(0x202e)}cd ${c(0xe0b0)} ${FAMILY}`, { invisible: "reveal", limit });
			assert.strictEqual(UntrustedText.line(once, { invisible: "reveal", limit }), once);
			assert.strictEqual(UntrustedText.block(once, { invisible: "reveal" }), once);
		}
	});
});

describe("UntrustedText.line with invisible: reveal, a cut beside a combining mark", () => {
	it("drops the whole marker when the character after its closing bracket is a combining mark", () => {
		// The mark joins the marker's last character into one grapheme, so the cut moves back into the marker.
		const text = `ab${c(0x2069)}${c(0x94d)}cdef`;
		assert.strictEqual(UntrustedText.line(text, { invisible: "reveal", limit: 11 }), `ab${ELLIPSIS}`);
	});

	it("keeps two bidi marks a marker stands between, where removal keeps the first", () => {
		const text = `${c(0x5d0)}${c(0x61c)}${c(0x200b)}${c(0x200f)}`;
		assert.strictEqual(UntrustedText.block(text), `${c(0x5d0)}${c(0x61c)}`);
		assert.strictEqual(
			UntrustedText.block(text, { invisible: "reveal" }),
			`${c(0x5d0)}${c(0x61c)}<U+200B>${c(0x200f)}`,
		);
	});
});

describe("a carriage return that is not part of a CR LF line end", () => {
	const CR = c(0x0d);
	const LF = c(0x0a);

	it("is a space by default and under keep: what follows it cannot overwrite the start of the line", () => {
		assert.strictEqual(UntrustedText.block(`safe text${CR}EVIL`), "safe text EVIL");
		assert.strictEqual(
			UntrustedText.block(`safe text${CR}EVIL${E_ACUTE}`, { invisible: "keep" }),
			`safe text EVIL${E_ACUTE}`,
		);
		assert.strictEqual(UntrustedText.block(`a${CR}${CR}${CR}b${CR}`), "a   b ");
	});

	it("is marked under reveal, each one", () => {
		assert.strictEqual(UntrustedText.block(`a${CR}${CR}b`, { invisible: "reveal" }), "a<U+000D><U+000D>b");
		assert.strictEqual(UntrustedText.block(`a${CR}`, { invisible: "reveal" }), "a<U+000D>");
	});

	it("as a CR LF line end it is kept, unmarked, under every treatment", () => {
		const text = `a${CR}${LF}b${CR}${LF}${E_ACUTE}`;
		for (const invisible of ["remove", "reveal", "keep"] as const) {
			assert.strictEqual(UntrustedText.block(text, { invisible }), text, invisible);
		}
		assert.strictEqual(UntrustedText.block(`a${CR}${CR}${LF}b${E_ACUTE}`), `a ${CR}${LF}b${E_ACUTE}`);
	});

	it("a carriage return and a line feed with only removed characters between them are a line end", () => {
		assert.strictEqual(UntrustedText.block(`a${CR}${c(0x200b)}${c(0x07)}${LF}b`), `a${CR}${LF}b`);
		assert.strictEqual(
			UntrustedText.block(`a${CR}${c(0x07)}${LF}b${E_ACUTE}`, { invisible: "keep" }),
			`a${CR}${LF}b${E_ACUTE}`,
		);
		// Revealed, the marker stands between them, so the carriage return is alone.
		assert.strictEqual(
			UntrustedText.block(`a${CR}${c(0x200b)}${LF}b`, { invisible: "reveal" }),
			`a<U+000D><U+200B>${LF}b`,
		);
	});

	it("line folds it to a space, as before, and verbatim removes it", () => {
		assert.strictEqual(UntrustedText.line(`a${CR}b`), "a b");
		assert.strictEqual(UntrustedText.line(`a${CR}b`, { invisible: "reveal" }), "a b");
		assert.strictEqual(UntrustedText.verbatim(`a${CR}b`), "ab");
	});
});

describe("escapes: reveal", () => {
	const ESC = c(0x1b);
	const sequence = `${ESC}[31mred${ESC}[0m`;

	it("marks the ESC of a sequence and leaves the rest as the visible text it is, under every invisible treatment", () => {
		for (const invisible of ["remove", "reveal", "keep"] as const) {
			assert.strictEqual(
				UntrustedText.block(sequence, { invisible, escapes: "reveal" }),
				"<U+001B>[31mred<U+001B>[0m",
				invisible,
			);
		}
	});

	it("control: by default the ESC is removed, and nothing says it was there", () => {
		assert.strictEqual(UntrustedText.block(sequence), "[31mred[0m");
		assert.strictEqual(UntrustedText.block(sequence, { invisible: "keep" }), "[31mred[0m");
	});

	it("marks an OSC with its terminator, a C1 introducer and every other control", () => {
		const osc = `${ESC}]8;;https://example.test${c(0x07)}link${ESC}]8;;${ESC}\\`;
		assert.strictEqual(
			UntrustedText.block(osc, { escapes: "reveal" }),
			"<U+001B>]8;;https://example.test<U+0007>link<U+001B>]8;;<U+001B>\\",
		);
		assert.strictEqual(
			UntrustedText.block(`${c(0x9b)}31m${c(0x00)}${c(0x7f)}`, { escapes: "reveal" }),
			"<U+009B>31m<U+0000><U+007F>",
		);
		assert.strictEqual(
			UntrustedText.block(`a${c(0x0b)}${c(0x0c)}${c(0x85)}b`, { escapes: "reveal" }),
			"a<U+000B><U+000C><U+0085>b",
		);
		assert.strictEqual(UntrustedText.block(`a${c(0x0d)}b`, { escapes: "reveal" }), "a<U+000D>b");
	});

	it("leaves tab, line feed and a CR LF line end, and leaves the invisible classes to invisible", () => {
		const layout = `a\tb\nc\r\nd`;
		assert.strictEqual(UntrustedText.block(`${layout}${ESC}`, { escapes: "reveal" }), `${layout}<U+001B>`);
		assert.strictEqual(UntrustedText.block(`a${c(0x202e)}${ESC}b`, { escapes: "reveal" }), "a<U+001B>b");
		assert.strictEqual(
			UntrustedText.block(`a${c(0x202e)}${ESC}b`, { invisible: "keep", escapes: "reveal" }),
			`a${c(0x202e)}<U+001B>b`,
		);
	});

	it("revealed gives those markers apart, under each invisible treatment", () => {
		assert.deepStrictEqual(
			UntrustedText.revealed(`a${ESC}[1m${c(0x200b)}`, { invisible: "remove", escapes: "reveal" }),
			[{ text: "a" }, { text: "<U+001B>", codePoint: 0x1b }, { text: "[1m" }],
		);
		assert.deepStrictEqual(UntrustedText.revealed(`a${ESC}[1m${c(0x200b)}`, { invisible: "keep", escapes: "reveal" }), [
			{ text: "a" },
			{ text: "<U+001B>", codePoint: 0x1b },
			{ text: `[1m${c(0x200b)}` },
		]);
	});

	it("under keep, the two noncharacters a marker is bracketed with elsewhere are text like any other", () => {
		const text = `${c(0xfdd0)}<U+0041>${c(0xfdd1)}${ESC}`;
		assert.deepStrictEqual(UntrustedText.revealed(text, { invisible: "keep", escapes: "reveal" }), [
			{ text: `${c(0xfdd0)}<U+0041>${c(0xfdd1)}` },
			{ text: "<U+001B>", codePoint: 0x1b },
		]);
	});

	it("line marks a control that is not white space, and still folds line breaks and tabs", () => {
		const whole = { limit: Number.POSITIVE_INFINITY, escapes: "reveal" } as const;
		assert.strictEqual(UntrustedText.line(`a${ESC}[31mb\n\tc${c(0x07)}`, whole), "a<U+001B>[31mb c<U+0007>");
		assert.strictEqual(UntrustedText.line(`a${ESC}b${c(0x202e)}${c(0x3164)}c`, whole), "a<U+001B>b c");
		assert.strictEqual(UntrustedText.line(`a${ESC}b`, { limit: Number.POSITIVE_INFINITY }), "a b", "control");
		assert.strictEqual(UntrustedText.line(`ab${ESC}cd`, { ...whole, limit: 6 }), `ab${ELLIPSIS}`);
	});
});

describe("spaces: reveal", () => {
	const LOOKALIKES = [
		0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x202f,
		0x205f, 0x3000,
	];

	it("marks every space that is not U+0020 and draws like one, under every invisible treatment", () => {
		for (const cp of LOOKALIKES) {
			for (const invisible of ["remove", "reveal", "keep"] as const) {
				assert.strictEqual(
					UntrustedText.block(`a${c(cp)}b`, { invisible, spaces: "reveal" }),
					`a${UntrustedText.marker(cp)}b`,
					`U+${cp.toString(16)} under ${invisible}`,
				);
			}
		}
	});

	it("control: they are kept as given without the option, by reveal too", () => {
		for (const cp of LOOKALIKES) {
			for (const invisible of ["remove", "reveal", "keep"] as const) {
				assert.strictEqual(UntrustedText.block(`a${c(cp)}b`, { invisible }), `a${c(cp)}b`, cp.toString(16));
			}
		}
	});

	it("the list is every space separator but U+0020, and nothing else", () => {
		const SPACE_SEPARATOR = /^\p{Zs}$/u;
		const marked: Array<number> = [];
		const wrong: Array<number> = [];
		for (let cp = 0; cp <= 0x10ffff; cp++) {
			if (cp >= 0xd800 && cp <= 0xdfff) continue;
			const char = c(cp);
			const text = `a${char}b`;
			const isMarked =
				UntrustedText.block(text, { invisible: "keep", spaces: "reveal" }) !==
				UntrustedText.block(text, { invisible: "keep" });
			if (isMarked) marked.push(cp);
			if (isMarked !== (SPACE_SEPARATOR.test(char) && cp !== 0x20)) wrong.push(cp);
		}
		assert.deepStrictEqual(wrong, []);
		assert.deepStrictEqual(marked, LOOKALIKES);
	});

	it("leaves an ordinary space, a tab and every indent alone", () => {
		const text = "  a  b\t c";
		assert.strictEqual(UntrustedText.block(text, { spaces: "reveal" }), text);
		assert.strictEqual(UntrustedText.block(`  a${E_ACUTE}  b`, { spaces: "reveal" }), `  a${E_ACUTE}  b`);
	});

	it("revealed gives the markers apart, and line marks before it collapses white space", () => {
		assert.deepStrictEqual(UntrustedText.revealed(`a${c(0xa0)}b`, { invisible: "remove", spaces: "reveal" }), [
			{ text: "a" },
			{ text: "<U+00A0>", codePoint: 0xa0 },
			{ text: "b" },
		]);
		const whole = { limit: Number.POSITIVE_INFINITY } as const;
		assert.strictEqual(
			UntrustedText.line(`a${c(0xa0)}${c(0x3000)} b`, { ...whole, spaces: "reveal" }),
			"a<U+00A0><U+3000> b",
		);
		assert.strictEqual(UntrustedText.line(`a${c(0xa0)}${c(0x3000)} b`, whole), "a b", "control");
	});
});
