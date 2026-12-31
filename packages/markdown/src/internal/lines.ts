// Line arithmetic over raw source text, for the operations that write source.

import type { MarkdownNode } from "./node.js";
import { CODE_INDENT, columnsToNextTabStop } from "./preprocess.js";

/** The document's own line ending: its first one, or `\n` when it has none. */
export const lineEndingOf = (source: string): string => /\r\n|\n|\r/.exec(source)?.[0] ?? "\n";

/** The offset at which the line holding `offset` starts, not before `floor`. */
export const lineStartOf = (source: string, offset: number, floor = 0): number => {
	let at = offset;
	while (at > floor && source[at - 1] !== "\n" && source[at - 1] !== "\r") at -= 1;
	return at;
};

/** The offset at which the line holding `offset` ends, its line ending excluded. */
export const lineEndOf = (source: string, offset: number): number => {
	let at = offset;
	while (at < source.length && source[at] !== "\n" && source[at] !== "\r") at += 1;
	return at;
};

/** The offset past the line ending at `offset`, or `offset` when none is there. */
export const pastLineEnding = (source: string, offset: number): number => {
	if (source[offset] === "\r") return offset + (source[offset + 1] === "\n" ? 2 : 1);
	return source[offset] === "\n" ? offset + 1 : offset;
};

/** Whether the line above the one holding `offset` holds only spaces and tabs. */
export const isBlankLineBefore = (source: string, offset: number): boolean => {
	const line = lineStartOf(source, offset);
	if (line === 0) return false;
	const end = line - (source[line - 1] === "\n" && source[line - 2] === "\r" ? 2 : 1);
	let at = end;
	while (at > 0 && /[ \t]/.test(source[at - 1] ?? "")) at -= 1;
	return at === 0 || source[at - 1] === "\n" || source[at - 1] === "\r";
};

/** What stands in front of a block on the line holding `offset`: indentation and block quote markers. */
export const containerPrefixAt = (source: string, offset: number): string => {
	const line = lineStartOf(source, offset);
	let at = line;
	while (/[ \t>]/.test(source[at] ?? "")) at += 1;
	return source.slice(line, at);
};

/** The tab-expanded column `offset` stands at. */
export const columnAt = (source: string, offset: number): number => {
	let column = 0;
	for (let at = lineStartOf(source, offset); at < offset; at += 1) {
		column += source[at] === "\t" ? columnsToNextTabStop(column) : 1;
	}
	return column;
};

/** The column at which the content of a list item starts. */
export const contentColumnOf = (source: string, item: MarkdownNode): number => {
	const start = item.position.start.offset;
	const marker = start + (/^(?:[-+*]|\d{1,9}[.)])/.exec(source.slice(start, start + 10))?.[0].length ?? 0);
	let text = marker;
	while (source[text] === " " || source[text] === "\t") text += 1;
	const padding = columnAt(source, text) - columnAt(source, marker);
	const isBlank = lineEndOf(source, marker) === text;
	return columnAt(source, marker) + (isBlank || padding > CODE_INDENT ? 1 : padding);
};
