/**
 * What the runner's string comparisons skip. The runner matches `::` and `##[` with .NET's culture-sensitive
 * `StartsWith` and `IndexOf` under ICU, which treat about 960 code points as if absent: controls, format characters,
 * most combining marks, variation selectors and tag characters. So `":\u200b:"` starts with `::` to the runner and
 * `"##\u200b["` contains `##[`. This class is a superset of the set ICU ignores (measured on .NET 8, the runner's
 * runtime, by scanning every code point): every control but the whitespace ones (tab, line breaks, U+0085), every
 * format character, mark and default-ignorable code point,
 * plus the five letters and separators ICU also ignores (U+0640, U+07FA, U+180A, U+1CD3, U+FE73). A superset only
 * neutralizes more lines than strictly needed, never fewer.
 *
 * The root `__test__/invisible-character-tables.test.ts` pins how this relates to `QUOTE_ESCAPED` and `UntrustedText`.
 */
const IGNORED_SET = String.raw`\u0000-\u0008\u000E-\u001F\u007F-\u0084\u0086-\u009F\p{Cf}\p{Mn}\p{Me}\p{Mc}\p{Default_Ignorable_Code_Point}\u0640\u07FA\u180A\u1CD3\uFE73`;
const IGNORED = `[${IGNORED_SET}]`;

/**
 * V2: after leading .NET whitespace (JavaScript's `\s` plus U+0085) and anything ICU skips, the line starts `::`. The
 * leading run is ONE character class, never an alternation of two: U+FEFF is both `\s` and `\p{Cf}`, and
 * `(?:[\s]|[\p{Cf}])*` over a run of a character both branches accept backtracks exponentially on a failed match.
 */
const V2 = new RegExp(String.raw`^[\s\u0085${IGNORED_SET}]*:${IGNORED}*:`, "u");

/** Legacy: `##[` anywhere, with anything ICU skips between its three characters. */
const LEGACY = new RegExp(String.raw`(#${IGNORED}*#${IGNORED}*)\[`, "gu");

/** The runner's line breaks: it splits at a lone CR as well as at LF and CRLF. */
const LINE_BREAK = /\r\n|\r|\n/;

/**
 * U+2800 BRAILLE PATTERN BLANK, written by code point so the source carries no invisible character. It is not .NET
 * whitespace (`TrimStart` keeps it), ICU gives it a weight of its own (so `StartsWith("::")` and `IndexOf("##[")` no
 * longer match across it), it is not a default-ignorable code point (so a renderer that drops those, Ink among them,
 * keeps it), and it draws as one blank cell.
 */
const MARKER = String.fromCodePoint(0x2800);

/**
 * What {@link CommandNeutralizer.quote} spells as an escape beyond what `JSON.stringify` already does: every control
 * (DEL and the C1 set, NEL included, which JSON leaves raw), the line and paragraph separators, every format character
 * (the bidi embeddings, overrides, isolates and marks, the zero-width space, joiner and non-joiner, the word joiner,
 * U+FEFF, the soft hyphen, the TAG characters), every other default-ignorable code point (the variation selectors, the
 * Hangul fillers, the combining grapheme joiner), private-use, unassigned and noncharacter code points, the braille
 * blank, and every space that is not U+0020. A single-character class, so the match is linear.
 *
 * The root `__test__/invisible-character-tables.test.ts` pins how this relates to `IGNORED_SET` and `UntrustedText`.
 */
const QUOTE_ESCAPED =
	/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Co}\p{Cn}\u2800\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/gu;

/**
 * A combining mark straight after the opening quote: the first code point of the quoted text, which would otherwise
 * draw over that quote.
 */
const LEADING_MARK = /^"(\p{M})/u;

/** One UTF-16 code unit as JSON spells it: `\u` and four lowercase hex digits. */
const unitEscape = (unit: number): string => `\\u${unit.toString(16).padStart(4, "0")}`;

/** A code point as JSON escapes: one `\uXXXX`, or a surrogate pair of them above the BMP. */
const jsonEscape = (char: string): string => {
	let escaped = "";
	for (let i = 0; i < char.length; i++) escaped += unitEscape(char.charCodeAt(i));
	return escaped;
};

