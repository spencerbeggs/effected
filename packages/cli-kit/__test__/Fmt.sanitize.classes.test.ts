import { assert, describe, it } from "@effect/vitest";
import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
import { UntrustedText } from "@effected/kit";
import { Fmt } from "../src/index.js";

const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

const REPLACEMENT = c(0xfffd);
const MARKER = c(0x2800);

const isPrivateUse = (cp: number): boolean =>
	(cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0xffffd) || (cp >= 0x100000 && cp <= 0x10fffd);
const isNoncharacter = (cp: number): boolean => (cp >= 0xfdd0 && cp <= 0xfdef) || (cp & 0xfffe) === 0xfffe;
const isHangulFiller = (cp: number): boolean => UntrustedText.isBlankFiller(cp) && cp !== 0x2800;

/**
 * What one code point becomes between two ASCII letters, where no joiner, selector or bidi mark has work to do. Built
 * from the kit's predicates, so the terminal's classes cannot drift from the ones `UntrustedText` names.
 */
const between = (cp: number): string => {
	const char = c(cp);
	// A carriage return between two letters is not before a line feed, so it is no line end.
	if (cp === 0x09 || cp === 0x0d) return " ";
	if (cp === 0x0a) return char;
	if (UntrustedText.isLineBreak(cp) || isHangulFiller(cp)) return " ";
	if (UntrustedText.isControl(cp)) return "";
	if (isNoncharacter(cp)) return REPLACEMENT;
	if (isPrivateUse(cp) || cp === 0xfffc || cp === 0x2800) return char;
	if (UntrustedText.isJoiner(cp) || UntrustedText.isPresentationSelector(cp)) return "";
	return UntrustedText.isInvisible(cp) ? "" : char;
};

// `Fmt.sanitize` is the terminal's form and `UntrustedText` the agent's. They share one set of classes, so this pins
// the terminal's answer for every code point to the kit's predicates.
describe("Fmt.sanitize over every code point", () => {
	it("gives each code point what its class says, between two ASCII letters", () => {
		const mismatches: Array<string> = [];
		const counts = { controlsRemoved: 0, toSpace: 0, privateUseKept: 0, noncharacters: 0, hiddenRemoved: 0 };
		for (let cp = 0; cp <= 0x10ffff; cp++) {
			if (cp >= 0xd800 && cp <= 0xdfff) continue;
			const expected = between(cp);
			if (UntrustedText.isControl(cp) && expected === "") counts.controlsRemoved++;
			else if (expected === "") counts.hiddenRemoved++;
			if (expected === " " && cp !== 0x20) counts.toSpace++;
			if (isPrivateUse(cp)) counts.privateUseKept++;
			if (expected === REPLACEMENT && cp !== 0xfffd) counts.noncharacters++;
			if (Fmt.sanitize(`a${c(cp)}b`) !== `a${expected}b`) mismatches.push(`U+${cp.toString(16)}`);
		}
		assert.deepStrictEqual(mismatches, []);
		// 65 control characters, less tab, line feed and carriage return, which are kept or rewritten, and less vertical
		// tab, form feed and next line, which become a space.
		assert.strictEqual(counts.controlsRemoved, 59);
		// Tab, a lone carriage return, the three line-break controls, the line and paragraph separators and the four
		// Hangul fillers.
		assert.strictEqual(counts.toSpace, 2 + 3 + 2 + 4);
		assert.strictEqual(counts.privateUseKept, 6400 + 65_534 + 65_534);
		assert.strictEqual(counts.noncharacters, 66);
		// The TAG block alone is 128, the variation selectors 256 more, the reserved default-ignorable block 3,584.
		assert.isAbove(counts.hiddenRemoved, 4000);
	});

	it("replaces a lone surrogate of either half with U+FFFD and leaves a pair alone", () => {
		for (let unit = 0xd800; unit <= 0xdfff; unit += 0x55) {
			assert.strictEqual(Fmt.sanitize(`a${String.fromCharCode(unit)}b`), `a${REPLACEMENT}b`, unit.toString(16));
		}
		assert.strictEqual(Fmt.sanitize(c(0x1f468)), c(0x1f468));
	});

	it("is the kit's block form over the text without its escapes and tabs", () => {
		const ESC = c(0x1b);
		const text = `${ESC}[31ma${c(0x202e)}\tb${ESC}]8;;https://example.com${c(0x07)}c${c(0x200b)}\r\nd${c(0xe0b0)}`;
		assert.strictEqual(Fmt.sanitize(text), UntrustedText.block(Fmt.stripAnsi(text).replaceAll("\t", " ")));
		assert.strictEqual(Fmt.sanitize(text), `a bc\r\nd${c(0xe0b0)}`);
	});

	it("is idempotent on text holding every class at once", () => {
		const text = [0x202e, 0x200f, 0x5d0, 0x200d, 0x1f468, 0xfe0f, 0xe0041, 0x2028, 0x3164, 0xffff, 0x2800, 0xe0b0, 0x1b]
			.map((cp) => `x${c(cp)}`)
			.join("\n");
		const once = Fmt.sanitize(text);
		assert.strictEqual(Fmt.sanitize(once), once);
	});
});

