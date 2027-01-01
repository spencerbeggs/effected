import type { LspEdit, LspPositionIndex } from "../../src/index.js";

/**
 * The test's own oracle for an LSP position: walk `text` code point by code
 * point (a lone surrogate is one point, three UTF-8 bytes), counting lines at
 * `\n`, `\r\n` and a lone `\r`, and characters in `encoding`'s units. It
 * shares no code with `LspEdit`. A position inside a `\r\n`, past a line's
 * end, or between the halves of a pair it cannot address throws, so an edit
 * that lands there fails the test rather than being clamped.
 */
export const offsetOf = (
	text: string,
	position: LspPositionIndex.Position,
	encoding: LspPositionIndex.Encoding,
): number => {
	let line = 0;
	let at = 0;
	while (line < position.line) {
		const next = text.slice(at).search(/\r\n|\r|\n/);
		if (next === -1) throw new Error(`line ${position.line} is past the end of the text`);
		at += next + (text.startsWith("\r\n", at + next) ? 2 : 1);
		line++;
	}
	let units = 0;
	while (units < position.character) {
		const point = text.codePointAt(at);
		if (point === undefined || point === 0x0a || point === 0x0d) {
			throw new Error(`character ${position.character} is past the end of line ${position.line}`);
		}
		const width = point > 0xffff ? 2 : 1;
		const lone = width === 1 && point >= 0xd800 && point <= 0xdfff;
		units +=
			encoding === "utf-16"
				? width
				: encoding === "utf-32"
					? 1
					: lone
						? 3
						: Buffer.byteLength(String.fromCodePoint(point), "utf8");
		at += width;
	}
	if (units !== position.character) throw new Error(`character ${position.character} splits a code point`);
	return at;
};

/** `text` with `edit` applied, its positions read under `encoding`. */
export const applyEdit = (
	text: string,
	edit: LspEdit.TextEdit,
	encoding: LspPositionIndex.Encoding = "utf-16",
): string => {
	const start = offsetOf(text, edit.range.start, encoding);
	const end = offsetOf(text, edit.range.end, encoding);
	if (end < start) throw new Error("the range ends before it starts");
	return text.slice(0, start) + edit.newText + text.slice(end);
};

/**
 * The test's own oracle for the position of UTF-16 offset `offset`, which must
 * sit on a code-point boundary outside any `\r\n`: count the line endings
 * before it with a regular expression, then the line's characters before it
 * in `encoding`'s units. It shares no code with `LspPositionIndex`.
 */
export const positionOf = (
	text: string,
	offset: number,
	encoding: LspPositionIndex.Encoding,
): LspPositionIndex.Position => {
	const head = text.slice(0, offset);
	const endings = [...head.matchAll(/\r\n|\r|\n/g)];
	const last = endings.at(-1);
	const lineText = last === undefined ? head : head.slice((last.index ?? 0) + last[0].length);
	const character =
		encoding === "utf-16"
			? lineText.length
			: encoding === "utf-32"
				? [...lineText].length
				: [...lineText].reduce(
						(bytes, point) =>
							bytes + (point.length === 1 && /[\uD800-\uDFFF]/.test(point) ? 3 : Buffer.byteLength(point, "utf8")),
						0,
					);
	return { line: endings.length, character };
};
