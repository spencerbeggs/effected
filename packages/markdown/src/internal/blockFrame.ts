// Where a rendered block can go in place of another, so that every other
// block of the document stays the one it was.
//
// What a line means depends on the lines beside it: a paragraph takes over the
// text under it, a list absorbs indented code, an indented line is code after a
// blank line and text under a definition. A block's own text says nothing about
// that, so each place is judged by reading the edited document again, in the
// document's own parse options, and comparing its blocks with the old ones.
//
// The comparison is over blocks and where they sit, not over their inline
// content. The same text in the same block has the same content, except that a
// link or footnote definition the edit removes or adds decides elsewhere
// whether `[label]` is a reference. That is what was asked for, not damage.

import * as Result from "effect/Result";
import {
	columnAt,
	containerPrefixAt,
	contentColumnOf,
	lineEndOf,
	lineEndingOf,
	lineStartOf,
	pastLineEnding,
} from "./lines.js";
import type { MarkdownNode, Root } from "./node.js";
import { ParseOptions, dialectOf, parsePassResult } from "./parsePass.js";
import { contentStart } from "./preprocess.js";

/** One replacement of a source range. */
export interface Splice {
	readonly offset: number;
	readonly length: number;
	readonly content: string;
}

/** What is to be replaced, and in which document. */
export interface Site {
	readonly source: string;
	readonly root: Root;
	/** The readings of `source` to judge by: the document's own, or every one it can have had. */
	readonly readings: ReadonlyArray<ParseOptions>;
	readonly target: MarkdownNode;
	/** The target's ancestors, nearest first. */
	readonly ancestry: ReadonlyArray<MarkdownNode>;
}

/** One block: its place in the tree and in the source, and its own fields. */
interface Block {
	readonly node: MarkdownNode;
	readonly depth: number;
	readonly start: number;
	readonly end: number;
	readonly fields: string;
}

/** The block types whose content is inline. */
export const INLINE_HOSTS: ReadonlySet<string> = new Set(["paragraph", "heading", "tableCell"]);

/** A block's own fields. The indentation in front of raw HTML is part of its value and says nothing. */
const fieldsOf = (node: MarkdownNode): string =>
	JSON.stringify(node, (key, value: unknown) =>
		key === "position" || key === "children"
			? undefined
			: key === "value" && node.type === "html"
				? node.value.trimStart()
				: value,
	);

/**
 * The blocks under `root` in document order. Raw HTML starts behind its indentation. A block's end leaves out the blank text and the container prefix after
 * it: how much of those a position covers depends on the block below.
 */
const blocksOf = (root: Root, source: string): ReadonlyArray<Block> => {
	const blocks: Array<Block> = [];
	const visit = (node: MarkdownNode, depth: number): void => {
		let start = node.position.start.offset;
		if (node.type === "html") while (/[ \t]/.test(source[start] ?? "")) start += 1;
		let end = node.position.end.offset;
		while (end > start && /[\s>]/.test(source[end - 1] ?? "")) end -= 1;
		blocks.push({ node, depth, start, end, fields: fieldsOf(node) });
		if (INLINE_HOSTS.has(node.type) || !("children" in node)) return;
		for (const child of node.children) visit(child, depth + 1);
	};
	for (const child of root.children) visit(child as MarkdownNode, 1);
	return blocks;
};

const read = (source: string, options: ParseOptions): ReadonlyArray<Block> | undefined => {
	const pass = parsePassResult(source, options);
	return Result.isSuccess(pass) ? blocksOf(pass.success.root, source) : undefined;
};

/** Whether `now` is the block `was`, moved by `shift`. */
const isSame = (was: Block, now: Block | undefined, shift: number): boolean =>
	now !== undefined &&
	was.depth === now.depth &&
	was.fields === now.fields &&
	was.start + shift === now.start &&
	was.end + shift === now.end;

const LOOSE = '"spread":true';
const TIGHT = '"spread":false';

