// The edits that format a part of a text. An entry the range holds whole is written as the formatted text has it, at the
// column the text gives its collection: moving a collection the range cuts would need edits outside the range.

import type { RawEdit } from "./diff.js";
import { computeEdits } from "./diff.js";
import type { YamlNode } from "./node.js";
import { YamlMap, YamlPair, YamlScalar, YamlSeq } from "./node.js";
import { isBlank } from "./white-space.js";

/** A part of a text, `end` excluded. */
export interface Span {
	readonly start: number;
	readonly end: number;
}

/** A text and the root node of each of its documents. */
export interface ComposedText {
	readonly text: string;
	readonly roots: ReadonlyArray<YamlNode | null>;
}

/** The same thing in the source and in the formatted text. */
interface Both<A> {
	readonly source: A;
	readonly formatted: A;
}

/** Edits that belong together. */
export interface EditGroup {
	readonly edits: ReadonlyArray<RawEdit>;
	/** Where the entry they write starts, when it holds entries that can be written without it. */
	readonly entry?: number | undefined;
}

type BlockCollection = YamlMap | YamlSeq;

/** Where a block collection starts, and where each of its entries ends. */
interface Layout {
	/** The start of its first entry. */
	readonly first: number;
	/** The start of its first line with the comments above it, or of its first entry behind an indicator. */
	readonly start: number;
	readonly ownLine: boolean;
	readonly column: number;
	readonly ends: ReadonlyArray<number>;
}

const isBlockCollection = (node: YamlNode | null | undefined): node is BlockCollection =>
	(node instanceof YamlMap || node instanceof YamlSeq) && node.style === "block" && node.items.length > 0;

const lineStart = (text: string, offset: number): number => (offset === 0 ? 0 : text.lastIndexOf("\n", offset - 1) + 1);

const lineEnd = (text: string, offset: number): number => {
	const newline = text.indexOf("\n", offset);
	return newline < 0 ? text.length : newline + 1;
};

const indentAt = (text: string, line: number): number => {
	let end = line;
	while (text[end] === " ") end++;
	return end - line;
};

