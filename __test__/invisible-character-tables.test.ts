import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * The kit keeps three tables of characters a reader cannot see, in two packages (#1658):
 *
 * - `IGNORED_SET` in `packages/github-commands/src/CommandNeutralizer.ts`: what the Actions runner's string
 *   comparison skips, so what may stand inside a `::` or a `##[` without breaking it.
 * - `QUOTE_ESCAPED` in the same file: what `CommandNeutralizer.quote` spells as an escape.
 * - the classes of `packages/kit/src/UntrustedText.ts`: what `line`, `block` and `verbatim` remove or replace.
 *
 * They answer different questions, so they are not equal. What they have in common (the controls, the line separators,
 * the bidirectional controls, the blank fillers) is `TerminalText` in `@effected/source`; the rest of each is its own.
 * This file pins how the whole tables relate: each difference between two of them is written
 * below as a class with its reason, and a code point that enters or leaves one table without the others is outside
 * every class and turns a test red with its number and the table it is missing from.
 *
 * Every table is read through what its package does with one code point, never through the private constant, so a
 * rewrite of a pattern that keeps the behaviour passes. Lone surrogates are left out: JSON escapes them for `quote`,
 * `line` and `block` write U+FFFD for them, and the runner's treatment of one was never measured.
 *
 * The classes use Unicode properties where the table does, so a runtime with newer Unicode tables moves both sides
 * together and the test holds no count that depends on the Unicode version.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * A package's source module, loaded by path. The root program lists no package source and neither package is a root
 * dependency (adding one moves every build's hash), so a static import fails the root typecheck with TS6307. The
 * shapes below are the public functions this file calls; a renamed one fails here at load, not silently.
 */
const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(join(ROOT, file)).href)) as T;

const { CommandNeutralizer } = await load<{
	readonly CommandNeutralizer: { text(text: string): string; quote(text: string): string };
}>("packages/github-commands/src/CommandNeutralizer.ts");

const { UntrustedText } = await load<{
	readonly UntrustedText: {
		line(text: string, options?: { readonly limit?: number }): string;
		block(text: string, options?: { readonly invisible?: "keep"; readonly spaces?: "reveal" }): string;
		verbatim(text: string): string;
	};
}>("packages/kit/src/UntrustedText.ts");

const c = (cp: number): string => String.fromCodePoint(cp);
const label = (cp: number): string => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

const IGNORED = 1 << 0;
const QUOTED = 1 << 1;
const QUOTED_FIRST = 1 << 2;
const BLOCK_REMOVED = 1 << 3;
const BLOCK_SPACED = 1 << 4;
const BLOCK_CHANGED = 1 << 5;
const LINE_CHANGED = 1 << 6;
const VERBATIM_REMOVED = 1 << 7;
const SPACE_REVEALED = 1 << 8;

const WHOLE = { limit: Number.POSITIVE_INFINITY } as const;

/**
 * What each package does with one code point, as flags.
 *
 * - `IGNORED`: the neutralizer reads `:` + the character + `:` as a command, so the character is in its ignored
 *   class. Line feed and carriage return split the line before any pattern runs and the colon is the command itself,
 *   so none of the three can be observed this way and none is counted.
 * - `QUOTED`: `quote` does not write the character itself between two letters, by JSON's escapes or its own.
 *   `QUOTED_FIRST`: the same for the character as the first of the name, where a combining mark is escaped too.
 * - `BLOCK_REMOVED`, `BLOCK_SPACED`, `BLOCK_CHANGED`: `block` gives nothing, a space, or anything but the character
 *   for it between two ASCII letters, where no joiner, selector or bidi mark has work to do.
 * - `LINE_CHANGED`, `VERBATIM_REMOVED`: `line` gives anything but the character, `verbatim` gives nothing.
 * - `SPACE_REVEALED`: `spaces: "reveal"` writes a marker for it.
 */
const observe = (cp: number): number => {
	const char = c(cp);
	const text = `a${char}b`;
	let flags = 0;
	if (cp !== 0x0a && cp !== 0x0d && cp !== 0x3a) {
		const command = `:${char}:x`;
		if (CommandNeutralizer.text(command) !== command) flags |= IGNORED;
	}
	if (!CommandNeutralizer.quote(text).includes(char)) flags |= QUOTED;
	if (!CommandNeutralizer.quote(char).includes(char)) flags |= QUOTED_FIRST;
	const block = UntrustedText.block(text);
	if (block === "ab") flags |= BLOCK_REMOVED;
	if (block === "a b" && cp !== 0x20) flags |= BLOCK_SPACED;
	if (block !== text) flags |= BLOCK_CHANGED;
	if (UntrustedText.line(text, WHOLE) !== text) flags |= LINE_CHANGED;
	if (UntrustedText.verbatim(text) === "ab") flags |= VERBATIM_REMOVED;
	if (
		UntrustedText.block(text, { invisible: "keep", spaces: "reveal" }) !==
		UntrustedText.block(text, { invisible: "keep" })
	)
		flags |= SPACE_REVEALED;
	return flags;
};