/**
 * Whether `now` is the ancestor `was` of an edited block, whose extent the edit changes. One that lost a block can be
 * tight where it was loose: the blank line in front of the block went with it. A table row with no leading pipe starts at
 * the text of its first cell, so its start is held only where it is not the edited text's own (`edited`).
 */
const isSameAncestor = (was: Block, now: Block | undefined, edited: number, isRemoval: boolean): boolean =>
	now !== undefined &&
	was.depth === now.depth &&
	(was.start === now.start || was.start === edited) &&
	(was.fields === now.fields || (isRemoval && was.fields.replace(LOOSE, TIGHT) === now.fields));

/** A document's blocks around the one an edit rewrites. */
interface Surroundings {
	readonly before: ReadonlyArray<Block>;
	readonly after: ReadonlyArray<Block>;
	/** The rewritten block itself. */
	readonly focus: Block;
	readonly ancestors: ReadonlySet<MarkdownNode>;
	/** Where the replaced text starts. */
	readonly edited: number;
}

const surroundingsOf = ({ source, root, target, ancestry }: Site): Surroundings | undefined => {
	const blocks = blocksOf(root, source);
	const ancestors = new Set(ancestry);
	// An inline target rewrites the block that holds it.
	const block = target.type !== "tableCell" ? ancestry.find((node) => INLINE_HOSTS.has(node.type)) : undefined;
	const at = blocks.findIndex(({ node }) => node === (block ?? target));
	const focus = blocks[at];
	if (focus === undefined) return undefined;
	let next = at + 1;
	while ((blocks[next]?.depth ?? 0) > focus.depth) next += 1;
	return {
		before: blocks.slice(0, at),
		after: blocks.slice(next),
		focus,
		ancestors,
		edited: target.position.start.offset,
	};
};

const keepsSurroundings = (
	{ before, after, ancestors, edited }: Surroundings,
	head: ReadonlyArray<Block>,
	tail: ReadonlyArray<Block>,
	shift: number,
	isRemoval: boolean,
): boolean =>
	head.length === before.length &&
	tail.length === after.length &&
	before.every((was, index) =>
		ancestors.has(was.node) ? isSameAncestor(was, head[index], edited, isRemoval) : isSame(was, head[index], 0),
	) &&
	after.every((was, index) => isSame(was, tail[index], shift));

const shiftOf = (splice: Splice): number => splice.content.length - splice.length;

const spliced = (source: string, { offset, length, content }: Splice): string =>
	source.slice(0, offset) + content + source.slice(offset + length);

/** The prefix a blank line needs in front of the line after `offset` to stay inside at most `quotes` block quotes. */
const blankPrefixAfter = (source: string, offset: number, quotes: number): string => {
	const line = pastLineEnding(source, lineEndOf(source, offset));
	let prefix = "";
	let seen = 0;
	for (let at = line; seen < quotes && /[ \t>]/.test(source[at] ?? ""); at += 1) {
		if (source[at] !== ">") continue;
		seen += 1;
		prefix = source.slice(line, at + 1);
	}
	return prefix;
};

/**
 * The splice that puts one of `renderings` where the block `site.target` is, or `undefined` when every way to write it
 * changes another block or the replacement itself.
 *
 * The first rendering in exactly the target's place comes first. Behind it come the ways to set it apart: without the
 * target's indentation, with a blank line above or below it, and without the indentation of the block below.
 */
