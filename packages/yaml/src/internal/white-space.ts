// YAML's own white space (YAML 1.2.2 §5.5): the space and the tab.
//
// `String.prototype.trim` and the regexp class `\s` also match the no-break
// space, U+2028, U+3000, the byte order mark and the rest of Unicode's
// spaces. YAML makes every one of those content, so trimming SCALAR TEXT with
// either drops characters of the value. Use these on anything that is or may
// be scalar text. A `trim()` over a CST node typed `whitespace` is safe: the
// lexer already decided what that node holds.

const isWhite = (code: number): boolean => code === 0x20 || code === 0x09;

/** `text` without the spaces and tabs at its start. */
export function trimWhiteStart(text: string): string {
	let start = 0;
	while (start < text.length && isWhite(text.charCodeAt(start))) start++;
	return start === 0 ? text : text.slice(start);
}

/** `text` without the spaces and tabs at its end. */
export function trimWhiteEnd(text: string): string {
	let end = text.length;
	while (end > 0 && isWhite(text.charCodeAt(end - 1))) end--;
	return end === text.length ? text : text.slice(0, end);
}

/** `text` without the spaces and tabs at its start and its end. */
export function trimWhite(text: string): string {
	return trimWhiteStart(trimWhiteEnd(text));
}

/** Whether `text` holds nothing but spaces, tabs and line breaks. */
export function isBlank(text: string): boolean {
	return /^[ \t\r\n]*$/.test(text);
}

/** Whether `text` holds nothing but white space, line breaks and the byte order mark it may open with. */
export function isBlankText(text: string): boolean {
	return isBlank(text.startsWith("\ufeff") ? text.slice(1) : text);
}
