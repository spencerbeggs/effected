/**
 * Options for {@link UntrustedText.block}.
 *
 * @public
 */
export interface UntrustedTextBlockOptions {
	/**
	 * What happens to a character a reader cannot see or that reorders what a reader sees; `"remove"` by default.
	 *
	 * - `"remove"`: it is removed, or becomes a space or U+FFFD, as {@link UntrustedText.block} lists class by class.
	 * - `"reveal"`: every character `"remove"` would change is written as a marker, `<U+202E>`, instead
	 *   ({@link UntrustedText.marker}), so a reader sees that it was there and which one. For a diff, where removal
	 *   would make a tampered line and the original look alike.
	 * - `"keep"`: for text the caller vouches for. Only the control characters are handled (tab, line feed and
	 *   a CR LF line end kept, any other carriage return, vertical tab, form feed and next line a space, the rest
	 *   removed). Bidi controls,
	 *   invisible characters, TAG characters, lone surrogates and every other code point are returned as given.
	 */
	readonly invisible?: "remove" | "reveal" | "keep" | undefined;
	/**
	 * What happens to a control character, the ESC that starts an escape sequence included; `"remove"` by default,
	 * which leaves it to `invisible` (removed or a space, and a marker only under `invisible: "reveal"`).
	 *
	 * With `"reveal"` every C0 and C1 control but tab, line feed and a carriage return before a line feed is written
	 * as a marker whatever `invisible` says, under `"remove"` and `"keep"` too. This module removes no escape
	 * sequence as a unit, so a sequence reads `<U+001B>[31m`: its ESC marked, its other characters as the visible
	 * text they are. Nothing of it is hidden and nothing of it can act.
	 */
	readonly escapes?: "remove" | "reveal" | undefined;
	/**
	 * What happens to a space that is not U+0020 and looks like one: the no-break space U+00A0, the ideographic space
	 * U+3000, U+1680, U+2000 to U+200A, U+202F and U+205F. `"keep"` by default: they are visible layout, and
	 * `invisible` never touches them. With `"reveal"` each is written as a marker, `<U+00A0>`, for a diff or a review
	 * where a line that swapped a space for one of them must not read as unchanged.
	 */
	readonly spaces?: "keep" | "reveal" | undefined;
}

/**
 * One piece of a text {@link UntrustedText.revealed} has cleaned: text as it stands, or one marker.
 *
 * @public
 */
export interface UntrustedTextSpan {
	/** The text of the piece: kept text, or the marker (`<U+202E>`) when `codePoint` is set. */
	readonly text: string;
	/** The code point the marker stands for; unset for kept text. */
	readonly codePoint?: number;
}

/**
 * Options for {@link UntrustedText.line}.
 *
 * @public
 */
export interface UntrustedTextLineOptions {
	/**
	 * What happens to a character `line` removes; `"remove"` by default. With `"reveal"` it is written as a marker,
	 * `<U+202E>`, instead ({@link UntrustedText.marker}): every invisible, bidi, TAG, private-use and noncharacter
	 * code point, a stray joiner or selector, a lone surrogate, a blank filler and a control character that is not
	 * white space. Line breaks and tabs still become a space, and white space still collapses. The markers count in
	 * `limit`, and a cut never falls inside one.
	 */
	readonly invisible?: "remove" | "reveal" | undefined;
	/**
	 * `"reveal"` writes every control character that is not white space as a marker even when `invisible` is
	 * `"remove"`; `"remove"`, the default, leaves them to `invisible` (a space each). Line breaks and tabs are still a
	 * space. See {@link UntrustedTextBlockOptions.escapes}.
	 */
	readonly escapes?: "remove" | "reveal" | undefined;
	/**
	 * `"reveal"` writes each space look-alike (U+00A0, U+3000 and the rest of
	 * {@link UntrustedTextBlockOptions.spaces}) as a marker before white space collapses; `"keep"`, the default,
	 * treats it as white space.
	 */
	readonly spaces?: "keep" | "reveal" | undefined;
	/**
	 * The longest result, in UTF-16 code units and counting the ellipsis; {@link UntrustedText.LINE_LIMIT} by
	 * default. A fraction is rounded down, anything below `1` is `1` (the result is then the ellipsis alone), `NaN` is
	 * the default and `Infinity` never cuts.
	 */
	readonly limit?: number | undefined;
	/**
	 * What happens to white space; `"collapse"` by default.
	 *
	 * - `"collapse"`: for prose. Every run of white space becomes one space and the ends are trimmed.
	 * - `"preserve"`: for a row laid out in columns. Every space (U+0020) is kept where it stands and nothing is
	 *   trimmed, so padding and indentation survive. Every other white-space character (no-break space, the wide
	 *   spaces, a tab, a line break) becomes one space each, one for one, so no white-space character changes how
	 *   many characters stand before a column. A cut keeps the spaces before its `…`. The result may begin or end
	 *   with spaces, and is all spaces when the text holds nothing visible.
	 *
	 * The two differ in white space only: collapsing the result of `"preserve"` gives what `"collapse"` gives.
	 */
	readonly whitespace?: "collapse" | "preserve" | undefined;
}

/**
 * Which class of character an {@link UntrustedTextHazard} is, one per code point.
 *
 * - `"control"`: a C0 or C1 control that ends no line, the tab included.
 * - `"line-break"`: LF, VT, FF, CR, U+0085, U+2028 or U+2029.
 * - `"bidi"`: a bidi embedding, override or isolate (U+202A to U+202E, U+2066 to U+2069), which reorders a whole run.
 * - `"bidi-mark"`: U+200E, U+200F or U+061C, which moves only the neutral characters beside it and is ordinary in
 *   right-to-left prose.
 * - `"tag"`: a TAG character, U+E0000 to U+E007F.
 * - `"joiner"`: U+200C or U+200D where it joins nothing.
 * - `"variation-selector"`: U+FE0E or U+FE0F where it selects nothing, and any other variation selector anywhere.
 * - `"filler"`: a character that draws an empty cell, {@link UntrustedText.isBlankFiller}.
 * - `"private-use"`, `"noncharacter"`, `"lone-surrogate"`: what Unicode calls by those names.
 * - `"invisible"`: every other code point of {@link UntrustedText.isInvisible}, such as the zero-width space, U+FEFF,
 *   the soft hyphen, U+FFFC and the Mongolian vowel separator U+180E.
 *
 * @public
 */
export type UntrustedTextHazardKind =
	| "control"
	| "line-break"
	| "bidi"
	| "bidi-mark"
	| "tag"
	| "joiner"
	| "variation-selector"
	| "filler"
	| "private-use"
	| "noncharacter"
	| "lone-surrogate"
	| "invisible";

/**
 * One code point of a text that {@link UntrustedText.line} removes or replaces, and where it stands.
 *
 * @public
 */