let scanned: Uint16Array | undefined;

/** Every code point's flags, scanned once for the file. */
const scan = (): Uint16Array => {
	if (scanned !== undefined) return scanned;
	const flags = new Uint16Array(0x110000);
	for (let cp = 0; cp <= 0x10ffff; cp++) {
		if (cp >= 0xd800 && cp <= 0xdfff) continue;
		flags[cp] = observe(cp);
	}
	scanned = flags;
	return flags;
};

const has = (flags: number, flag: number): boolean => (flags & flag) !== 0;

const MARK = /^[\p{Mn}\p{Me}\p{Mc}]$/u;
const DEFAULT_IGNORABLE = /^\p{Default_Ignorable_Code_Point}$/u;
const NONCHARACTER = /^\p{Noncharacter_Code_Point}$/u;
const UNASSIGNED = /^\p{Cn}$/u;
const PRIVATE_USE = /^\p{Co}$/u;
const SEPARATOR_NOT_SPACE = /^(?! )[\p{Zs}\p{Zl}\p{Zp}]$/u;
const SPACE_SEPARATOR = /^\p{Zs}$/u;

/**
 * A combining mark that is drawn: every mark but the default-ignorable ones (the variation selectors, the combining
 * grapheme joiner, the Khmer inherent vowels, the Mongolian selectors). ICU skips it, and a reader sees it on the
 * character before it.
 */
const isDrawnMark = (cp: number): boolean => MARK.test(c(cp)) && !DEFAULT_IGNORABLE.test(c(cp));

/**
 * The format characters that draw a glyph: the Arabic, Syriac and Kaithi number and verse signs. `VISIBLE_FORMAT` in
 * `UntrustedText.ts` keeps them; they are general category Cf, so the runner ignores them and `quote` escapes them.
 */
const VISIBLE_FORMAT: ReadonlySet<number> = new Set([
	0x0600, 0x0601, 0x0602, 0x0603, 0x0604, 0x0605, 0x06dd, 0x070f, 0x0890, 0x0891, 0x08e2, 0x110bd, 0x110cd,
]);

/**
 * The five letters and marks of punctuation ICU ignores though each draws a glyph: the Arabic tatweel, the N'Ko
 * lajanyalan, the Mongolian nirugu, the Vedic sign nihshvasa and the Arabic tail fragment. `IGNORED_SET` names them
 * one by one, and neither other table treats a visible letter.
 */
const ICU_IGNORED_LETTERS: ReadonlySet<number> = new Set([0x0640, 0x07fa, 0x180a, 0x1cd3, 0xfe73]);

/** The Hangul fillers: default-ignorable letters that draw an empty cell, which `block` turns to a space. */
const HANGUL_FILLERS: ReadonlySet<number> = new Set([0x115f, 0x1160, 0x3164, 0xffa0]);

/** The controls the runner weighs: .NET white space, which `TrimStart` removes and ICU does not skip. */
const WHITE_SPACE_CONTROLS: ReadonlySet<number> = new Set([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x85]);

const BRAILLE_BLANK = 0x2800;
const OBJECT_REPLACEMENT = 0xfffc;

/** An unassigned code point that is neither default-ignorable nor a noncharacter: it draws a missing-glyph box. */
const isPlainUnassigned = (cp: number): boolean =>
	UNASSIGNED.test(c(cp)) && !DEFAULT_IGNORABLE.test(c(cp)) && !NONCHARACTER.test(c(cp));

interface Relation {
	/** The code points on one side of a difference between two tables, read from the scan. */
	readonly actual: (flags: number) => boolean;
	/** The class that difference is allowed to be, and must be. */
	readonly allowed: (cp: number) => boolean;
	/** What a code point in `actual` and outside `allowed` means, naming the table to change. */
	readonly unexpected: string;
	/** What a code point in `allowed` and outside `actual` means. */
	readonly missing: string;
}

/** Up to twelve of the code points a relation fails on, each with the reading that names the table. */
const violations = (relation: Relation): ReadonlyArray<string> => {
	const flags = scan();
	const found: Array<string> = [];
	let count = 0;
	for (let cp = 0; cp <= 0x10ffff; cp++) {
		if (cp >= 0xd800 && cp <= 0xdfff) continue;
		const actual = relation.actual(flags[cp] as number);
		const allowed = relation.allowed(cp);
		if (actual === allowed) continue;
		count++;
		if (found.length < 12) found.push(`${label(cp)} ${actual ? relation.unexpected : relation.missing}`);
	}
	return count > found.length ? [...found, `and ${count - found.length} more`] : found;
};

