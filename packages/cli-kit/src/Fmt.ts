import type {
	DurationWordsOptions as KitDurationWordsOptions,
	DurationWordsUnit as KitDurationWordsUnit,
	UntrustedTextSpan,
} from "@effected/kit";
import { DurationWords, ErrorText, UntrustedText } from "@effected/kit";
import { EditDistance } from "@effected/source";
import { Duration, Option } from "effect";
import { displayWidth, graphemes, isEscapeOnly, stripAnsi } from "./internal/displayWidth.js";

/**
 * Options for {@link Fmt.truncate}.
 *
 * @public
 */
export interface TruncateOptions {
	/** Marks the cut; `…` by default. Counted by display width. */
	readonly ellipsis?: string | undefined;
}

/**
 * Options for {@link Fmt.percent}.
 *
 * @public
 */
export interface PercentOptions {
	/** Decimal places to round to; `1` by default. A trailing zero decimal is dropped. */
	readonly digits?: number | undefined;
	/**
	 * What the input is scaled to: `1` (the default) is a ratio from 0 to 1, `100` is already a percentage from 0
	 * to 100, as istanbul's coverage numbers are.
	 */
	readonly scale?: 1 | 100 | undefined;
}

/**
 * Options for {@link Fmt.pad}.
 *
 * @public
 */
export interface PadOptions {
	/**
	 * Where the text sits in the padded field: `left` (the default) fills on the right, `right` fills on the left, and
	 * `center` splits the fill, the odd column going on the right.
	 */
	readonly align?: "left" | "right" | "center" | undefined;
	/** The fill, one column wide; a space by default. Anything that is not exactly one column wide is a space. */
	readonly fill?: string | undefined;
}

/**
 * Options for {@link Fmt.suggest}.
 *
 * @public
 */
export interface SuggestOptions {
	/** The most edits a suggestion may be away from the input; `2` by default, as `effect/cli` uses. */
	readonly maxDistance?: number | undefined;
}

/**
 * A unit {@link Fmt.durationWords} can write, largest first: `@effected/kit`'s `DurationWordsUnit`.
 *
 * @public
 */
export type DurationWordsUnit = KitDurationWordsUnit;

/**
 * Options for {@link Fmt.durationWords}: `@effected/kit`'s `DurationWordsOptions`.
 *
 * @public
 */
export type DurationWordsOptions = KitDurationWordsOptions;

/**
 * What happens to a character a reader cannot see, or that reorders what a reader sees.
 *
 * - `"remove"`: it is removed, or becomes a space or U+FFFD. The default everywhere but a diff.
 * - `"reveal"`: it is written as a marker, `<U+202E>`, so a reader sees it was there. The default of a diff.
 * - `"keep"`: it is written as given, for text the program vouches for. Escape sequences and control characters
 *   are still removed.
 *
 * @public
 */
export type InvisiblePolicy = "remove" | "reveal" | "keep";

/**
 * What happens to an escape sequence: `"remove"`, the default, takes a complete ANSI or OSC sequence out as a unit;
 * `"reveal"` writes the control characters of it as markers and leaves the rest as the visible text it is,
 * `<U+001B>[31m`.
 *
 * @public
 */
export type EscapePolicy = "remove" | "reveal";

/**
 * What happens to a space that is not U+0020 and draws like one (U+00A0, U+3000, U+1680, U+2000 to U+200A, U+202F,
 * U+205F): `"keep"`, the default everywhere but a diff that reveals, or `"reveal"`, a marker each, `<U+00A0>`.
 *
 * @public
 */
export type SpacePolicy = "keep" | "reveal";

/**
 * Options for {@link Fmt.sanitize}, and the three choices every surface that sanitises text takes: a raw-text
 * `Doc` block, the render context and `Doc.print`.
 *
 * @public
 */
