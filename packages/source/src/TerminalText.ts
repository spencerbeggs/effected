/**
 * Which code points of a text someone else wrote can act on a terminal or change the order a reader sees, and the two
 * operations a caller builds its own escaping from.
 *
 * @remarks
 * This is the table, not a policy. A log line, a workflow command, a commit report and a JSON document each write such
 * a character in their own way, and some treat more characters than these. Each takes the classes it needs from here,
 * so that no two of them disagree about what a control character or a bidi control is.
 *
 * An escape sequence is not a class of its own: every one, ANSI or OSC, opens with ESC or a C1 control, so text with
 * no control character left holds no sequence that can act.
 *
 * Every member is pure and linear in the text.
 *
 * @example
 * ```ts
 * import { TerminalText } from "@effected/source";
 *
 * const strip = (text: string) => TerminalText.replaceUnsafeCodePoints(text, () => "");
 * const escape = (text: string) => TerminalText.replaceUnsafeCodePoints(text, (code) => `U+${code.toString(16)}`);
 *
 * strip("red \u001b[31malert"); // "red [31malert"
 * escape("a\u202eb"); // "aU+202eb"
 * ```
 *
 * @packageDocumentation
 */

/**
 * The controls that are not white space, as the body of a regular-expression character class: C0 without tab, line
 * feed, vertical tab, form feed and carriage return, then DEL, then C1 without next line U+0085.
 *
 * @remarks
 * For a caller that builds a larger class around it: `new RegExp("[" + HIDDEN_CONTROLS + "]", "g")`.
 * It is written in escapes, so it holds no control character itself, and means the same with and without the `u`
 * flag.
 *
 * @public
 */
export const HIDDEN_CONTROLS: string = String.raw`\u0000-\u0008\u000E-\u001F\u007F-\u0084\u0086-\u009F`;

/**
 * Whether a code point is a control character: C0 (U+0000 to U+001F), DEL (U+007F) or C1 (U+0080 to U+009F). Tab,
 * line feed and carriage return are controls.
 *
 * @param codePoint - the code point
 *
 * @public
 */
export function isControl(codePoint: number): boolean {
	return (codePoint >= 0 && codePoint <= 0x1f) || (codePoint >= 0x7f && codePoint <= 0x9f);
}

/**
 * Whether a code point is the line separator U+2028 or the paragraph separator U+2029, which end a line without
 * being control characters.
 *
 * @param codePoint - the code point
 *
 * @public
 */
export function isLineSeparator(codePoint: number): boolean {
	return codePoint === 0x2028 || codePoint === 0x2029;
}

/**
 * Whether a code point is a bidirectional control, by Unicode's `Bidi_Control` property: the Arabic letter mark
 * U+061C, the left-to-right and right-to-left marks U+200E and U+200F, the embeddings and overrides U+202A to
 * U+202E, and the isolates U+2066 to U+2069.
 *
 * @param codePoint - the code point
 *
 * @public
 */
export function isBidiControl(codePoint: number): boolean {
	return (
		codePoint === 0x061c ||
		codePoint === 0x200e ||
		codePoint === 0x200f ||
		(codePoint >= 0x202a && codePoint <= 0x202e) ||
		(codePoint >= 0x2066 && codePoint <= 0x2069)
	);
}

/**
 * Whether a code point draws an empty cell without being white space: the braille blank U+2800 and the Hangul
 * fillers U+3164, U+115F, U+1160 and U+FFA0.
 *
 * @remarks
 * Such a character hides, and does nothing else, so {@link isUnsafeCodePoint} leaves it out.
 *
 * @param codePoint - the code point
 *
 * @public
 */
export function isBlankFiller(codePoint: number): boolean {
	return (
		codePoint === 0x2800 || codePoint === 0x3164 || codePoint === 0x115f || codePoint === 0x1160 || codePoint === 0xffa0
	);
}

/**
 * Whether a code point may not reach a terminal as itself from text someone else wrote: a control character, a line
 * or paragraph separator, or a bidirectional control. Tab and line feed are among them.
 *
 * @param codePoint - the code point
 *
 * @public
 */
export function isUnsafeCodePoint(codePoint: number): boolean {
	return isControl(codePoint) || isLineSeparator(codePoint) || isBidiControl(codePoint);
}

/**
 * `text` with each character {@link isUnsafeCodePoint} names replaced, and everything else exactly as given.
 *
 * @param text - the text
 * @param replacement - what to write for a code point: `""` removes it
 *
 * @public
 */
export function replaceUnsafeCodePoints(text: string, replacement: (codePoint: number) => string): string {
	let out = "";
	let from = 0;
	// Every unsafe character is one code unit, and no half of a surrogate pair is one.
	for (let index = 0; index < text.length; index++) {
		const unit = text.charCodeAt(index);
		if (!isUnsafeCodePoint(unit)) continue;
		out += text.slice(from, index) + replacement(unit);
		from = index + 1;
	}
	return from === 0 ? text : out + text.slice(from);
}

/**
 * `text` with every UTF-16 code unit spelled as JSON spells one, a backslash, `u` and four lowercase hexadecimal
 * digits, so a character outside the BMP is a surrogate pair of escapes. Inside a JSON string it decodes to `text`.
 *
 * @param text - the characters to spell, usually one
 *
 * @public
 */
export function jsonEscape(text: string): string {
	let out = "";
	for (let index = 0; index < text.length; index++) {
		out += `\\u${text.charCodeAt(index).toString(16).padStart(4, "0")}`;
	}
	return out;
}