const neutralize = (line: string): string => {
	const legacy = line.replace(LEGACY, `$1${MARKER}[`);
	return V2.test(legacy) ? `${MARKER}${legacy}` : legacy;
};

/**
 * Make text safe to write to a GitHub Actions log: no line of it can be read by the runner as a workflow command.
 *
 * @remarks
 * The runner has TWO command parsers, and a line is a command if either accepts it
 * (`actions/runner`, `src/Runner.Common/ActionCommand.cs` and `src/Runner.Worker/ActionCommandManager.cs`, where
 * `TryProcessCommand` tries `TryParseV2` and then `TryParse`):
 *
 * - **V2** (`TryParseV2`): `message.TrimStart()` with .NET's whitespace, which includes U+0085, then
 *   `StartsWith("::")`. A line like that gets a braille pattern blank (U+2800) in front of it, so it no longer starts
 *   with `::`.
 * - **Legacy** (`TryParse`): `message.IndexOf("##[")`, so `##[` is a command WHEREVER it occurs in the line, not only
 *   at its start. Every occurrence gets a braille pattern blank before the `[`.
 *
 * Both comparisons are .NET's culture-sensitive ones, and the runner runs on ICU, which skips controls, format
 * characters, most combining marks and other default-ignorable code points as if they were absent. So a zero-width
 * space is NO defence: `"\u200b::add-mask::x"` is a command to the runner, and so is `":\u200b:add-mask::x"`. Lines are
 * matched with those characters skipped, and the marker is a character ICU does weigh. Text that already carries a
 * zero-width space in front of a command is a command, and is neutralized like any other.
 *
 * A bare `##` with no `[` straight after it is not a command and is left alone, so a markdown heading is untouched.
 * Input is split at CR, LF and CRLF, as the runner splits a stream, so a lone CR starts a line.
 *
 * The result is **idempotent**: a line this has neutralized matches neither rule, so neutralizing it again changes
 * nothing. That is what lets a renderer that neutralizes as it builds and a facade that neutralizes the finished text
 * both apply it without a second marker.
 *
 * The marker is one blank cell wide, so neutralized text is one column wider per marker: a line with a V2 prefix and
 * two `##[` occurrences gains three.
 *
 * Matching is linear in the line's length for any input, so a hostile line (a long run of BOMs, say) cannot stall the
 * job that logs it.
 *
 * This does not escape a command you mean to write: that is {@link WorkflowCommand}, whose message and property
 * escaping is a different protocol. There is no detector here either, on purpose: a function that decided what is a
 * command, shipped beside the code that neutralizes it, would be the implementation's own opinion, and a test using it
 * would pin the output as its own oracle.
 *
 * @example
 * ```ts
 * import { CommandNeutralizer } from "@effected/github-commands";
 *
 * CommandNeutralizer.text("note\n::add-mask::secret\nprefix ##[error]x");
 * // the `::` line starts with U+2800 and the `##[` has one before its `[`; "note" is untouched
 * ```
 *
 * @public
 */
export class CommandNeutralizer {
	private constructor() {}

	/**
	 * Split `text` at the runner's line breaks and neutralize each line.
	 *
	 * @param text - text that is data, not a command
	 * @returns one entry per line, in order
	 */
	static lines(text: string): ReadonlyArray<string> {
		return text.split(LINE_BREAK).map(neutralize);
	}

	/**
	 * Neutralize `text` and join the lines with a line feed.
	 *
	 * @remarks
	 * Line breaks come back as LF whatever they were, which is what the runner reads them as.
	 *
	 * @param text - text that is data, not a command
	 */
	static text(text: string): string {
		return CommandNeutralizer.lines(text).join("\n");
	}