export const placeBlock = (site: Site, renderings: ReadonlyArray<string>): Splice | undefined => {
	const { source, target, ancestry, readings } = site;
	const surroundings = surroundingsOf(site);
	const parent = ancestry[0];
	if (surroundings === undefined || parent === undefined) return undefined;
	const siblings = "children" in parent ? (parent.children as ReadonlyArray<MarkdownNode>) : [];
	const index = siblings.indexOf(target);
	const atRoot = parent.type === "root";
	const { focus } = surroundings;
	const lineEnding = lineEndingOf(source);

	const begins = target.position.start.offset;
	const ends = target.position.end.offset;
	const line = lineStartOf(source, begins, contentStart(source, readings[0]?.bom === "skip"));
	const heads = [{ offset: begins, content: "" }];
	if (atRoot) {
		heads.push({ offset: line, content: "" }, { offset: line, content: lineEnding });
	} else if (index > 0) {
		// The first line of a heading under a definition can stand outside its container. Its last line cannot.
		const prefix = containerPrefixAt(source, ends);
		heads.push({ offset: line, content: prefix }, { offset: line, content: prefix.trimEnd() + lineEnding + prefix });
	}

	if (parent.type === "listItem") {
		// The target can start inside a tab that is partly the item's: what is missing up to the content is spaces.
		const missing = contentColumnOf(source, parent) - columnAt(source, begins);
		if (missing > 0) heads.push({ offset: begins, content: " ".repeat(missing) });
	}

	// A position can end past the block's last line ending, and past the container prefix of the line below. Both stay.
	const covered = source.slice(begins, ends);
	const below = lineEndOf(source, ends) > ends ? /(?:\r\n|\r|\n)[ \t>]*$/ : /[\r\n]+$/;
	const text = ends - (below.exec(covered)?.[0].length ?? 0);
	const quotes = ancestry.filter((node) => node.type === "blockquote").length;
	const tails = [
		{ end: ends, content: "" },
		{ end: text, content: "" },
		{ end: text, content: lineEnding + blankPrefixAfter(source, text, quotes) },
	];
	const next = siblings[index + 1]?.position.start.offset;
	if (atRoot && next !== undefined) tails.push({ end: next, content: lineEnding + lineEnding });

	const tried = new Set<string>();
	for (const rendering of renderings) {
		const alone = readings.map((options) => read(rendering, ParseOptions.make({ dialect: dialectOf(options) })));
		for (const head of heads) {
			for (const tail of tails) {
				const splice: Splice = {
					offset: head.offset,
					length: tail.end - head.offset,
					content: head.content + rendering + tail.content,
				};
				const key = `${splice.offset}:${splice.length}:${splice.content}`;
				if (tried.has(key)) continue;
				tried.add(key);
				const start = head.offset + head.content.length;
				const end = start + rendering.length;
				const edited = spliced(source, splice);
				const fits = readings.some((options, reading) => {
					const own = alone[reading];
					const blocks = read(edited, options);
					if (own === undefined || blocks === undefined) return false;
					const first = blocks.findIndex((block) => block.start >= start && block.end <= end);
					const from = first === -1 ? surroundings.before.length : first;
					const to = first === -1 ? from : from + own.length;
					return (
						own.every((was, at) => isSame({ ...was, depth: was.depth + focus.depth - 1 }, blocks[from + at], start)) &&
						keepsSurroundings(surroundings, blocks.slice(0, from), blocks.slice(to), shiftOf(splice), rendering === "")
					);
				});
				if (fits) return splice;
			}
		}
	}
	return undefined;
};

/**
 * The splice that puts one of `renderings` where the inline node or table cell `site.target` is, or `undefined` when
 * each of them changes another block, or what kind of block the target is in.
 */
export const placeInline = (site: Site, renderings: ReadonlyArray<string>): Splice | undefined => {
	const { source, target, readings } = site;
	const surroundings = surroundingsOf(site);
	if (surroundings === undefined) return undefined;
	const { before, focus } = surroundings;
	const { start, end } = target.position;
	return renderings
		.map((content): Splice => ({ offset: start.offset, length: end.offset - start.offset, content }))
		.find((splice) =>
			readings.some((options) => {
				const blocks = read(spliced(source, splice), options);
				if (blocks === undefined) return false;
				const now = blocks[before.length];
				const kept = now !== undefined && now.depth === focus.depth && now.fields === focus.fields;
				// A paragraph with no text left is no block at all.
				return [...(kept ? [1] : []), ...(splice.content === "" ? [0] : [])].some((own) =>
					keepsSurroundings(
						surroundings,
						blocks.slice(0, before.length),
						blocks.slice(before.length + own),
						shiftOf(splice),
						splice.content === "",
					),
				);
			}),
		);
};