export interface SanitizeOptions {
	/** What happens to an invisible or reordering character; `"remove"` by default. See {@link InvisiblePolicy}. */
	readonly invisible?: InvisiblePolicy | undefined;
	/**
	 * What happens to an escape sequence and to any other control character; `"remove"` by default.
	 *
	 * @remarks
	 * With `"reveal"` no sequence is removed as a unit. Every C0 and C1 control but line feed and a carriage return
	 * before a line feed is written as a marker, whatever `invisible` says, and the other characters of a sequence
	 * stay as text: `ESC [ 3 1 m` reads `<U+001B>[31m`, and an OSC hyperlink reads
	 * `<U+001B>]8;;https://…<U+0007>`, its terminator marked too. Nothing of the sequence is hidden and none of it
	 * can act: no ESC is left. It is for a view that shows tampering, where a diff that added a colour change must
	 * show it. A test runner's diff carries colour of its own, which is why the default removes.
	 */
	readonly escapes?: EscapePolicy | undefined;
	/**
	 * What happens to a space look-alike; `"keep"` by default, and `"reveal"` by default in `Doc.diff` and
	 * `Doc.diffText` where they reveal. See {@link SpacePolicy}.
	 *
	 * @remarks
	 * They are visible layout, so `invisible` never touches them: `"remove"` keeps them, and `"reveal"` marks them
	 * only with this option. With it, a line that swapped a space for a no-break space reads `a<U+00A0>b` and not
	 * the same as the line it replaced.
	 */
	readonly spaces?: SpacePolicy | undefined;
}

/** What the default does first: complete escape sequences removed, a tab a space. With escapes revealed, the tab alone. */
const prepared = (input: string, options: SanitizeOptions | undefined): string =>
	(options?.escapes === "reveal" ? input : stripAnsi(input)).replace(/\t/g, " ");

/**
 * Text made safe to lay out and print: complete ANSI and OSC sequences removed, a tab turned into a space, and then
 * `UntrustedText.block` under the chosen treatment, which handles every other control character and every character
 * a reader cannot see or that reorders what a reader sees.
 *
 * @remarks
 * Stripping complete sequences is not enough on its own: a lone ESC survives it, and so does whatever would
 * complete a sequence once two adjacent pieces of text are joined (`ESC` in one node, `[31m` in the next). With
 * every ESC and C0 or C1 control gone after the strip, nothing can reassemble, so the width of the text equals what
 * a terminal shows. A tab counts as no columns but draws up to eight, hence the space.
 *
 * @internal
 */
export const sanitize = (input: string, options?: SanitizeOptions): string =>
	UntrustedText.block(prepared(input, options), options);

/**
 * {@link sanitize} in pieces: kept text and each marker apart, so a renderer paints the markers. `invisible` is
 * `"remove"` when not given, as for `sanitize`.
 *
 * @internal
 */
export const sanitizeRevealed = (input: string, options: SanitizeOptions): ReadonlyArray<UntrustedTextSpan> =>
	UntrustedText.revealed(prepared(input, options), { ...options, invisible: options.invisible ?? "remove" });

/**
 * Small, pure formatting primitives for terminal output.
 *
 * @public
 */
export class Fmt {
	private constructor() {}