	/**
	 * `text` as a JSON string literal of visible characters on one line: a name a person must read exactly, such as a
	 * key from an untrusted document, shown in a log line, an error message or a code span.
	 *
	 * @remarks
	 * {@link CommandNeutralizer.text} keeps the runner from reading text as a command and leaves every character a
	 * reader cannot see where it was, which is right for prose. A name is different: `id` and `i` + U+200B + `d` are
	 * different keys that read alike, a right-to-left override can make one key read as another, and an empty name or
	 * a trailing space shows as nothing at all. So this escapes instead of removing, and the reader sees what is there:
	 *
	 * - The result is `JSON.stringify(text)`, quotes included, so `""` and `" x "` are visible and a backslash, a quote,
	 *   a C0 control (line feed and carriage return among them) and a lone surrogate are JSON's own escapes.
	 * - Every character JSON leaves raw that a reader cannot see, or that changes what a reader sees, is spelled
	 *   `\uXXXX` (a surrogate pair of them above U+FFFF): DEL and the C1 controls (U+0085 included), U+2028 and
	 *   U+2029, every format character (bidi controls and marks, zero-width space, joiner and non-joiner, word joiner,
	 *   U+FEFF, soft hyphen, the TAG characters), every other default-ignorable code point (variation selectors, the
	 *   Hangul fillers), private-use, unassigned and noncharacter code points, the braille blank U+2800, and every
	 *   space other than U+0020 (no-break, the wide spaces).
	 * - A combining mark (`\p{M}`) that is the first code point of `text` is spelled `\uXXXX`, so it cannot draw over the
	 *   opening quote. A combining mark anywhere later is kept raw and combines with the character before it, which may
	 *   be the last character of an escape: `a` + U+0301 and the precomposed `á` (U+00E1) read alike but quote to
	 *   different strings, so compare names by their quoted form, never by how they look.
	 * - The `[` of every `##[` is spelled `\u005b`, with anything the runner skips allowed between the three
	 *   characters as in {@link CommandNeutralizer.text}, so no line holding the result is a legacy command whatever
	 *   surrounds it. The result starts with `"`, which the runner weighs, so it cannot start a `::` command either.
	 *
	 * The result is therefore one line, every character of it visible, and `JSON.parse` of it gives back `text`
	 * exactly. Letters, digits, punctuation, combining marks after the first code point and emoji of any script are kept
	 * as written; only an emoji
	 * written with a variation selector or a joiner shows that selector or joiner as an escape, because exactness wins
	 * over appearance here. It is not idempotent: quoting a quoted name quotes it again, as `JSON.stringify` does.
	 *
	 * **Budget 12 characters per input code point.** A code point is kept as written (one or two UTF-16 code units),
	 * spelled as a two-character JSON escape (`\"`, `\\`, `\n`), or spelled as one `\uXXXX` (six characters, a lone
	 * surrogate or the `[` of a `##[` among them), and the widest case is a code point above U+FFFF that is escaped, such
	 * as a TAG character or a supplementary private-use one: a surrogate pair of escapes, twelve characters. So a name of
	 * `n` code points quotes to at most `12n + 2` characters, quotes included: 770 for 64 code points. Every character
	 * an escape writes is ASCII, so an escape is as many columns wide as it is characters long.
	 *
	 * Safe in a log line (no line break, no command; the kit's logger still neutralizes the line it writes), in an
	 * error message (one line, so `Action.run`'s failure line stays one line), and in a Markdown code span such as
	 * `GitHubMarkdown.code` in `@effected/github-actions`, which picks a backtick delimiter longer than any run in the
	 * text. Outside a code span a Markdown renderer still reads `*`, `_` or `<` in the name, and GitHub still links a
	 * `@mention` or `#123` in it: put it in a code span.
	 *
	 * @param text - a name that is data, read exactly
	 * @returns a JSON string literal, quotes included
	 *
	 * @example
	 * ```ts
	 * import { CommandNeutralizer } from "@effected/github-commands";
	 *
	 * CommandNeutralizer.quote("i\u200bd"); // => "\"i\\u200bd\"", which reads `"i\u200bd"`
	 * CommandNeutralizer.quote("x##[error]"); // => "\"x##\\u005berror]\""
	 * ```
	 */
	static quote(text: string): string {
		return JSON.stringify(text)
			.replace(QUOTE_ESCAPED, jsonEscape)
			.replace(LEADING_MARK, (_, mark: string) => `"${jsonEscape(mark)}`)
			.replace(LEGACY, "$1\\u005b");
	}
}