describe("Fmt.sanitize and the workflow-command neutralizer", () => {
	// A neutralized line matches neither of the runner's rules, so neutralizing it again changes nothing. That makes
	// `CommandNeutralizer.text(x) === x` the test for "the runner cannot read this as a command".
	const isNeutral = (text: string): boolean => CommandNeutralizer.text(text) === text;

	it("control: the test for neutral fires on a command and on one hidden behind a zero-width space", () => {
		assert.isFalse(isNeutral("::add-mask::x"));
		assert.isFalse(isNeutral(`:${c(0x200b)}:add-mask::x`));
		assert.isFalse(isNeutral("a ##[error]x"));
		assert.isTrue(isNeutral(CommandNeutralizer.text("::add-mask::x")));
	});

	it("keeps the marker, so neutralized text stays neutralized", () => {
		for (const command of ["::add-mask::x", "  ::error::x", "a ##[group]x", `:${c(0x200b)}:add-mask::x`]) {
			const neutralized = CommandNeutralizer.text(command);
			assert.include(neutralized, MARKER, command);
			const again = Fmt.sanitize(neutralized);
			assert.include(again, MARKER, command);
			assert.isTrue(isNeutral(again), JSON.stringify(again));
		}
	});

	it("sanitising first and neutralizing last, the order the renderers use, always ends neutral", () => {
		for (const command of [
			"::add-mask::x",
			`:${c(0x2060)}:add-mask::x`,
			`#${c(0xe0041)}#[error]x`,
			`${c(0x2028)}::x`,
		]) {
			const drawn = CommandNeutralizer.text(Fmt.sanitize(command));
			assert.isTrue(isNeutral(drawn), JSON.stringify(drawn));
			assert.include(drawn, MARKER, JSON.stringify(command));
		}
	});

	// The reverse order, for a caller that sanitises text something else already neutralized. Every code point
	// `sanitize` changes is put where it could hide a command from the neutralizer: between the two colons, between
	// the two hashes, before the bracket, and at the head of the line. If removing it joined a command back together,
	// the sanitised text would no longer be neutral.
	it("no single character it removes or replaces turns neutralized text back into a command", () => {
		const rearmed: Array<string> = [];
		let changed = 0;
		for (let cp = 0; cp <= 0x10ffff; cp++) {
			if (cp >= 0xd800 && cp <= 0xdfff) continue;
			const char = c(cp);
			if (Fmt.sanitize(`a${char}b`) === `a${char}b`) continue;
			changed++;
			for (const shape of [
				`:${char}:x`,
				`${char}::x`,
				`a${char}::x`,
				`#${char}#[x`,
				`##${char}[x`,
				`:${char}${char}:x`,
			]) {
				if (!isNeutral(Fmt.sanitize(CommandNeutralizer.text(shape)))) rearmed.push(`U+${cp.toString(16)}`);
			}
		}
		assert.isAbove(changed, 4000, "control: the loop ran over the changed code points");
		assert.deepStrictEqual(rearmed, []);
	});

	it("an escape sequence is the documented exception: neutralize after sanitising, never before", () => {
		const hidden = `:${c(0x1b)}[0m:add-mask::x`;
		// Neutralized first, the escape still stands between the colons, and removing it afterwards joins them.
		assert.isFalse(isNeutral(Fmt.sanitize(CommandNeutralizer.text(hidden))));
		assert.isTrue(isNeutral(CommandNeutralizer.text(Fmt.sanitize(hidden))));
	});
});

describe("Fmt.width and Fmt.truncate agree with what is drawn", () => {
	const HEBREW = c(0x5e9, 0x5dc, 0x5d5, 0x5dd);
	const CASES: ReadonlyArray<readonly [name: string, text: string, columns: number]> = [
		["a zero-width space", `ab${c(0x200b)}cd`, 4],
		["a soft hyphen", `ab${c(0xad)}cd`, 4],
		["a bidi override", `ab${c(0x202e)}cd`, 4],
		["a TAG letter", `ab${c(0xe0041)}cd`, 4],
		["a Hangul filler, drawn as one space", `ab${c(0x3164)}cd`, 5],
		["a line separator, drawn as one space", `ab${c(0x2028)}cd`, 5],
		["a noncharacter, drawn as U+FFFD", `ab${c(0xffff)}cd`, 5],
		["a lone surrogate, drawn as U+FFFD", `ab${String.fromCharCode(0xd83d)}cd`, 5],
		["a kept bidi mark", `${HEBREW}${c(0x200f)}!`, 5],
		["an emoji family", `${c(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467)}!`, 3],
		["a flag", `${c(0x1f1fa, 0x1f1f8)}!`, 3],
		["a private-use glyph", `${c(0xe0b0)} main`, 6],
		["the braille blank", `${c(0x2800)}::x`, 4],
	];

	for (const [name, text, columns] of CASES) {
		it(`${name}: the width of the sanitised text is the columns it is drawn in`, () => {
			const drawn = Fmt.sanitize(text);
			assert.strictEqual(Fmt.width(drawn), columns);
			// Padding to a column and cutting at one both land where the width says.
			assert.strictEqual(Fmt.width(Fmt.pad(drawn, columns + 3)), columns + 3);
			const cut = Fmt.truncate(`${drawn}${"x".repeat(10)}`, columns + 2);
			assert.strictEqual(Fmt.width(cut), columns + 2);
			assert.strictEqual(Fmt.sanitize(cut), cut, "a cut leaves nothing the sanitiser would remove");
		});
	}
});