const isBlankOrComment = (text: string, line: number): boolean =>
	/^[ \t]*(?:#.*)?\r?$/.test(text.slice(line, lineEnd(text, line)).replace(/\n$/, ""));

/** Behind the blank lines and the comments at `start`. */
const bodyStart = (text: string, { start, end }: Span): number => {
	let line = start;
	while (line < end && isBlankOrComment(text, line)) line = lineEnd(text, line);
	return line;
};

/** The end of the last line of a node. A collection counts lines below its last entry, so its end is that of the entry. */
const nodeEnd = (text: string, node: YamlNode): number => {
	if (isBlockCollection(node)) {
		const last = node.items.at(-1) as YamlNode | YamlPair;
		return last instanceof YamlPair ? pairEnd(text, last) : nodeEnd(text, last);
	}
	const end = node.offset + node.length;
	if (node.length > 0) return text[end - 1] === "\n" ? end : lineEnd(text, end);
	// An empty node can stand behind the lines below its indicator.
	let line = lineStart(text, end);
	if (!isBlank(text.slice(line, end))) return lineEnd(text, end);
	while (line > 0 && isBlankOrComment(text, lineStart(text, line - 1))) line = lineStart(text, line - 1);
	return line;
};

/** The end of the last line of an entry, which may be that of a `:` with nothing behind it. */
const pairEnd = (text: string, { key, value }: YamlPair): number => {
	const isImplicit = matchAt(/[ \t]*:/y, text, key.offset + key.length) !== undefined;
	// An empty key ahead of its `:` has that line, though nothing stands before it.
	const end = isImplicit ? lineEnd(text, key.offset + key.length) : nodeEnd(text, key);
	if (value !== null) return Math.max(end, nodeEnd(text, value));
	return isImplicit ? end : (matchAt(/(?:[ \t]*(?:#.*)?\n)*[ \t]*:.*\n?/y, text, end) ?? end);
};

/** Where the match of a sticky pattern at `offset` ends. */
const matchAt = (pattern: RegExp, text: string, offset: number): number | undefined => {
	pattern.lastIndex = offset;
	return pattern.test(text) ? pattern.lastIndex : undefined;
};

/** The layout of a collection inside `span`, of which `isRoot` tells whether no indicator stands above it. */
const layoutOf = (text: string, span: Span, node: BlockCollection, isRoot: boolean): Layout => {
	const ends =
		node instanceof YamlMap
			? node.items.map((pair) => pairEnd(text, pair))
			: node.items.map((item) => nodeEnd(text, item));
	const entry = node.offset + indentAt(text, node.offset); // The offset can be that of a space above the entry.
	const line = lineStart(text, entry);
	const ownLine =
		line >= span.start &&
		!/^[ \t]*[-?:][ \t]/.test(text.slice(line, entry)) &&
		(isRoot || line > bodyStart(text, span));
	let start = ownLine ? line : entry;
	while (ownLine && start > span.start) {
		const above = lineStart(text, start - 1);
		if (above < span.start || !isBlankOrComment(text, above)) break;
		start = above;
	}
	const [first] = ends;
	const second = node.items.length > 1 && first !== undefined ? bodyStart(text, { start: first, end: span.end }) : line;
	const column = node.items.length > 1 || ownLine ? indentAt(text, second) : entry - line;
	return { first: ownLine ? line + indentAt(text, line) : entry, start, ownLine, column, ends };
};

/** How many `#` stand in a part of a text. */
const hashes = (text: string, { start, end }: Span): number => text.slice(start, end).split("#").length;

/** Move every line of `text` by `columns`; the first one only where the text starts with the line. */
const shifted = (text: string, columns: number, startsLine: boolean): string => {
	if (columns === 0) return text;
	const pad = " ".repeat(Math.max(columns, 0));
	return text
		.split("\n")
		.map((line, i) => {
			if (line === "" || (i === 0 && !startsLine)) return line;
			return columns > 0 ? pad + line : line.slice(Math.min(-columns, indentAt(line, 0)));
		})
		.join("\n");
};

/**
 * The edits within `range` that write its part of `source` as `formatted` has
 * it, in groups that belong together: all edits of an entry the range holds,
 * and each edit alone of what it cuts. The two texts hold the same nodes in
 * the same order; where they do not, or a collection changes between block and
 * flow, that part is one piece. An entry that starts at one of `opened` is
 * written as one the range cuts: it keeps its columns.
 *
 * The work is one pass over the text for each collection the range cuts.
 */
export const rangeEdits = (
	source: ComposedText,
	formatted: ComposedText,
	range: Span,
	opened: ReadonlySet<number>,
): ReadonlyArray<EditGroup> => {
	const groups: Array<EditGroup> = [];
	const misses = ({ start, end }: Span): boolean => end < range.start || start > range.end;

	const editsOf = (at: Both<Span>, columns: number): ReadonlyArray<RawEdit> => {
		const { start } = at.formatted;
		const startsLine = start === lineStart(formatted.text, start);
		const target = shifted(formatted.text.slice(start, at.formatted.end), columns, startsLine);
		return computeEdits(source.text.slice(at.source.start, at.source.end), target).map((edit) => ({
			...edit,
			offset: edit.offset + at.source.start,
		}));
	};
	const isInside = ({ offset, length }: RawEdit): boolean => offset >= range.start && offset + length <= range.end;

	/** Take the edits of a part whole, or those within the range up to `limit`. */
	const take = (edits: ReadonlyArray<RawEdit>, limit = Number.POSITIVE_INFINITY): void => {
		if (edits.length === 0) return;
		if (edits.every(isInside)) groups.push({ edits });
		else for (const edit of edits) if (isInside(edit) && edit.offset < limit) groups.push({ edits: [edit] });
	};
	const takeSpan = (at: Both<Span>, columns: number): void => {
		if (!misses(at.source)) take(editsOf(at, columns));
	};

	/** An entry with the lines above it, moved by `columns`; `parts` are its nodes, the last one its value. */
	const entry = (at: Both<Span>, parts: ReadonlyArray<Both<YamlNode | null>>, columns: number): void => {
		if (misses(at.source)) return;
		const body = {
			source: bodyStart(source.text, at.source),
			formatted: bodyStart(formatted.text, at.formatted),
		};
		const above = editsOf(
			{
				source: { start: at.source.start, end: body.source },
				formatted: { start: at.formatted.start, end: body.formatted },
			},
			columns,
		);
		const rest = {
			source: { start: body.source, end: at.source.end },
			formatted: { start: body.formatted, end: at.formatted.end },
		};
		const edits = editsOf(rest, columns);
		// With a comment that moves from the entry to the line above it, neither edit reads without the other one.
		const moves = hashes(source.text, rest.source) !== hashes(formatted.text, rest.formatted);
		const holdsEntries = parts.some((part) => isBlockCollection(part.source));
		const isWhole = edits.every(isInside) && !opened.has(body.source);
		const start = holdsEntries ? body.source : undefined;
		if (isWhole && moves && above.every(isInside)) {
			groups.push({ edits: [...above, ...edits], entry: start });
			return;
		}
		take(above);
		if (isWhole && !moves) {
			if (edits.length > 0) groups.push({ edits, entry: start });
		} else if (holdsEntries) inside(rest, parts, columns, false);
		else {
			// The lines of a block scalar are indented alike, so a part of them cannot move.
			const value = parts.at(-1)?.source;
			const isBlockScalar = value instanceof YamlScalar && value.style.startsWith("block");
			take(edits, isBlockScalar ? lineEnd(source.text, value.offset) : undefined);
		}
	};

	/** The block collections among `parts`, entry by entry, and what stands around them. */
	const inside = (at: Both<Span>, parts: ReadonlyArray<Both<YamlNode | null>>, columns: number, isRoot: boolean) => {
		let { start } = at.source;
		let from = at.formatted.start;
		for (const part of parts) {
			const { source: before, formatted: after } = part;
			if (before === null || after === null) continue;
			if (!isBlockCollection(before) || !isBlockCollection(after) || before.items.length !== after.items.length) {
				if (!isRoot) continue;
				const end = nodeEnd(source.text, before);
				const to = nodeEnd(formatted.text, after);
				takeSpan({ source: { start, end }, formatted: { start: from, end: to } }, columns);
				start = end;
				from = to;
				continue;
			}
			const old = layoutOf(source.text, { start, end: at.source.end }, before, isRoot);
			const own = layoutOf(formatted.text, { start: from, end: at.formatted.end }, after, isRoot);
			const inner = old.column - own.column;
			// Behind an indicator, the text above decides the column of the first entry.
			const movesHead = (old.ownLine && own.ownLine) || inner === columns;
			const alike = old.ownLine === own.ownLine;
			let line = alike ? old.start : old.first;
			const top = alike ? own.start : own.first;
			if (movesHead) takeSpan({ source: { start, end: line }, formatted: { start: from, end: top } }, columns);
			from = top;
			for (const [i, end] of old.ends.entries()) {
				const to = own.ends[i] as number;
				const nodes = entryParts(before, after, i);
				entry({ source: { start: line, end }, formatted: { start: from, end: to } }, nodes, inner);
				line = end;
				from = to;
			}
			start = line;
		}
		takeSpan({ source: { start, end: at.source.end }, formatted: { start: from, end: at.formatted.end } }, columns);
	};

	const whole = {
		source: { start: 0, end: source.text.length },
		formatted: { start: 0, end: formatted.text.length },
	};
	const roots = source.roots.map((root, i) => ({ source: root, formatted: formatted.roots[i] ?? null }));
	inside(whole, source.roots.length === formatted.roots.length ? roots : [], 0, true);
	return groups;
};

/** The nodes of the entry at `index` in both collections. */
const entryParts = (
	source: BlockCollection,
	formatted: BlockCollection,
	index: number,
): ReadonlyArray<Both<YamlNode | null>> => {
	const old = source.items[index];
	const own = formatted.items[index];
	if (old instanceof YamlPair && own instanceof YamlPair) {
		return [
			{ source: old.key, formatted: own.key },
			{ source: old.value, formatted: own.value },
		];
	}
	return [{ source: old as YamlNode, formatted: own as YamlNode }];
};