	/**
	 * Text made safe to lay out and print, exactly as the renderers make it: escape sequences and control characters
	 * removed, a tab turned into a space, and every character a reader cannot see, or that reorders what a reader
	 * sees, removed unless `options.invisible` says to reveal or keep it.
	 *
	 * @remarks
	 * For a `render` or any other text a program builds by hand from data it does not control: an error message, a
	 * file name, a value from the environment. Everything this package draws (a document, a message, a log line, the
	 * failure report, a shown path, a widget's rows) has been through it. No space is collapsed or trimmed.
	 *
	 * Two control characters stay: a line feed, and a carriage return directly before a line feed (a CR LF line
	 * end). So the result can hold several lines: split it on `/\r?\n/` if the text must be one. A carriage return
	 * anywhere else is not a line end and becomes a space, because a terminal that meets one moves to the start of
	 * the line and draws what follows over what came before. Every other control is removed or, for the odd line
	 * breaks below, becomes a space.
	 *
	 * Two steps. Complete ANSI and OSC sequences go first, as {@link Fmt.stripAnsi} removes them, and a tab becomes a
	 * space. The rest is `UntrustedText.block` from `@effected/kit`, whose documentation gives the reason for each
	 * class:
	 *
	 * - **removed**: every C0 and C1 control but the ones named here (a stray ESC, BEL, BS, DEL), the bidi
	 *   embeddings, overrides and isolates (U+202A to U+202E, U+2066 to U+2069), TAG characters (U+E0000 to U+E007F),
	 *   zero-width space, word joiner, U+FEFF, soft hyphen and every other invisible format character, and every
	 *   variation selector but an emoji or text selector directly after a character that has an emoji form;
	 * - **a space each**: a tab, a carriage return that is not before a line feed, vertical tab, form feed, next
	 *   line (U+0085), the line and paragraph separators (U+2028, U+2029) and the Hangul fillers. One space for each
	 *   character: a run of three such separators is three spaces, not one space and not a line break, so collapse
	 *   runs before sanitising if the text needs them collapsed;
	 * - **U+FFFD**: a lone surrogate and a noncharacter;
	 * - **kept where they do their work**: a zero-width joiner or non-joiner between letters outside ASCII, marks or
	 *   pictographs (an emoji family, Persian and Indic spelling), and a left-to-right, right-to-left or Arabic letter
	 *   mark on a line that has a right-to-left letter;
	 * - **kept**: private-use code points, which are glyphs a program writes on purpose (a patched font's icons), and
	 *   the braille blank U+2800, which draws one blank cell and is what keeps a neutralized workflow command
	 *   neutralized.
	 *
	 * {@link Fmt.width} of the result is what a terminal draws: nothing left in it has a width terminals disagree on
	 * for being invisible. Applying it twice gives what applying it once gives.
	 *
	 * Sanitise first and neutralize workflow commands last, as the renderers do: removing an escape sequence can
	 * join two colons that stood apart.
	 *
	 * That is the default treatment, `invisible: "remove"`. The two others:
	 *
	 * - `"reveal"` writes each character the default would remove or replace as a marker, `<U+202E>` (four to six
	 *   upper-case hexadecimal digits; `<U+000B>`, `<U+E0041>`, a lone surrogate `<U+D83D>`), the ones that would
	 *   become a space or U+FFFD included. What the default keeps is not marked. A marker is ASCII, so it counts its
	 *   own columns in {@link Fmt.width} and reorders nothing. It is not escaped: text that already reads
	 *   `<U+202E>` looks the same in the string, and only a renderer, which paints the markers, shows the
	 *   difference. Complete escape sequences are still removed as units, never marked.
	 * - `"keep"` is for text the program wrote itself. It exempts the invisible and reordering classes and nothing
	 *   else: escape sequences and control characters are still removed, a tab is still a space, and vertical tab,
	 *   form feed and next line still become a space. An override or an unclosed isolate in kept text acts on
	 *   whatever is drawn after it on the line, and cutting the text can leave one unclosed.
	 *
	 * Two more choices each name one class and combine with any `invisible`:
	 *
	 * - `escapes: "reveal"` removes no escape sequence as a unit. Every control character but a line end is written
	 *   as a marker and the rest of a sequence stays as text, `<U+001B>[31m`, so a view that shows tampering shows a
	 *   colour change or a hyperlink someone added. The default, `"remove"`, takes complete sequences out whole,
	 *   under `invisible: "reveal"` too.
	 * - `spaces: "reveal"` writes each space that is not U+0020 and draws like one (a no-break space, U+3000, the
	 *   typographic spaces) as a marker, `<U+00A0>`. The default, `"keep"`, leaves them: they are visible layout and
	 *   `invisible` never touches them.
	 *
	 * Under each combination a second pass changes nothing, and text `CommandNeutralizer` passed stays neutralized.
	 * With `escapes: "reveal"` that holds for text with escape sequences in it too, since nothing is taken out from
	 * between two characters.
	 *
	 * Bidi isolates are removed by the default even as a balanced pair on a right-to-left line (a pair still draws
	 * the Latin words and numbers inside it in an order they are not stored in). Right-to-left text keeps its
	 * letters, joiners and direction marks; a program whose own strings rely on isolates uses `"keep"` for them.
	 *
	 * In a document, choose the treatment for one node with `Doc.invisible` or for a whole render with the context's
	 * `invisible`, instead of calling this. A `.map(Fmt.sanitize)` passes the index as the options: write
	 * `.map((text) => Fmt.sanitize(text))`. For one line handed to an agent or a JSON consumer, use
	 * `UntrustedText.line` from `@effected/kit`, which also removes private-use code points and the braille blank,
	 * folds line breaks and caps the length.
	 *
	 * @param text - the text
	 * @param options - `invisible`, the treatment: `"remove"` by default, `"reveal"` or `"keep"`; `escapes`,
	 *   `"remove"` or `"reveal"`; `spaces`, `"keep"` or `"reveal"`
	 */
	static readonly sanitize: (text: string, options?: SanitizeOptions) => string = sanitize;

