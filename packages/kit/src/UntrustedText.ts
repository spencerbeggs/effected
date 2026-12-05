/**
 * Options for {@link UntrustedText.line}.
 *
 * @public
 */
export interface UntrustedTextLineOptions {
	/**
	 * The longest result, in UTF-16 code units and counting the ellipsis; {@link UntrustedText.LINE_LIMIT} by
	 * default. A fraction is rounded down, anything below `1` is `1` (the result is then the ellipsis alone), `NaN` is
	 * the default and `Infinity` never cuts.
	 */
	readonly limit?: number | undefined;
}

/** What a cut line ends with. One code unit, counted in the limit, and left alone by a second pass. */
const ELLIPSIS = "…";

/** A lone surrogate: in a `u` pattern a paired one is read as its code point and is no match. */
const LONE_SURROGATE = /\p{Cs}/gu;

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

/** One C0 or C1 control, or one blank filler: each becomes a space, one for one, before white space collapses. */
const TO_SPACE = new RegExp(`[\\p{Cc}${BLANK_FILLER}]`, "gu");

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

const WHITE_SPACE = /\s+/gu;

/** What {@link UntrustedText.verbatim} removes: controls, line and paragraph separators, bidi controls, TAGs. */
const UNSAFE = /[\p{Cc}\u2028\u2029\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/gu;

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

/** `text`, already one clean line, cut to `limit` code units with the ellipsis as its last one. */
const capped = (text: string, limit: number): string => {
	if (text.length <= limit) return text;
	let end = limit - ELLIPSIS.length;
	if (end > 0 && isHighSurrogate(text.charCodeAt(end - 1))) end -= 1;
	end = graphemeStart(text, end);
	// A backward scan, never a pattern anchored at the end, which retries from every character of a long run. What
	// is left must not end in a space, or in a joiner, which with the ellipsis after it would no longer be kept.
	while (end > 0) {
		const unit = text.charCodeAt(end - 1);
		if (unit !== 0x20 && unit !== 0x200c && unit !== 0x200d) break;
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
 * Two forms. {@link UntrustedText.line} is for prose: one clean, capped line. {@link UntrustedText.verbatim} is for
 * a path or an id the reader passes back: it removes only what is never part of a usable name, so an unusual real
 * file name still matches the file.
 *
 * Neither assumes a terminal, and neither escapes anything: this is not a Markdown, HTML or shell quoter, and it
 * removes no ANSI sequence as a unit (an escape sequence loses its ESC and keeps its visible text, `[31m`). Both are
 * pure, synchronous, never throw, and take time linear in the text.
 *
 * The predicates are the character classes the two forms are built from, one code point at a time, for code that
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
	 * Applying it twice gives what applying it once gives. What each class of character becomes:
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
	 * The cut never splits a surrogate pair. Where the runtime has `Intl.Segmenter` it also falls back to the start
	 * of the grapheme it lands in (an emoji sequence, a letter with its marks), unless that grapheme is longer than
	 * 64 code units. Stacked combining marks are visible text and are kept.
	 *
	 * @param text - the text to clean
	 * @param options - the cap
	 */
	static line(text: string, options?: UntrustedTextLineOptions): string {
		const limit = options?.limit;
		const cap = limit === undefined || Number.isNaN(limit) ? UntrustedText.LINE_LIMIT : Math.max(1, Math.floor(limit));
		const line = text
			.replace(LONE_SURROGATE, "\uFFFD")
			.replace(INVISIBLE, "")
			.replace(TO_SPACE, " ")
			.replace(STRAY_SELECTOR, "")
			.replace(STRAY_JOINER, "")
			.replace(WHITE_SPACE, " ")
			.trim();
		return capped(line, cap);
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