/** The walk over all 1,114,112 code points runs in the first test that reads it. The timeout only stops a hang. */
const EVERY_CODE_POINT = 60_000;

describe("the three tables of invisible characters (#1658)", () => {
	it("control: each observation fires on a character its table holds and not on a letter", {
		timeout: EVERY_CODE_POINT,
	}, () => {
		const flags = scan();
		const zeroWidthSpace = flags[0x200b] as number;
		for (const flag of [IGNORED, QUOTED, QUOTED_FIRST, BLOCK_REMOVED, BLOCK_CHANGED, LINE_CHANGED]) {
			assert.isTrue(has(zeroWidthSpace, flag), `U+200B, flag ${flag}`);
		}
		assert.isTrue(has(flags[0x202e] as number, VERBATIM_REMOVED), "U+202E is removed by verbatim");
		assert.isTrue(has(flags[0x2028] as number, BLOCK_SPACED), "U+2028 is a space to block");
		assert.isTrue(has(flags[0xa0] as number, SPACE_REVEALED), "U+00A0 is a space look-alike");
		assert.isTrue(has(flags[0x0301] as number, QUOTED_FIRST), "a leading combining mark is escaped");
		assert.isFalse(has(flags[0x0301] as number, QUOTED), "a later combining mark is not");
		for (const cp of [0x78, 0x20, 0xe9, 0x4e2d, 0x1f600]) assert.strictEqual(flags[cp], 0, label(cp));
	});

	// UntrustedText.block's promise that it cannot re-arm a neutralized command rests on this: a character it takes
	// out with nothing in its place is one the runner already reads as absent.
	it("block removes outright only what the neutralizer ignores", { timeout: EVERY_CODE_POINT }, () => {
		const flags = scan();
		const outside: Array<string> = [];
		for (let cp = 0; cp <= 0x10ffff; cp++) {
			const at = flags[cp] as number;
			if (has(at, BLOCK_REMOVED) && !has(at, IGNORED)) outside.push(label(cp));
		}
		assert.deepStrictEqual(
			outside,
			[],
			"UntrustedText.block removes these to nothing and IGNORED_SET in CommandNeutralizer.ts does not hold them, so removing one can join a workflow command back together: add them to IGNORED_SET, or have block write a space",
		);
	});

	it("what the neutralizer ignores and block does not remove is a Hangul filler or draws a glyph", {
		timeout: EVERY_CODE_POINT,
	}, () => {
		const flags = scan();
		assert.deepStrictEqual(
			violations({
				actual: (at) => has(at, IGNORED) && !has(at, BLOCK_REMOVED),
				allowed: (cp) =>
					isDrawnMark(cp) || VISIBLE_FORMAT.has(cp) || ICU_IGNORED_LETTERS.has(cp) || HANGUL_FILLERS.has(cp),
				unexpected:
					"is in IGNORED_SET (CommandNeutralizer.ts) and UntrustedText.block does not remove it: if it draws nothing add it to UntrustedText.ts, if it draws a glyph add it to this file's classes",
				missing:
					"is listed here as ignored by the runner and kept by UntrustedText.block, and is no longer both: one of IGNORED_SET and UntrustedText.ts changed without the other",
			}),
			[],
		);
		for (const cp of HANGUL_FILLERS) assert.isTrue(has(flags[cp] as number, BLOCK_SPACED), `${label(cp)} is a space`);
		for (const cp of [...VISIBLE_FORMAT, ...ICU_IGNORED_LETTERS]) {
			assert.isFalse(has(flags[cp] as number, BLOCK_CHANGED), `${label(cp)} is kept as written`);
			assert.isFalse(has(flags[cp] as number, LINE_CHANGED), `${label(cp)} is kept by line`);
		}
	});

	// A combining mark is ignored by ICU and drawn for a reader, so quote leaves it raw unless it is the first code
	// point, where it would draw over the opening quote.
	it("what the neutralizer ignores and quote leaves raw is a drawn combining mark or one of the five letters", {
		timeout: EVERY_CODE_POINT,
	}, () => {
		assert.deepStrictEqual(
			violations({
				actual: (at) => has(at, IGNORED) && !has(at, QUOTED),
				allowed: (cp) => isDrawnMark(cp) || ICU_IGNORED_LETTERS.has(cp),
				unexpected:
					"is in IGNORED_SET and CommandNeutralizer.quote leaves it raw: if it draws nothing add it to QUOTE_ESCAPED, if it draws a glyph add it to this file's classes",
				missing:
					"is listed here as ignored by the runner and left raw by quote, and is no longer both: one of IGNORED_SET and QUOTE_ESCAPED changed without the other",
			}),
			[],
		);
		assert.deepStrictEqual(
			violations({
				actual: (at) => has(at, IGNORED) && !has(at, QUOTED_FIRST),
				allowed: (cp) => ICU_IGNORED_LETTERS.has(cp),
				unexpected: "is in IGNORED_SET and CommandNeutralizer.quote leaves it raw as the first code point of a name",
				missing:
					"is one of the five ignored letters and quote now escapes it as a first code point, or the runner no longer ignores it",
			}),
			[],
		);
	});

	// The other direction: quote escapes what a reader cannot see, and much of that the runner weighs.
	it("what quote escapes and the neutralizer weighs is white space, the braille blank, private use or unassigned", {
		timeout: EVERY_CODE_POINT,
	}, () => {
		assert.deepStrictEqual(
			violations({
				actual: (at) => has(at, QUOTED) && !has(at, IGNORED),
				allowed: (cp) =>
					WHITE_SPACE_CONTROLS.has(cp) ||
					SEPARATOR_NOT_SPACE.test(c(cp)) ||
					cp === BRAILLE_BLANK ||
					PRIVATE_USE.test(c(cp)) ||
					(UNASSIGNED.test(c(cp)) && !DEFAULT_IGNORABLE.test(c(cp))),
				unexpected:
					"is escaped by CommandNeutralizer.quote (QUOTE_ESCAPED) and is not in IGNORED_SET: if the runner skips it add it to IGNORED_SET, if the runner weighs it add it to this file's classes",
				missing:
					"is listed here as escaped by quote and weighed by the runner, and is no longer both: one of QUOTE_ESCAPED and IGNORED_SET changed without the other",
			}),
			[],
		);
	});

	it("quote escapes everything UntrustedText removes or replaces but the object replacement character", {
		timeout: EVERY_CODE_POINT,
	}, () => {
		assert.deepStrictEqual(
			violations({
				actual: (at) =>
					(has(at, LINE_CHANGED) || has(at, BLOCK_CHANGED) || has(at, VERBATIM_REMOVED)) && !has(at, QUOTED),
				// `line` removes it as meaning nothing to an agent; it draws a glyph, so `block` keeps it and `quote`
				// leaves it readable.
				allowed: (cp) => cp === OBJECT_REPLACEMENT,
				unexpected:
					"is removed or replaced by UntrustedText (line, block or verbatim) and CommandNeutralizer.quote leaves it raw: add it to QUOTE_ESCAPED, or to this file's classes if a reader sees it",
				missing: "is U+FFFC, listed here as removed by UntrustedText.line and left raw by quote, and is no longer both",
			}),
			[],
		);
	});

	// An unassigned code point is kept by UntrustedText so its answer does not depend on the runtime's Unicode
	// tables, and escaped by quote because a missing-glyph box does not say which one it is.
	it("what quote escapes and line keeps is a format character that draws a glyph or an unassigned code point", {
		timeout: EVERY_CODE_POINT,
	}, () => {
		assert.deepStrictEqual(
			violations({
				actual: (at) => has(at, QUOTED) && !has(at, LINE_CHANGED),
				allowed: (cp) => VISIBLE_FORMAT.has(cp) || isPlainUnassigned(cp),
				unexpected:
					"is escaped by CommandNeutralizer.quote (QUOTE_ESCAPED) and kept as written by UntrustedText.line: if a reader cannot see it add it to UntrustedText.ts, if it draws a glyph add it to this file's classes",
				missing:
					"is listed here as escaped by quote and kept by UntrustedText.line, and is no longer both: one of QUOTE_ESCAPED and UntrustedText.ts (VISIBLE_FORMAT, INVISIBLE_ONE) changed without the other",
			}),
			[],
		);
	});

	it("the space look-alikes UntrustedText reveals are the spaces quote escapes", { timeout: EVERY_CODE_POINT }, () => {
		const flags = scan();
		assert.deepStrictEqual(
			violations({
				actual: (at) => has(at, SPACE_REVEALED),
				allowed: (cp) => SPACE_SEPARATOR.test(c(cp)) && has(flags[cp] as number, QUOTED),
				unexpected:
					'is marked by UntrustedText\'s spaces: "reveal" (SPACE_LOOKALIKE) and is not a space CommandNeutralizer.quote escapes',
				missing:
					"is a space CommandNeutralizer.quote escapes (QUOTE_ESCAPED) that UntrustedText's SPACE_LOOKALIKE does not hold",
			}),
			[],
		);
	});
});