	/**
	 * The display width of `text` in terminal columns: wide East Asian characters and emoji count two,
	 * combining marks and ANSI escapes count none.
	 *
	 * @param text - the text to measure
	 */
	static readonly width = (text: string): number => displayWidth(text);

	/**
	 * Cut `text` to at most `width` columns, ending in `ellipsis` when it was cut.
	 *
	 * @remarks
	 * Grapheme-safe: a grapheme, such as a wide character or an emoji ZWJ family, is kept whole or dropped
	 * whole, so the result is never wider than `width`. Text that already fits is returned unchanged, colour
	 * escapes included. Text that must be cut is cut as plain text: its ANSI escapes are dropped rather than cut
	 * in half. When the ellipsis cannot fit, it is omitted and the text is cut to `width`; a `width` of 0 or
	 * less gives `""`.
	 *
	 * @param text - the text to truncate
	 * @param width - the most columns the result may take
	 * @param options - the ellipsis
	 */
	static readonly truncate = (text: string, width: number, options?: TruncateOptions): string => {
		const limit = Number.isFinite(width) ? Math.floor(width) : width === Number.POSITIVE_INFINITY ? Infinity : 0;
		if (limit <= 0) return "";
		if (displayWidth(text) <= limit) return text;

		const plain = stripAnsi(text);
		const ellipsis = options?.ellipsis ?? "…";
		const ellipsisWidth = displayWidth(ellipsis);
		const useEllipsis = ellipsisWidth <= limit && ellipsis !== "";
		const budget = useEllipsis ? limit - ellipsisWidth : limit;

		let out = "";
		let used = 0;
		for (const grapheme of graphemes(plain)) {
			const w = displayWidth(grapheme);
			if (used + w > budget) break;
			out += grapheme;
			used += w;
		}
		return useEllipsis ? `${out}${ellipsis}` : out;
	};

	/**
	 * A duration as short human text: `250ms`, `1.2s`, `2s`, `1m 3s`, `2m`, `1h 2m`, `2h`.
	 *
	 * @remarks
	 * Under a second it is whole milliseconds; under a minute, seconds to one decimal with a trailing `.0`
	 * dropped; under an hour, minutes and whole seconds, with the seconds dropped when zero; from an hour, hours and
	 * whole minutes, the seconds dropped. A value that rounds up to the next unit (`999.6` to a second, `59999` to a
	 * minute, `3599999` to an hour) is written in that unit, so `1000ms`, `60s` and `60m` never appear. There is no
	 * days unit. The format is bespoke: core's `Duration.format` renders differently.
	 *
	 * The input is anything `Duration.Input` admits. A plain number is milliseconds and is used as given, never
	 * converted through a `Duration`, which rounds a fractional millisecond to whole nanoseconds and would move a value
	 * such as `999.4999999` across the rounding boundary. A `bigint` is nanoseconds, as in core. A negative, infinite
	 * or invalid input (a string `Duration.Input` cannot parse) is `0ms`: a formatter in a render path never throws.
	 *
	 * @param input - the duration; a number is milliseconds
	 */
	static readonly duration = (input: Duration.Input): string => {
		const ms =
			typeof input === "number"
				? input
				: Option.match(Duration.fromInput(input), { onNone: () => 0, onSome: Duration.toMillis });
		const value = Number.isFinite(ms) ? Math.max(0, ms) : 0;
		const whole = Math.round(value);
		if (whole < 1000) return `${whole}ms`;
		const tenths = Math.round(value / 100);
		if (tenths < 600) return `${Number((tenths / 10).toFixed(1))}s`;
		const seconds = Math.round(value / 1000);
		if (seconds >= 3600) {
			const hours = Math.floor(seconds / 3600);
			const remaining = Math.floor((seconds % 3600) / 60);
			return remaining === 0 ? `${hours}h` : `${hours}h ${remaining}m`;
		}
		const minutes = Math.floor(seconds / 60);
		const rest = seconds % 60;
		return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
	};