export interface UntrustedTextHazard {
	/** Where the code point starts in the text as given, in UTF-16 code units. */
	readonly offset: number;
	/** How many UTF-16 code units it takes: `2` outside the BMP, `1` otherwise. */
	readonly length: number;
	/** The code point, or a lone surrogate's own value. */
	readonly codePoint: number;
	/** Its class. */
	readonly kind: UntrustedTextHazardKind;
	/** Whether {@link UntrustedText.verbatim} removes it too. */
	readonly verbatim: boolean;
}

/** What a cut line ends with. One code unit, counted in the limit, and left alone by a second pass. */
const ELLIPSIS = "…";

/** A lone surrogate: in a `u` pattern a paired one is read as its code point and is no match. */
const LONE_SURROGATE = /\p{Cs}/gu;

// The root `__test__/invisible-character-tables.test.ts` pins how the classes below relate to `IGNORED_SET` and
// `QUOTE_ESCAPED` in `@effected/github-commands`' `CommandNeutralizer.ts`.

/**
 * Format characters that draw a glyph and so are text, not something hidden: the Arabic, Syriac and Kaithi number
 * and verse signs (Unicode's prepended concatenation marks). They are general category Cf with the invisible ones.
 */
const VISIBLE_FORMAT = "\\u0600-\\u0605\\u06DD\\u070F\\u0890\\u0891\\u08E2\\u{110BD}\\u{110CD}";

/** The joiners and the two presentation selectors, judged where they stand instead of by class. */
const CONTEXTUAL = "\\u200C\\u200D\\uFE0E\\uFE0F";

/** Characters that draw a blank cell and are not white space: the braille blank and the Hangul fillers. */
const BLANK_FILLER = "\\u2800\\u3164\\u115F\\u1160\\uFFA0";

/**
 * One character `line` removes wherever it stands: every format character (bidi controls, zero-width space, word
 * joiner, soft hyphen, BOM, interlinear annotation controls), every default-ignorable code point (the TAG block,
 * variation selectors other than the two presentation selectors, the combining grapheme joiner), private-use code
 * points, noncharacters and the object replacement character. Each class is a one-character test, so a replace over
 * it is one pass.
 */
const INVISIBLE_ONE = `(?![${VISIBLE_FORMAT}${CONTEXTUAL}${BLANK_FILLER}])[\\p{Cf}\\p{Default_Ignorable_Code_Point}\\p{Co}\\p{Noncharacter_Code_Point}\\uFFFC]`;

const INVISIBLE = new RegExp(INVISIBLE_ONE, "gu");
const IS_INVISIBLE = new RegExp(`^${INVISIBLE_ONE}$`, "u");

/** One control, line break or blank filler: each becomes a space, one for one, before white space collapses. */
const TO_SPACE = new RegExp(`[\\p{Cc}\\u2028\\u2029${BLANK_FILLER}]`, "gu");

/** A presentation selector that does not directly follow a character with an emoji form. */
const STRAY_SELECTOR = /(?<!\p{Emoji})[\uFE0E\uFE0F]/gu;

/**
 * What a kept joiner stands between: a letter outside ASCII, a combining mark, a pictograph or a skin-tone modifier
 * before it (or the emoji selector, as in a heart on fire), and a letter outside ASCII, a mark or a pictograph after.
 * A joiner next to anything else, another joiner included, is removed.
 */
const JOINABLE = "\\p{L}\\p{M}\\p{Extended_Pictographic}";
const NOT_ASCII_LETTER = "(?![A-Za-z])";
const STRAY_JOINER = new RegExp(
	`(?<!${NOT_ASCII_LETTER}[${JOINABLE}\\p{Emoji_Modifier}\\uFE0F])[\\u200C\\u200D]|[\\u200C\\u200D](?!${NOT_ASCII_LETTER}[${JOINABLE}])`,
	"gu",
);

/**
 * What `line` does to a text before it folds white space, in the order that keeps it idempotent: each pattern matches
 * one code point, which is removed or replaced by one code unit. `line` and `hazards` both run this list, so what the
 * one changes is what the other reports.
 */
const LINE_PASSES: ReadonlyArray<{ readonly pattern: RegExp; readonly otherwise: "" | " " | "\uFFFD" }> = [
	{ pattern: LONE_SURROGATE, otherwise: "\uFFFD" },
	{ pattern: INVISIBLE, otherwise: "" },
	{ pattern: TO_SPACE, otherwise: " " },
	{ pattern: STRAY_SELECTOR, otherwise: "" },
	{ pattern: STRAY_JOINER, otherwise: "" },
];

const WHITE_SPACE = /\s+/gu;

/** One white-space character that is not U+0020. By the time it runs the controls are spaces already. */
const WHITE_SPACE_NOT_SPACE = /[^\S ]/gu;