	/**
	 * A duration in words, for a sentence: `5 minutes`, `1 minute`, `2 hours 30 minutes`, `1 day 4 hours`.
	 *
	 * @remarks
	 * The units are days (24 hours), hours, minutes, seconds and milliseconds; weeks, months and years are never
	 * written, since their length depends on a calendar. The duration is balanced into those units as core's
	 * `Duration.parts` balances it, the units that are zero are skipped, and the first `parts` of the rest (two by
	 * default) are written, each with its count and its noun, singular for exactly one, joined by spaces with no
	 * `and` or commas. So `1 day 0 hours 5 minutes` is `1 day 5 minutes`.
	 *
	 * Nothing is rounded: whatever is left below the last unit written, or below `smallest`, is dropped, so the text
	 * never says more time than there is (`2 hours 59 minutes 59 seconds` with two parts is `2 hours 59 minutes`).
	 * Below a millisecond is always dropped.
	 *
	 * Zero, and anything shorter than one `smallest` unit, is `0` and the plural of `smallest`: `0 milliseconds` by
	 * default, `0 seconds` with `smallest: "seconds"`. An infinite duration is `infinity`. A negative duration, negative
	 * infinity, and an input `Duration.Input` cannot read (an unparseable string, `NaN`) are treated as zero, as
	 * {@link Fmt.duration} treats them: a formatter in a render path never throws on its input. A number is
	 * milliseconds and a `bigint` nanoseconds, as in core. For the compact `1m 3s` form, use {@link Fmt.duration}.
	 *
	 * This IS `@effected/kit`'s `DurationWords.format`, so a library with no CLI dependency writes the same words; a
	 * malformed option's `RangeError` names `DurationWords.format`.
	 *
	 * ```ts
	 * Fmt.durationWords(Duration.minutes(150)) // => "2 hours 30 minutes"
	 * Fmt.durationWords("90 seconds", { parts: 1 }) // => "1 minute"
	 * ```
	 *
	 * @param input - the duration; a number is milliseconds
	 * @param options - how many units, and the smallest one written
	 */
	static readonly durationWords: (input: Duration.Input, options?: DurationWordsOptions) => string =
		DurationWords.format;

	/**
	 * A ratio from 0 to 1 as a percentage, or a number already from 0 to 100 with `scale: 100`: `83.3%`, `50%`,
	 * `100%`.
	 *
	 * @remarks
	 * Rounded to `digits` decimal places (one by default) with trailing zeros dropped, so whole values print
	 * without a decimal. A value that rounds to zero prints `0%`, never `-0%`. The input is not validated.
	 *
	 * @param n - the ratio, 0 to 1 (0 to 100 with `scale: 100`)
	 * @param options - the decimal places and the scale
	 */
	static readonly percent = (n: number, options?: PercentOptions): string => {
		const digits = Math.min(10, Math.max(0, Math.floor(options?.digits ?? 1)));
		const percent = options?.scale === 100 ? n : n * 100;
		return `${Number(percent.toFixed(digits))}%`;
	};

	/**
	 * A count with its noun: `1 test`, `2 tests`, `0 tests`.
	 *
	 * @param n - the count
	 * @param singular - the noun for exactly one
	 * @param plural - the noun otherwise; `singular` with an `s` appended by default
	 */
	static readonly plural = (n: number, singular: string, plural?: string): string =>
		`${n} ${n === 1 ? singular : (plural ?? `${singular}s`)}`;

	/**
	 * Pad `text` to `width` terminal columns, measured as {@link Fmt.width} measures: a wide character counts two and
	 * an escape sequence none, so coloured text pads to the same column as plain text.
	 *
	 * @remarks
	 * Text already `width` columns or wider is returned unchanged: compose with {@link Fmt.truncate} to cut it. A
	 * `width` that is not a finite number pads nothing. Never throws.
	 *
	 * @param text - the text to pad
	 * @param width - the columns the result should take
	 * @param options - the alignment and the fill
	 */
	static readonly pad = (text: string, width: number, options?: PadOptions): string => {
		const missing = Number.isFinite(width) ? Math.floor(width) - displayWidth(text) : 0;
		if (missing <= 0) return text;
		const fill =
			options?.fill !== undefined && displayWidth(options.fill) === 1 && stripAnsi(options.fill) === options.fill
				? options.fill
				: " ";
		switch (options?.align) {
			case "right":
				return `${fill.repeat(missing)}${text}`;
			case "center": {
				const before = Math.floor(missing / 2);
				return `${fill.repeat(before)}${text}${fill.repeat(missing - before)}`;
			}
			default:
				return `${text}${fill.repeat(missing)}`;
		}
	};