/** What {@link UntrustedText.verbatim} removes: controls, line and paragraph separators, bidi controls, TAGs. */
const UNSAFE = /[\p{Cc}\u2028\u2029\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/gu;
const IS_UNSAFE = new RegExp(UNSAFE.source, "u");

/** The three bidi marks: zero-width, and able to move only the neutral characters beside them. */
const BIDI_MARK = "\\u061C\\u200E\\u200F";

/** The controls `block` removes: all of them but tab, line feed, carriage return and the three it turns to a space. */
const BLOCK_CONTROL = "\\u0000-\\u0008\\u000E-\\u001F\\u007F-\\u0084\\u0086-\\u009F";

/**
 * One character {@link UntrustedText.block} removes wherever it stands: a control, or a format or default-ignorable
 * code point other than the ones it judges where they stand (the joiners, the presentation selectors, the bidi
 * marks), the ones that draw a glyph, and the Hangul fillers, which become a space.
 */
const HIDDEN = new RegExp(
	`(?![${VISIBLE_FORMAT}${CONTEXTUAL}${BLANK_FILLER}${BIDI_MARK}])[${BLOCK_CONTROL}\\p{Cf}\\p{Default_Ignorable_Code_Point}]`,
	"gu",
);

/** What `block` writes U+FFFD for: a lone surrogate (a paired one is read as its code point) and a noncharacter. */
const UNENCODABLE = /[\p{Cs}\p{Noncharacter_Code_Point}]/gu;

/**
 * What `block` turns to one space: the line breaks a layout does not split at (vertical tab, form feed, next line,
 * the line and paragraph separators) and the Hangul fillers. Not the braille blank, which it keeps.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the point is to match control characters
const BLOCK_TO_SPACE = /[\u000B\u000C\u0085\u2028\u2029\u3164\u115F\u1160\uFFA0]/g;

/** What `block` does under `invisible: "keep"`: the control rule alone. */
const KEEP_CONTROL = new RegExp(`[${BLOCK_CONTROL}]`, "g");
// biome-ignore lint/suspicious/noControlCharactersInRegex: the point is to match control characters
const KEEP_TO_SPACE = /[\u000B\u000C\u0085]/g;

/**
 * A carriage return that is not the first half of a CR LF line end. It is never layout: a terminal moves to the
 * start of the line and what follows overwrites what was drawn.
 */
const LONE_CR = /\r(?!\n)/g;

/** Every control `block` acts on, for `escapes: "reveal"`: the removed ones, the three spaced ones and a lone CR. */
const EVERY_CONTROL = new RegExp(`[${BLOCK_CONTROL}\\u000B\\u000C\\u0085]|\\r(?!\\n)`, "g");

/** The spaces that are not U+0020 and draw like it, for `spaces: "reveal"`. */
const SPACE_LOOKALIKE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const CONTROL_OR_SPACE_LOOKALIKE = new RegExp(`${EVERY_CONTROL.source}|${SPACE_LOOKALIKE.source}`, "g");

/** Text `block` returns as given without a pass: printable ASCII, tab, line feed and a CR LF line end. */
const PLAIN = /^(?:[\t\n -~]|\r\n)*$/;

/** Text `hazards` finds nothing in without a pass: printable ASCII. */
const PRINTABLE = /^[ -~]*$/;

const HAS_BIDI_MARK = new RegExp(`[${BIDI_MARK}]`);
const BIDI_MARKS = new RegExp(`[${BIDI_MARK}]`, "g");
const BIDI_MARK_RUN = new RegExp(`([${BIDI_MARK}])[${BIDI_MARK}]+`, "g");

/**
 * A letter of a right-to-left script: a letter in the ranges Unicode gives the right-to-left bidi classes (Hebrew,
 * Arabic, Syriac, Thaana, N'Ko, Adlam and the rest, with their presentation forms). JavaScript has no
 * `\p{Bidi_Class}`, hence the ranges.
 */
const RTL_LETTER = /(?=\p{L})[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

const LINE = /[^\n\r]+/g;

const isHighSurrogate = (unit: number): boolean => unit >= 0xd800 && unit <= 0xdbff;
const isLowSurrogate = (unit: number): boolean => unit >= 0xdc00 && unit <= 0xdfff;
const isCodePoint = (value: number): boolean => Number.isInteger(value) && value >= 0 && value <= 0x10ffff;

/** How far back a cut looks for the start of the grapheme it falls in, in code units, and how far ahead it reads. */
const GRAPHEME_LOOK_BACK = 64;
const GRAPHEME_LOOK_AHEAD = 8;

let graphemes: Intl.Segmenter | undefined;

/**
 * `end` moved back to the start of the grapheme it falls inside, or `end` itself when it is already on a boundary,
 * when the runtime has no `Intl.Segmenter`, or when the grapheme starts further back than the look-back (a base with
 * a long stack of marks is then cut inside, never dropped whole). Only a window around the cut is segmented, so the
 * cost does not grow with the text; a window that opens inside a long run of regional indicators can pair them one
 * off, and the cut may then fall between the two halves of a flag.
 */
const graphemeStart = (text: string, end: number): number => {
	if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return end;
	graphemes ??= new Intl.Segmenter("und", { granularity: "grapheme" });
	let from = Math.max(0, end - GRAPHEME_LOOK_BACK);
	if (from > 0 && isLowSurrogate(text.charCodeAt(from))) from += 1;
	const window = text.slice(from, end + GRAPHEME_LOOK_AHEAD);
	const segment = graphemes.segment(window).containing(end - from);
	return segment === undefined || segment.index === 0 ? end : from + segment.index;
};

/** The marker of one character: its code point, or the surrogate's own value for a lone one. */
const markerOf = (char: string): string => UntrustedText.marker(char.codePointAt(0) as number);

/** The longest marker, `<U+10FFFF>`, in code units. */
const MARKER_MAX = 10;
const MARKER_AT = /^<U\+[0-9A-F]{4,6}>/;

/** What a revealed character is replaced with, or what a removed one is when nothing reveals it. */
type Mark = ((char: string) => string) | undefined;

const swap = (text: string, pattern: RegExp, mark: Mark, otherwise: string): string =>
	mark === undefined ? text.replace(pattern, otherwise) : text.replace(pattern, mark);

/** The bidi marks of one line: one per run where the line has a right-to-left letter, none where it has not. */
const bidiMarksOf =
	(mark: Mark) =>
	(line: string): string =>
		RTL_LETTER.test(line)
			? mark === undefined
				? line.replace(BIDI_MARK_RUN, "$1")
				: line.replace(BIDI_MARK_RUN, (run) => `${run.charAt(0)}${Array.from(run.slice(1), mark).join("")}`)
			: swap(line, BIDI_MARKS, mark, "");

/** Which classes are written through a marker, and with what; a class with none takes its default treatment. */
interface Marks {
	readonly invisible: Mark;
	readonly controls: Mark;
	readonly spaces: Mark;
}

const marksOf = (
	invisible: "remove" | "reveal",
	options: Pick<UntrustedTextBlockOptions, "escapes" | "spaces"> | undefined,
	write: (char: string) => string,
): Marks => ({
	invisible: invisible === "reveal" ? write : undefined,
	controls: invisible === "reveal" || options?.escapes === "reveal" ? write : undefined,
	spaces: options?.spaces === "reveal" ? write : undefined,
});

/**
 * {@link UntrustedText.block}'s passes, in the order that keeps them idempotent: with a mark for a class, every
 * character of it a pass would remove or replace is written through the mark instead. A marker is ASCII, so no
 * later pass reads it as anything but text, and a joiner or selector beside one is a stray.
 */
const blockWith = (text: string, marks: Marks): string => {
	let clean = swap(text, UNENCODABLE, marks.invisible, "\uFFFD");
	if (marks.controls !== undefined) clean = clean.replace(EVERY_CONTROL, marks.controls);
	if (marks.spaces !== undefined) clean = clean.replace(SPACE_LOOKALIKE, marks.spaces);
	clean = swap(clean, HIDDEN, marks.invisible, "");
	clean = swap(clean, BLOCK_TO_SPACE, marks.invisible, " ");
	// After the removals, so a carriage return and a line feed with only removed characters between them are a
	// line end; before the per-line pass, which then reads the lines a reader gets.
	clean = swap(clean, LONE_CR, marks.invisible, " ");
	clean = swap(clean, STRAY_SELECTOR, marks.invisible, "");
	clean = swap(clean, STRAY_JOINER, marks.invisible, "");
	return HAS_BIDI_MARK.test(clean) ? clean.replace(LINE, bidiMarksOf(marks.invisible)) : clean;
};

/** `invisible: "keep"` with nothing revealed: the control rule alone. */
const keepClean = (text: string): string =>
	text.replace(KEEP_CONTROL, "").replace(KEEP_TO_SPACE, " ").replace(LONE_CR, " ");

/**
 * `invisible: "keep"` in pieces. Kept text can hold any code point, the two a marker is bracketed with elsewhere
 * included, so the markers are found in one scan of the text instead.
 */
const keepPieces = (
	text: string,
	options: Pick<UntrustedTextBlockOptions, "escapes" | "spaces"> | undefined,
): ReadonlyArray<UntrustedTextSpan> => {
	const controls = options?.escapes === "reveal";
	const spaces = options?.spaces === "reveal";
	const kept = controls ? text : keepClean(text);
	if (!controls && !spaces) return kept === "" ? [] : [{ text: kept }];
	const pattern = controls && spaces ? CONTROL_OR_SPACE_LOOKALIKE : controls ? EVERY_CONTROL : SPACE_LOOKALIKE;
	const pieces: Array<UntrustedTextSpan> = [];
	// One marker span per distinct code point, shared by its repeats. A hostile run is one character many times over,
	// and a span and a marker string apiece made the collector's work grow faster than the text.
	const markers = new Map<number, UntrustedTextSpan>();
	let from = 0;
	for (const match of kept.matchAll(pattern)) {
		if (match.index > from) pieces.push({ text: kept.slice(from, match.index) });
		const codePoint = match[0].codePointAt(0) as number;
		let marker = markers.get(codePoint);
		if (marker === undefined) {
			marker = { text: UntrustedText.marker(codePoint), codePoint };
			markers.set(codePoint, marker);
		}
		pieces.push(marker);
		from = match.index + match[0].length;
	}
	if (from < kept.length) pieces.push({ text: kept.slice(from) });
	return pieces;
};

/**
 * The two noncharacters {@link UntrustedText.revealed} brackets a marker with while the passes run. The first pass
 * writes every noncharacter of the text itself as a marker or as U+FFFD, so afterwards these two can only be
 * brackets.
 */
const OPEN = String.fromCodePoint(0xfdd0);
const CLOSE = String.fromCodePoint(0xfdd1);
const BRACKETED = new RegExp(`${OPEN}<U\\+([0-9A-F]+)>${CLOSE}`, "g");

/** A line break or a tab: what `line` folds to a space even when it reveals. */
const isFolded = (char: string): boolean => char === "\t" || UntrustedText.isLineBreak(char.charCodeAt(0));

const PRIVATE_USE = /\p{Co}/u;
const NONCHARACTER = /\p{Noncharacter_Code_Point}/u;
const VARIATION_SELECTOR = /\p{Variation_Selector}/u;

/** The class of a code point one of {@link LINE_PASSES} matched. */
const hazardKind = (codePoint: number, char: string): UntrustedTextHazardKind => {
	if (UntrustedText.isLineBreak(codePoint)) return "line-break";
	if (UntrustedText.isControl(codePoint)) return "control";
	if (codePoint >= 0xd800 && codePoint <= 0xdfff) return "lone-surrogate";
	if (HAS_BIDI_MARK.test(char)) return "bidi-mark";
	if (UntrustedText.isBidiControl(codePoint)) return "bidi";
	if (UntrustedText.isTag(codePoint)) return "tag";
	if (UntrustedText.isJoiner(codePoint)) return "joiner";
	if (UntrustedText.isBlankFiller(codePoint)) return "filler";
	if (VARIATION_SELECTOR.test(char)) return "variation-selector";
	if (PRIVATE_USE.test(char)) return "private-use";
	return NONCHARACTER.test(char) ? "noncharacter" : "invisible";
};

/**
 * A `1` at the offset in `text` of every code point {@link LINE_PASSES} changes. A pass reads what the passes before
 * it left, so each code unit that is left carries its offset in `text` along.
 */
const changedOffsets = (text: string): Uint8Array => {
	const changed = new Uint8Array(text.length);
	const origin = Uint32Array.from({ length: text.length }, (_, index) => index);
	let clean = text;
	for (const { pattern, otherwise } of LINE_PASSES) {
		const end = clean.length;
		let kept = 0;
		let from = 0;
		clean = clean.replace(pattern, (char: string, index: number) => {
			changed[origin[index] as number] = 1;
			if (otherwise === "") {
				origin.copyWithin(kept, from, index);
				kept += index - from;
				from = index + char.length;
			}
			return otherwise;
		});
		if (from > 0) origin.copyWithin(kept, from, end);
	}
	return changed;
};

/**
 * `end`, or the start of the marker it falls inside. A marker is at most ten code units, so only a `<` that close
 * before the cut can open one.
 */
const markerStart = (text: string, end: number): number => {
	const from = Math.max(0, end - MARKER_MAX + 1);
	const open = text.slice(from, end).lastIndexOf("<");
	if (open === -1) return end;
	const start = from + open;
	const marker = MARKER_AT.exec(text.slice(start, start + MARKER_MAX));
	return marker !== null && start + marker[0].length > end ? start : end;
};

/** `end` moved back off the second half of a surrogate pair. */
const pairStart = (text: string, end: number): number =>
	end > 0 && isHighSurrogate(text.charCodeAt(end - 1)) ? end - 1 : end;

/**
 * `text`, already one clean line, cut to `limit` code units with the ellipsis as its last one. `keepSpaces` leaves
 * the spaces before the ellipsis where they are, and `markers` moves a cut that falls inside a marker to its start.
 */
const capped = (text: string, limit: number, keepSpaces: boolean, markers: boolean): string => {
	if (text.length <= limit) return text;
	let end = graphemeStart(text, pairStart(text, limit - ELLIPSIS.length));
	// After the grapheme step, which can move the cut back into a marker when a combining mark follows its `>`. `<`
	// starts a grapheme, so the cut stays on a boundary.
	if (markers) end = markerStart(text, end);
	// A backward scan, never a pattern anchored at the end, which retries from every character of a long run. What
	// is left must not end in a space, unless spaces are kept, or in a joiner, which with the ellipsis after it would
	// no longer be kept. A kept joiner stands between two letters, marks or pictographs, so no space is next to one.
	while (end > 0) {
		const unit = text.charCodeAt(end - 1);
		if ((keepSpaces || unit !== 0x20) && unit !== 0x200c && unit !== 0x200d) break;
		end -= 1;
	}
	return `${text.slice(0, end)}${ELLIPSIS}`;
};

/**
 * Text from another party made safe to hand to an agent or a JSON consumer: a tool result, a refusal reason, a
 * diagnostic.
 *
 * @remarks
 * Audience: code that quotes text it did not write (a third party's config file, front matter, a file name from a
 * checkout) into output a model or another program reads. `JSON.stringify` escapes neither a bidi control nor a TAG
 * character, so such text otherwise reaches its reader with instructions a person reviewing it cannot see.
 *
 * Three forms clean a text. {@link UntrustedText.line} is for prose: one clean, capped line.
 * {@link UntrustedText.block} is for text shown as several lines: it removes what cannot be seen or reorders what is seen
 * and keeps the layout. Both can write such a character as a visible marker instead of removing it (`invisible: "reveal"`), and can mark
 * control characters and space look-alikes on their own (`escapes`, `spaces`).
 * {@link UntrustedText.verbatim} is for a path or an id the reader passes back: it removes only what is never part
 * of a usable name, so an unusual real file name still matches the file.
 *
 * None assumes a terminal, and none escapes anything: this is not a Markdown, HTML or shell quoter, and it
 * removes no ANSI sequence as a unit (an escape sequence loses its ESC and keeps its visible text, `[31m`); for a
 * terminal, `Fmt.sanitize` in `@effected/cli-kit` removes the sequences and then applies `block`. All are pure,
 * synchronous, never throw, and take time linear in the text.
 *
 * Two more are for text that is refused or shown rather than cleaned. {@link UntrustedText.hazards} locates what
 * `line` would change in the text as given, with the class of each character, and {@link UntrustedText.marked} writes
 * the ones a caller selects as markers.
 *
 * The predicates are the character classes the forms are built from, one code point at a time, for code that
 * needs the same classes in its own scan.
 *
 * @example
 * ```ts
 * import { UntrustedText } from "@effected/kit";
 *
 * UntrustedText.line("first\nsecond \u202Ereversed"); // "first second reversed"
 * UntrustedText.line(description, { limit: 200 });
 * UntrustedText.verbatim("docs/My  notes\u202E.md"); // "docs/My  notes.md"
 * ```
 *
 * @public
 */
export class UntrustedText {
	private constructor() {}

	/** The default cap of {@link UntrustedText.line}, in UTF-16 code units. */
	static readonly LINE_LIMIT: number = 500;

	/**
	 * `text` as one plain line of prose: invisible, bidi and TAG characters removed, every control character, line
	 * break and blank filler turned into a space, runs of white space collapsed to one space, the ends trimmed, and
	 * the result cut to `limit` code units with a last character of `…` when it is longer.
	 *
	 * @remarks
	 * Applying it twice gives what applying it once gives. For text that keeps its lines and its spacing, use
	 * {@link UntrustedText.block}, which removes less: it keeps private-use code points, the braille blank, and a bidi
	 * mark in right-to-left prose. What each class of character becomes here:
	 *
	 * - **C0 and C1 controls and every line break** (LF, CR, VT, FF, U+0085, U+2028, U+2029, tab included): a space.
	 * - **Bidi controls** (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069): removed. A left-to-right or
	 *   right-to-left mark that fixed where a punctuation mark sits in mixed-direction prose is lost with them; no
	 *   letter changes.
	 * - **TAG characters** (U+E0000 to U+E007F): removed, all of them. They spell ASCII a reader cannot see, and an
	 *   emoji tag sequence cannot be told from one carrying a payload, so a subdivision flag (England, Scotland, Wales)
	 *   becomes its base, the plain black flag.
	 * - **Zero-width joiner and non-joiner** (U+200D, U+200C): kept only where they do their work, as a single joiner
	 *   directly between two of: a letter outside ASCII, a combining mark, a pictograph (with its skin tone or emoji
	 *   selector). That keeps an emoji family or profession sequence, Persian and Indic spelling. Any other one is
	 *   removed: a run of them, one at an edge, one beside a space, punctuation or an ASCII letter. This narrows the
	 *   hidden channel a run of joiners gives and does not close it.
	 * - **Variation selectors**: U+FE0F and U+FE0E are kept directly after a character that has an emoji form (a red
	 *   heart, a keycap digit), one at most, and removed anywhere else. Every other selector is removed (U+FE00 to
	 *   U+FE0D, U+E0100 to U+E01EF, the Mongolian ones): 256 of them encode a byte each. An ideographic or
	 *   mathematical variant then shows its base glyph.
	 * - **Other invisible characters**: removed. Zero-width space, word joiner, U+FEFF (a byte order mark, or a
	 *   zero-width no-break space), soft hyphen U+00AD, the invisible operators, the combining grapheme joiner, the
	 *   interlinear annotation controls U+FFF9 to U+FFFB (the annotation text between them stays, now in plain view),
	 *   the object replacement character U+FFFC, and every other format or default-ignorable code point. The format
	 *   characters that draw a glyph (the Arabic number and verse signs) are kept.
	 * - **Blank fillers** (braille blank U+2800, Hangul fillers U+3164, U+115F, U+1160, U+FFA0): a space. They draw
	 *   an empty cell and are not white space, so they would survive trimming.
	 * - **Lone surrogates**: U+FFFD each, so the result is well-formed Unicode. A valid pair is never touched.
	 * - **Private-use code points and noncharacters**: removed. They have no meaning to a reader who shares no
	 *   private agreement with the writer. An unassigned code point is kept: it draws a missing-glyph box, and
	 *   removing it would drop characters newer than the runtime's Unicode tables.
	 * - **White space of any kind** (no-break space, the wide spaces): one ASCII space per run.
	 *
	 * `whitespace: "preserve"` is for a row padded into columns, and changes the white-space rule alone: every space
	 * is kept, each other white-space character, control, line break and blank filler is one space, and neither end
	 * is trimmed. Every removal above is the same, and so is the cap, which counts the padding and keeps the spaces
	 * before its `…`. Columns stay aligned when the text is padded with spaces; a tab is one space, not a tab stop,
	 * and a wide space (U+3000) is one space, not two cells.
	 *
	 * The cut never splits a surrogate pair. Where the runtime has `Intl.Segmenter` it also falls back to the start
	 * of the grapheme it lands in (an emoji sequence, a letter with its marks), unless that grapheme is longer than
	 * 64 code units. Stacked combining marks are visible text and are kept.
	 *
	 * @param text - the text to clean
	 * @param options - the cap, and whether white space collapses
	 *
	 * @example
	 * ```ts
	 * import { UntrustedText } from "@effected/kit";
	 *
	 * UntrustedText.line("  name      status  "); // "name status"
	 * UntrustedText.line("  name      status  ", { whitespace: "preserve" }); // "  name      status  "
	 * ```
	 */
	static line(text: string, options?: UntrustedTextLineOptions): string {
		const limit = options?.limit;
		const cap = limit === undefined || Number.isNaN(limit) ? UntrustedText.LINE_LIMIT : Math.max(1, Math.floor(limit));
		const preserve = options?.whitespace === "preserve";
		const mark: Mark = options?.invisible === "reveal" ? markerOf : undefined;
		const controls = mark !== undefined || options?.escapes === "reveal";
		const spaces = options?.spaces === "reveal";
		// A filler is revealed with the invisible characters; a control with them or on its own. With neither
		// revealed, the common case, there is no callback.
		const spaced: Mark = controls
			? (char) => (isFolded(char) || (char.charCodeAt(0) > 0x9f && mark === undefined) ? " " : markerOf(char))
			: undefined;
		let clean = spaces ? text.replace(SPACE_LOOKALIKE, markerOf) : text;
		for (const { pattern, otherwise } of LINE_PASSES) {
			clean = swap(clean, pattern, pattern === TO_SPACE ? spaced : mark, otherwise);
		}
		const line = preserve ? clean.replace(WHITE_SPACE_NOT_SPACE, " ") : clean.replace(WHITE_SPACE, " ").trim();
		return capped(line, cap, preserve, controls || spaces);
	}

	/**
	 * `text` with its layout kept and nothing in it that a reader cannot see or that reorders what a reader sees:
	 * bidi controls, TAG characters and other invisible characters removed, and every line, space and indent left
	 * where it stands.
	 *
	 * @remarks
	 * For text shown as several lines: a table, a diff, a block of output. Nothing is collapsed, trimmed or cut, a
	 * line feed, a CR LF line end and a tab are kept, and every space of any kind stays as it is. It is the pass
	 * `Fmt.sanitize` in `@effected/cli-kit` runs after it has removed escape sequences, so everything that package
	 * draws on a terminal has been through it. {@link UntrustedText.line} is the stronger form for one line of prose
	 * handed to an agent: it also removes private-use code points and the braille blank, folds every line break and
	 * caps the length.
	 *
	 * What each class of character becomes, and why:
	 *
	 * - **Bidi embeddings, overrides and isolates** (U+202A to U+202E, U+2066 to U+2069): removed. They reorder
	 *   whole runs of text, so a reader approves one thing and the program holds another. A balanced, properly
	 *   nested pair of isolates is removed too, on a line with right-to-left letters as on any other: inside a
	 *   right-to-left isolate a number is drawn before the Latin word that follows it in the text, and nested
	 *   isolates are drawn in the opposite order, so a balanced pair still shows text in an order it is not stored
	 *   in, and no rule short of the bidi algorithm tells an honest pair from that. Right-to-left text keeps its
	 *   letters, joiners and marks without them; a program that needs isolates in its own strings passes
	 *   `invisible: "keep"` for those strings.
	 * - **Bidi marks** (U+200E, U+200F, U+061C): kept on a line that has a right-to-left letter, one per run, and
	 *   removed from any other line. A mark moves only the neutral characters next to it, which is how
	 *   right-to-left prose puts a full stop or a bracket on the correct side; on a line with no right-to-left
	 *   letter it has no honest work.
	 * - **TAG characters** (U+E0000 to U+E007F): removed, all of them. They spell ASCII nobody can see, and a
	 *   subdivision flag cannot be told from a payload, so the flag of England becomes its base, the black flag.
	 * - **Zero-width joiner and non-joiner** (U+200D, U+200C): kept only where they do their work, by the rule of
	 *   {@link UntrustedText.line}: one joiner directly between letters outside ASCII, combining marks or
	 *   pictographs. An emoji family, a profession and Persian or Indic spelling draw as written.
	 * - **Variation selectors**: U+FE0F and U+FE0E are kept directly after a character that has an emoji form, one at
	 *   most. Every other selector is removed (U+FE00 to U+FE0D, U+E0100 to U+E01EF, the Mongolian ones): each
	 *   encodes a value nobody sees, and the base glyph is then drawn.
	 * - **Other invisible characters**: removed. Zero-width space, word joiner, U+FEFF, soft hyphen (a terminal
	 *   draws it or not, so its width is unknown), the invisible operators, the combining grapheme joiner, the
	 *   interlinear annotation controls and every other format or default-ignorable code point. The format
	 *   characters that draw a glyph (the Arabic number and verse signs) are kept.
	 * - **Control characters**: tab and line feed are kept, and so is a carriage return directly before a line feed,
	 *   the two being one line end. Any other carriage return becomes a space: on its own it ends no line, it moves
	 *   a terminal to the start of the line, where the text after it overwrites the text before it
	 *   (`safe text` CR `EVIL`). Vertical tab, form feed and next line (U+0085) become a space, one each, and every
	 *   other C0 or C1 control is removed.
	 * - **Line and paragraph separators** (U+2028, U+2029): a space each. Nothing that lays text out splits a line
	 *   at one, and a terminal draws them as nothing or as a box, so a space is the one answer every reader agrees on.
	 *   A space and not a line feed, because turning one into a line break would start a line the caller did not
	 *   write.
	 * - **Hangul fillers** (U+3164, U+115F, U+1160, U+FFA0): a space each. They draw an empty cell of a width
	 *   terminals disagree on.
	 * - **The braille blank** (U+2800): kept. It draws one blank cell, exactly as wide as it measures, and hides
	 *   nothing a space would not. It is also the character `CommandNeutralizer` in `@effected/github-commands` puts
	 *   in front of a workflow command, so text that was neutralized stays neutralized when it passes through here.
	 * - **Private-use code points**: kept. They are glyphs a program writes on purpose (the icons of a patched
	 *   terminal font) and are seen, not hidden.
	 * - **Lone surrogates and noncharacters**: U+FFFD each, so the result is well-formed Unicode and still shows that
	 *   something stood there. An unassigned code point is kept, and so is the object replacement character U+FFFC,
	 *   which draws a glyph.
	 *
	 * That list is the default, `invisible: "remove"`. With `"reveal"` every character the list removes or replaces
	 * is written as a marker instead ({@link UntrustedText.marker}): the removed classes, a stray joiner, selector
	 * or bidi mark, and also what would become a space or U+FFFD, so `<U+2028>`, `<U+000B>`, `<U+3164>`, `<U+D83D>`
	 * and `<U+FFFF>` are shown as what they are. What the list keeps is not marked: a joiner or a selector doing its
	 * work, a bidi mark on a right-to-left line, tab, line feed and a CR LF line end, private-use glyphs, the braille
	 * blank. Two details follow from the markers being text: a joiner whose neighbour was itself marked is marked
	 * (it no longer stands between two letters), and two bidi marks with a marker between them are both kept. With
	 * `"keep"` only the control-character rule applies and everything else is returned as given, for text the
	 * caller wrote itself; an unclosed override then acts on whatever follows it on the line.
	 *
	 * Two more choices name a class each and work under every `invisible`. `escapes: "reveal"` writes every control
	 * character as a marker, the ESC of an escape sequence included, so a sequence reads `<U+001B>[31m`; a lone
	 * carriage return reads `<U+000D>`. `spaces: "reveal"` writes each space that is not U+0020 and draws like one
	 * (U+00A0, U+3000, U+1680, U+2000 to U+200A, U+202F, U+205F) as a marker; without it they are kept as the
	 * visible layout they are, by `"reveal"` too.
	 *
	 * Under each treatment, applying it twice gives what applying it once gives, and the time is linear in the
	 * text. An escape sequence is not removed as a unit: its ESC goes (or is marked) and its visible text (`[31m`)
	 * stays.
	 *
	 * Under each treatment, no single character it removes, replaces or marks can turn text `CommandNeutralizer`
	 * passed into a workflow command: what is removed outright the runner already reads as absent, a space, U+FFFD
	 * or a marker stands where the character stood, and `"keep"` removes control characters alone.
	 *
	 * @param text - the text to clean
	 * @param options - `invisible`, the treatment: `"remove"` by default, `"reveal"` or `"keep"`; `escapes` and
	 *   `spaces`, which reveal control characters and space look-alikes whatever `invisible` is
	 *
	 * @example
	 * ```ts
	 * import { UntrustedText } from "@effected/kit";
	 *
	 * UntrustedText.block("name\tstatus\n  first \u202Edesrever"); // "name\tstatus\n  first desrever"
	 * UntrustedText.block("first \u202Edesrever", { invisible: "reveal" }); // "first <U+202E>desrever"
	 * ```
	 */
	static block(text: string, options?: UntrustedTextBlockOptions): string {
		if (PLAIN.test(text)) return text;
		const invisible = options?.invisible ?? "remove";
		if (invisible !== "keep") return blockWith(text, marksOf(invisible, options, markerOf));
		if (options?.escapes !== "reveal" && options?.spaces !== "reveal") return keepClean(text);
		return keepPieces(text, options)
			.map((piece) => piece.text)
			.join("");
	}

	/**
	 * {@link UntrustedText.block} in pieces: the kept text and each marker apart, in order, so a caller can paint the
	 * markers. Joining every piece's `text` gives exactly what `block` returns for the same options, with
	 * `invisible` taken as `"reveal"` when it is not given.
	 *
	 * @remarks
	 * It is how a marker is told from the same characters in the text itself: a literal `<U+202E>` someone typed is
	 * kept text here, with no `codePoint`, where in the joined string the two read alike. No piece is empty, text
	 * with nothing to reveal is one piece, and text that cleans to nothing is no piece.
	 *
	 * @param text - the text to clean
	 * @param options - as for `block`; `invisible` is `"reveal"` by default here
	 */
	static revealed(text: string, options?: UntrustedTextBlockOptions): ReadonlyArray<UntrustedTextSpan> {
		if (text === "") return [];
		if (PLAIN.test(text)) return [{ text }];
		const invisible = options?.invisible ?? "reveal";
		if (invisible === "keep") return keepPieces(text, options);
		const bracketed = blockWith(
			text,
			marksOf(invisible, options, (char) => `${OPEN}${markerOf(char)}${CLOSE}`),
		);
		const spans: Array<UntrustedTextSpan> = [];
		let from = 0;
		for (const match of bracketed.matchAll(BRACKETED)) {
			if (match.index > from) spans.push({ text: bracketed.slice(from, match.index) });
			spans.push({ text: match[0].slice(1, -1), codePoint: Number.parseInt(match[1] as string, 16) });
			from = match.index + match[0].length;
		}
		if (from < bracketed.length) spans.push({ text: bracketed.slice(from) });
		return spans;
	}

	/**
	 * How a revealed code point is written: `<U+` and its number in upper-case hexadecimal, at least four digits, then
	 * `>`. `<U+202E>`, `<U+000B>`, `<U+E0041>`; a lone surrogate is its own value, `<U+D83D>`.
	 *
	 * @remarks
	 * A marker is ASCII, four to six digits and ten code units at most, so it is as wide as it is long, cannot reorder
	 * anything, and holds no character a second pass would mark: revealing revealed text changes nothing. It is not
	 * escaped against the text around it. Text that already says `<U+202E>` reads the same as a marker in the
	 * string; {@link UntrustedText.revealed} tells them apart.
	 *
	 * @param codePoint - the code point
	 */
	static marker(codePoint: number): string {
		return `<U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}>`;
	}

	/**
	 * `text` as a name, a path or an id that can be passed back: line breaks, C0 and C1 control characters, bidi
	 * controls and TAG characters removed (to nothing, never to a space), and everything else exactly as given.
	 *
	 * @remarks
	 * No white space is collapsed or trimmed, nothing is cut, and joiners, variation selectors, U+FEFF, soft hyphens,
	 * fillers and private-use code points all stay: each can be part of a real file name, and a name rewritten here
	 * would no longer match the file. A lone surrogate stays too, since a Windows file name can hold one;
	 * `JSON.stringify` writes it as an escape.
	 *
	 * A name that does hold a removed character (POSIX allows a tab or a line feed in one) comes back without it and
	 * no longer names the file. Compare the result with the input to detect that. Cap a long value separately: a
	 * cut name is not a name.
	 *
	 * Applying it twice gives what applying it once gives.
	 *
	 * @param text - the name, path or id
	 */
	static verbatim(text: string): string {
		return text.replace(UNSAFE, "");
	}

	/**
	 * Each code point of `text` that {@link UntrustedText.line} removes or replaces with another character, in order:
	 * where it stands in `text` as given, how long it is and what it is. For a check that refuses or points at such
	 * text instead of cleaning it.
	 *
	 * @remarks
	 * The entries are relative to `line` with its default options, and come from the same passes. `line` replaces a
	 * `"control"`, a `"line-break"` and a `"filler"` with a space and a `"lone-surrogate"` with U+FFFD, and removes
	 * every other kind; doing that to exactly the reported spans, and then folding white space and cutting, gives what
	 * `line` gives. What `verbatim` removes is exactly the entries whose `verbatim` is `true`.
	 *
	 * Not reported, because it is layout and not a hidden character: white space that `line` only folds (a run of
	 * spaces, the ends it trims, a no-break or wide space it writes as a plain one) and the text its `limit` cuts off.
	 * A tab and a line feed are reported, since `line` replaces each; filter on `codePoint` or `kind` where they are
	 * allowed.
	 *
	 * A joiner or a presentation selector that does its work is kept by `line` and is no entry, so a Persian word with
	 * a U+200C and an emoji sequence have none. Each is judged beside the characters that are left once the invisible
	 * ones are removed, as `line` judges it. To refuse even those, as in a file name, scan with
	 * {@link UntrustedText.isJoiner} and {@link UntrustedText.isPresentationSelector}; to allow more, leave out a kind:
	 * `"bidi-mark"`, `"joiner"` and `"variation-selector"` are the ones honest prose holds. Leave out `"private-use"`
	 * too where a glyph of an icon font is welcome, as `block` keeps it: the kind covers more than 137,000 code points.
	 *
	 * {@link UntrustedText.block} keeps some of what is reported here, such as line feeds, private-use glyphs and a
	 * bidi mark in right-to-left prose; {@link UntrustedText.revealed} shows what it changes.
	 *
	 * @param text - the text to examine
	 *
	 * @example
	 * ```ts
	 * import { UntrustedText } from "@effected/kit";
	 *
	 * UntrustedText.hazards("ab\u202Ec");
	 * // [{ offset: 2, length: 1, codePoint: 0x202e, kind: "bidi", verbatim: true }]
	 *
	 * const ORTHOGRAPHIC = new Set(["bidi-mark", "joiner", "variation-selector"]);
	 * const refused = UntrustedText.hazards(title).filter((hazard) => !ORTHOGRAPHIC.has(hazard.kind));
	 * ```
	 */
	static hazards(text: string): ReadonlyArray<UntrustedTextHazard> {
		if (PRINTABLE.test(text)) return [];
		const changed = changedOffsets(text);
		const hazards: Array<UntrustedTextHazard> = [];
		for (let offset = changed.indexOf(1); offset !== -1; offset = changed.indexOf(1, offset + 1)) {
			const codePoint = text.codePointAt(offset) as number;
			const char = String.fromCodePoint(codePoint);
			hazards.push({
				offset,
				length: char.length,
				codePoint,
				kind: hazardKind(codePoint, char),
				verbatim: IS_UNSAFE.test(char),
			});
		}
		return hazards;
	}

	/**
	 * `text` with each of its {@link UntrustedText.hazards} written as a marker, `<U+202E>`, and everything else
	 * exactly as given. For quoting a refused value so that a reader sees what is in it.
	 *
	 * @remarks
	 * `select` chooses which hazards are marked; every one by default. `(hazard) => hazard.verbatim` marks exactly what
	 * {@link UntrustedText.verbatim} removes, so two names that differ only by a bidi mark read differently. A hazard
	 * that is not selected stays in the text as it is.
	 *
	 * Nothing is folded, trimmed or cut. A line break is a hazard and is marked too, so the result of the default or of
	 * the `verbatim` selection is one line. A `<U+202E>` already typed in the text reads like a marker; the offsets of
	 * `hazards` tell them apart. Cap the result with {@link UntrustedText.cutAt}, which splits no marker.
	 *
	 * @param text - the text to mark
	 * @param select - whether to mark a hazard; all of them when it is not given
	 *
	 * @example
	 * ```ts
	 * import { UntrustedText } from "@effected/kit";
	 *
	 * UntrustedText.marked("key\u200E", (hazard) => hazard.verbatim); // "key<U+200E>"
	 * ```
	 */
	static marked(text: string, select?: (hazard: UntrustedTextHazard) => boolean): string {
		let out = "";
		let from = 0;
		for (const hazard of UntrustedText.hazards(text)) {
			if (select !== undefined && !select(hazard)) continue;
			out += text.slice(from, hazard.offset) + UntrustedText.marker(hazard.codePoint);
			from = hazard.offset + hazard.length;
		}
		return out + text.slice(from);
	}

	/**
	 * Where to cut `text` so that at most `limit` UTF-16 code units are kept and neither a surrogate pair nor a marker
	 * is split: `limit`, or the start of the pair or the marker it falls inside, or the length of a text within it.
	 *
	 * @remarks
	 * For a caller with a cap and an ellipsis of its own; {@link UntrustedText.line} cuts for itself. It changes no
	 * text and does not look at graphemes. Anything written like a marker counts as one, a `<U+202E>` typed in the text
	 * included. A fraction is rounded down, and a negative limit or `NaN` is `0`.
	 *
	 * @param text - the text to cut
	 * @param limit - the most code units to keep
	 *
	 * @example
	 * ```ts
	 * import { UntrustedText } from "@effected/kit";
	 *
	 * const marked = "ab<U+202E>cd";
	 * marked.slice(0, UntrustedText.cutAt(marked, 6)); // "ab"
	 * ```
	 */
	static cutAt(text: string, limit: number): number {
		if (text.length <= limit) return text.length;
		const end = Number.isNaN(limit) ? 0 : Math.max(0, Math.floor(limit));
		return markerStart(text, pairStart(text, end));
	}

	/**
	 * Whether a code point is a C0 or C1 control character: U+0000 to U+001F, U+007F, and U+0080 to U+009F
	 * (general category Cc). Tab, line feed and carriage return are controls.
	 */
	static isControl(codePoint: number): boolean {
		return (codePoint >= 0 && codePoint <= 0x1f) || (codePoint >= 0x7f && codePoint <= 0x9f);
	}

	/**
	 * Whether a code point ends a line: line feed, vertical tab, form feed, carriage return, next line U+0085, and
	 * the line and paragraph separators U+2028 and U+2029.
	 */
	static isLineBreak(codePoint: number): boolean {
		return (
			(codePoint >= 0x0a && codePoint <= 0x0d) || codePoint === 0x85 || codePoint === 0x2028 || codePoint === 0x2029
		);
	}

	/**
	 * Whether a code point is a bidirectional control: the Arabic letter mark U+061C, the left-to-right and
	 * right-to-left marks U+200E and U+200F, the embeddings and overrides U+202A to U+202E, and the isolates U+2066
	 * to U+2069.
	 */
	static isBidiControl(codePoint: number): boolean {
		return (
			codePoint === 0x061c ||
			codePoint === 0x200e ||
			codePoint === 0x200f ||
			(codePoint >= 0x202a && codePoint <= 0x202e) ||
			(codePoint >= 0x2066 && codePoint <= 0x2069)
		);
	}

	/** Whether a code point is in the Unicode TAG block, U+E0000 to U+E007F. */
	static isTag(codePoint: number): boolean {
		return codePoint >= 0xe0000 && codePoint <= 0xe007f;
	}

	/**
	 * Whether a code point is one {@link UntrustedText.line} removes wherever it stands: a format or default-ignorable
	 * code point (bidi controls and TAG characters among them), a private-use code point, a noncharacter or U+FFFC.
	 *
	 * @remarks
	 * `false` for the joiners and the two presentation selectors, which `line` judges by their neighbours, for the
	 * blank fillers and the control characters, which become a space, and for a surrogate. Slower than the other
	 * predicates: it reads the runtime's Unicode tables.
	 */
	static isInvisible(codePoint: number): boolean {
		return isCodePoint(codePoint) && IS_INVISIBLE.test(String.fromCodePoint(codePoint));
	}

	/**
	 * Whether a code point draws an empty cell without being white space: the braille blank U+2800 and the Hangul
	 * fillers U+3164, U+115F, U+1160 and U+FFA0.
	 */
	static isBlankFiller(codePoint: number): boolean {
		return (
			codePoint === 0x2800 ||
			codePoint === 0x3164 ||
			codePoint === 0x115f ||
			codePoint === 0x1160 ||
			codePoint === 0xffa0
		);
	}

	/** Whether a code point is the zero-width non-joiner U+200C or the zero-width joiner U+200D. */
	static isJoiner(codePoint: number): boolean {
		return codePoint === 0x200c || codePoint === 0x200d;
	}

	/** Whether a code point is the text or the emoji presentation selector, U+FE0E or U+FE0F. */
	static isPresentationSelector(codePoint: number): boolean {
		return codePoint === 0xfe0e || codePoint === 0xfe0f;
	}
}