	/**
	 * `text` without its escape sequences: CSI (colour, cursor moves, erases), OSC (titles, OSC 8 hyperlinks) ending in
	 * BEL or ST, the DCS, SOS, PM and APC strings, and every other escape, the nF sequences (`ESC ( B`) and the
	 * two-byte ones (`ESC 7`, `ESC 8`, `ESC =`, `ESC c`).
	 *
	 * @remarks
	 * The same strip {@link Fmt.width} and {@link Fmt.sanitize} start from. Only complete sequences go: a lone ESC, or
	 * any other control character, is kept, and so is an ESC in front of a lowercase letter other than `c`, which a
	 * stray ESC before a word would otherwise cost the word its first letter. An unterminated CSI or OSC keeps its `[`
	 * or `]`. Use {@link Fmt.sanitize} for text that will be laid out and printed.
	 *
	 * @param text - the text
	 */
	static readonly stripAnsi = (text: string): string => stripAnsi(text);

	/**
	 * Whether `text` is nothing but escape sequences, as {@link Fmt.stripAnsi} reads them: a cursor hide or show, a
	 * clear-screen, an erase-scrollback. Empty text is not escape-only, and neither is a bare control character
	 * (`\r`, BEL), which is not an escape sequence.
	 *
	 * @param text - the text
	 */
	static readonly isEscapeOnly = (text: string): boolean => isEscapeOnly(text);

	/**
	 * Integers as compact ranges: `[1, 2, 3, 5, 10, 11]` is `"1-3,5,10-11"`, a run of consecutive numbers written
	 * `start-end` and the rest one by one, joined with commas.
	 *
	 * @remarks
	 * The input is sorted and its duplicates dropped first, so order does not matter. Anything that is not a finite
	 * integer is left out, and no input is `""`. Never throws.
	 *
	 * @param numbers - the integers, such as line numbers
	 */
	static readonly ranges = (numbers: Iterable<number>): string => {
		const sorted = [...new Set(Array.from(numbers).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
		const parts: Array<string> = [];
		let index = 0;
		while (index < sorted.length) {
			const start = sorted[index] as number;
			let end = start;
			while (index + 1 < sorted.length && sorted[index + 1] === end + 1) end = sorted[++index] as number;
			parts.push(start === end ? `${start}` : `${start}-${end}`);
			index++;
		}
		return parts.join(",");
	};

	/**
	 * Any value as text, without ever throwing.
	 *
	 * @remarks
	 * A string is itself; a number, boolean, bigint or symbol is `String(value)`; `undefined` and `null` are
	 * `"undefined"` and `"null"`. A value with a string `message` (an `Error`, one from another realm, a plain
	 * `{ message }`) is that message. Anything else is its JSON, or `String(value)` when it has none (a cycle, a
	 * function), or `"[unprintable value]"` when that throws too. A getter that throws is a value with no message.
	 *
	 * The text is not sanitised: pass it through {@link Fmt.sanitize} before printing data you do not control. For
	 * the messages along an error's `cause` chain, use {@link Fmt.causeMessage}; for the two combined, use
	 * {@link Fmt.errorText}.
	 *
	 * It is `@effected/kit`'s `ErrorText.describe`, the same function, so a front end that cannot depend on this
	 * package (an MCP server) describes a value with the same words.
	 *
	 * @param value - the value
	 */
	static readonly describe: (value: unknown) => string = ErrorText.describe;

	/**
	 * A failure as text with the output its error chose to keep off `message`: the value's own `messageWithOutput()`
	 * when it offers one, otherwise {@link Fmt.describe}.
	 *
	 * @remarks
	 * Some kit errors keep a child process's output off `message`, so a span or a log line never carries it, and offer
	 * `messageWithOutput()` for a caller that chose to show it (`@effected/git`'s `GitCommandError`,
	 * `@effected/commands`' `CommandFailedError`). This reads that method by its shape, so a CLI's last-resort error
	 * line or JSON error envelope can show the output without naming those classes. A method that throws, or answers
	 * anything but a string, is ignored. An Effect `Cause` or `Exit` reads each failure and defect inside it the same
	 * way, and {@link Fmt.errorText}'s text otherwise.
	 *
	 * The output is whatever the child wrote and is not sanitised: pass it through {@link Fmt.sanitize} before
	 * printing it. Never throws. It is `@effected/kit`'s `ErrorText.withOutput`, the same function.
	 *
	 * @param value - the error, or whatever was thrown
	 */
	static readonly withOutput: (value: unknown) => string = ErrorText.withOutput;

	/**
	 * Every distinct non-empty message along a value's `cause` chain, nearest first and joined with `: `, or
	 * `undefined` when nothing along it has one.
	 *
	 * @remarks
	 * The kit's one guarded cause-message read, the one its own errors render a preserved cause with. A node's message
	 * is a thrown string or a non-empty string `message` property, read without `instanceof Error`, so an error from
	 * another realm or a plain `{ message }` object counts. A deeper message the joined text already contains is not
	 * repeated, and one that contains the joined text replaces it, so a `SqlError` wrapping SQLite's own text reads
	 * `Failed to execute statement: SQLITE_BUSY: database is locked`. It is the whole chain, not the innermost
	 * message alone. The walk stops after eight nodes, so a cyclic chain terminates.
	 *
	 * Never throws: a `message` getter that throws leaves that node without text, and a `cause` getter that throws ends
	 * the walk with the text found so far, `undefined` when there is none, so a caller's own fallback
	 * (`?? Fmt.describe(value)`, which {@link Fmt.errorText} spells once) applies.
	 *
	 * It is `@effected/kit`'s `ErrorText.causeMessage`, the same function.
	 *
	 * @param value - the error, or whatever was thrown
	 */
	static readonly causeMessage: (value: unknown) => string | undefined = ErrorText.causeMessage;

	/**
	 * The text of an unknown failure: {@link Fmt.causeMessage} when the chain carries a message, otherwise
	 * {@link Fmt.describe}.
	 *
	 * @remarks
	 * Exactly `Fmt.causeMessage(value) ?? Fmt.describe(value)`, the fallback an I/O site turning a caught value into
	 * text would otherwise spell out by hand at every call. An error whose message is empty and whose chain carries none
	 * is `""`, as `describe` reads it. Never throws, and not sanitised: pass it through {@link Fmt.sanitize} before
	 * printing data you do not control. It is `@effected/kit`'s `ErrorText.of`, the same function.
	 *
	 * @param value - the error, or whatever was thrown
	 */
	static readonly errorText: (value: unknown) => string = ErrorText.of;

	/**
	 * The candidates nearest to `input`, for a "did you mean" hint: those at the smallest edit distance found, up to
	 * `maxDistance` edits (two by default), in the order given, each once. No candidate that close is `[]`.
	 *
	 * @remarks
	 * The distance is Levenshtein's (one insertion, deletion or substitution per edit), over UTF-16 code units and
	 * case-sensitive, with the same two-edit threshold and the same ties-all-kept rule `effect/cli` uses for an unknown
	 * subcommand or flag, so a program's own suggestions agree with the parser's. A candidate equal to `input` is at
	 * distance zero and is the only one returned.
	 *
	 * The cost is linear in the candidates' total length: a candidate whose length differs from `input`'s by more than
	 * `maxDistance` is skipped unmeasured, and only the band of the edit matrix within `maxDistance` of its diagonal is
	 * measured, so a long typed value cannot make it quadratic. A `maxDistance` that is not a non-negative integer is a programming mistake and
	 * throws a `RangeError`.
	 *
	 * ```ts
	 * Fmt.suggest("stauts", ["status", "stack", "build"]) // => ["status"]
	 * ```
	 *
	 * @param input - what was typed: an unknown key, a profile name, a phase name
	 * @param candidates - the names it could have meant
	 * @param options - the most edits a suggestion may be away
	 */
	static readonly suggest = (
		input: string,
		candidates: Iterable<string>,
		options?: SuggestOptions,
	): ReadonlyArray<string> => {
		const max = options?.maxDistance ?? 2;
		if (!Number.isInteger(max) || max < 0) {
			throw new RangeError(`Fmt.suggest: maxDistance must be a non-negative integer, received ${max}`);
		}
		return EditDistance.suggest(input, candidates, { maxDistance: max });
	};
}
