// Where a rendered block can go in place of another, so that every other
// block of the document stays the one it was.
//
// What a line means depends on the lines beside it: a paragraph takes over the
// text under it, a list absorbs indented code, an indented line is code after a
// blank line and text under a definition. A block's own text says nothing about
// that, so each place is judged by reading the edited text again, in the
// document's own parse options, and comparing its blocks with the old ones.
//
// The comparison is over blocks, where they sit and their text before the
// inline pass, not over inline nodes. The same text in the same block has the
// same content, except that a link or footnote definition the edit removes or
// adds decides elsewhere whether `[label]` is a reference. That is what was
// asked for, not damage.
//
// Only the lines around the edit are read (`Windows`), because the block pass is
// a machine over lines: where a root block starts on its own line, nothing above
// it is open any more, so equal lines from there on give equal blocks. Equal
// means the whole line, its indentation included, in the edited text.

import * as Result from "effect/Result";
import type { BlockPassResult } from "./blockParser.js";
import type { RawInlineSlice } from "./blockTypes.js";
import {
	columnAt,
	containerPrefixAt,
	contentColumnOf,
	isBlankLineBefore,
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

/** How much of the document an edit is judged by: the lines around it that decide, or all of it. */
export type Reach = "near" | "whole";

/** What is to be replaced, and in which document. */
export interface Site {
	readonly source: string;
	readonly root: Root;
	/** The readings of `source` to judge by: the document's own, or every one it can have had. */
	readonly readings: ReadonlyArray<ParseOptions>;
	readonly target: MarkdownNode;
	/** The target's ancestors, nearest first. */
	readonly ancestry: ReadonlyArray<MarkdownNode>;
	readonly reach: Reach;
}

/** The splice that keeps every other block, or why there is none. */
export type Placement = { readonly splice: Splice } | { readonly refusal: string };

/** One block: its place in the tree and in the source. */
interface Block {
	readonly node: MarkdownNode;
	readonly depth: number;
	readonly start: number;
	readonly end: number;
	/** What the inline pass reads, for a block whose content is inline. */
	readonly leaf: RawInlineSlice | undefined;
}

/** The block types whose content is inline. */
export const INLINE_HOSTS: ReadonlySet<string> = new Set(["paragraph", "heading", "tableCell"]);

/** Where the text of a block ends: in front of its last line endings and the container prefixes behind them. */
const textEndOf = (source: string, start: number, end: number): number => {
	let last = end;
	for (let at = end; at > start; at -= 1) {
		const char = source[at - 1] ?? "";
		if (char === "\n" || char === "\r") last = at - 1;
		else if (!/[ \t>]/.test(char)) break;
	}
	while (last > start && /[ \t]/.test(source[last - 1] ?? "")) last -= 1;
	return last;
};

/**
 * The blocks of a parsed `source` in document order. Raw HTML starts behind its indentation. A block's end leaves out
 * blank lines and the container prefix after it: how much of those a position covers depends on the block below. A `>`
 * on the block's own last line is text and stays.
 */
const blocksOf = ({ root, rawInlines }: BlockPassResult, source: string): ReadonlyArray<Block> => {
	const leaves = new Map<MarkdownNode, RawInlineSlice>(rawInlines.map((leaf) => [leaf.parent, leaf]));
	const blocks: Array<Block> = [];
	const visit = (node: MarkdownNode, depth: number): void => {
		let start = node.position.start.offset;
		if (node.type === "html") while (/[ \t]/.test(source[start] ?? "")) start += 1;
		const end = textEndOf(source, start, node.position.end.offset);
		blocks.push({ node, depth, start, end, leaf: leaves.get(node) });
		if (INLINE_HOSTS.has(node.type) || !("children" in node)) return;
		for (const child of node.children) visit(child, depth + 1);
	};
	for (const child of root.children) visit(child as MarkdownNode, 1);
	return blocks;
};

const read = (source: string, options: ParseOptions): ReadonlyArray<Block> | undefined => {
	const pass = parsePassResult(source, options);
	return Result.isSuccess(pass) ? blocksOf(pass.success, source) : undefined;
};

/** A block's own fields, `spread` apart. The indentation in front of raw HTML is part of its value and says nothing. */
const hasSameFields = (was: MarkdownNode, now: MarkdownNode): boolean => {
	if (was.type !== now.type) return false;
	const [before, after] = [was, now].map((node): Readonly<Record<string, unknown>> => ({ ...node }));
	return Object.keys({ ...before, ...after }).every((key) => {
		if (key === "position" || key === "children" || key === "spread") return true;
		const [old, current] = [before?.[key], after?.[key]];
		if (typeof old === "string" && typeof current === "string") {
			return old === current || (key === "value" && was.type === "html" && old.trimStart() === current.trimStart());
		}
		return old === current || JSON.stringify(old) === JSON.stringify(current);
	});
};

const isLoose = (node: MarkdownNode): boolean => "spread" in node && node.spread === true;

const unescapePipes = (text: string): string => text.replace(/\\\|/g, "|");

/** A label that can hold an escaped pipe. Whether something defines it can be outside the lines that are read. */
const LABEL_WITH_PIPE = /(?<!\\)(?:\\\\)*\[(?:[^\\[\]]|\\[^|])*\\\|/;

const withoutPositions = (nodes: ReadonlyArray<MarkdownNode>): string =>
	JSON.stringify(nodes, (key, value) => (key === "position" ? undefined : value));

const inlineTextOf = ({ parent }: RawInlineSlice): string => withoutPositions(parent.children);

/**
 * Whether two leaves read the same. A line above a table loses the backslash of its pipes, and has it without one: only
 * the inline pass can say whether that is markup or text, as it is in code.
 */
const hasSameText = (was: RawInlineSlice | undefined, now: RawInlineSlice | undefined): boolean =>
	was?.text === now?.text ||
	(was !== undefined &&
		now !== undefined &&
		unescapePipes(was.text) === unescapePipes(now.text) &&
		!LABEL_WITH_PIPE.test(`${was.text}\n${now.text}`) &&
		inlineTextOf(was) === inlineTextOf(now));

/** Whether `now` is the block `was`, moved by `shift`. */
const isSame = (was: Block, now: Block | undefined, shift: number): boolean =>
	now !== undefined &&
	was.depth === now.depth &&
	was.start + shift === now.start &&
	was.end + shift === now.end &&
	hasSameText(was.leaf, now.leaf) &&
	isLoose(was.node) === isLoose(now.node) &&
	hasSameFields(was.node, now.node);

/** A part of a document that is read by itself. */
interface Window {
	readonly options: ParseOptions;
	/** The range of the source it covers. */
	readonly from: number;
	readonly to: number;
	readonly before: ReadonlyArray<Block>;
	readonly after: ReadonlyArray<Block>;
	/** The rewritten block itself. */
	readonly focus: Block;
	readonly ancestors: ReadonlySet<Block>;
	/** Where the replaced text starts, in the window. */
	readonly edited: number;
}

/** How many blocks stand before `target` in document order under `nodes`, itself left out. */
const blocksBefore = (nodes: ReadonlyArray<MarkdownNode>, target: MarkdownNode): number => {
	let count = 0;
	const reaches = (siblings: ReadonlyArray<MarkdownNode>): boolean =>
		siblings.some((node) => {
			if (node === target) return true;
			count += 1;
			return !INLINE_HOSTS.has(node.type) && "children" in node && reaches(node.children);
		});
	reaches(nodes);
	return count;
};

/** The types of block that open on a line of their own, whatever stands above. The others can come out of a paragraph. */
const OPENS_ITS_LINE: ReadonlySet<string> = new Set([
	"blockquote",
	"code",
	"footnoteDefinition",
	"html",
	"list",
	"thematicBreak",
]);

const opensItsLine = (node: MarkdownNode): boolean =>
	OPENS_ITS_LINE.has(node.type) || (node.type === "heading" && node.headingStyle === "atx");

/** Finds the part of a document that decides about an edit, under one reading. */
class Windows {
	private readonly roots: ReadonlyArray<MarkdownNode>;
	private readonly block: MarkdownNode;
	private readonly first: number;
	private readonly index: number;
	private readonly isWhole: boolean;
	private readonly known = new Map<number, Window | undefined>();

	constructor(
		private readonly site: Site,
		readonly options: ParseOptions,
	) {
		const { source, root, target, ancestry, reach } = site;
		// An inline target rewrites the block that holds it.
		const host = target.type !== "tableCell" ? ancestry.find((node) => INLINE_HOSTS.has(node.type)) : undefined;
		this.block = host ?? target;
		this.roots = root.children as ReadonlyArray<MarkdownNode>;
		const top = [target, ...ancestry].at(-2);
		this.index = top === undefined ? 0 : this.roots.indexOf(top);
		// A fence that is no frontmatter yet can pair with any line of the document.
		this.isWhole = reach === "whole" || (options.frontmatter === true && this.roots[0]?.type !== "frontmatter");
		// The block above is needed: it can take the replacement in.
		let first = Math.max(0, this.index - 1);
		while (first > 0 && !isBlankLineBefore(source, this.startOf(first))) first -= 1;
		this.first = this.isWhole ? 0 : first;
	}

	private startOf(index: number): number {
		return this.roots[index]?.position.start.offset ?? this.site.source.length;
	}

	/**
	 * The part of the source that decides about `splice`. It ends behind the first line of a root block below the edit
	 * that is safe in two ways. Nothing above can reach into it: it opens its own line, or a blank line is above it
	 * before and after the edit. And that line is the same whole line in the edited text, its indentation included. When
	 * the block starts there after the edit too, the parser is behind that line in the state it was in before, and every
	 * line below reads as it did. The edited text has to show it, because an edit that takes a line ending leaves what
	 * stood in front of it on the line below, and the column a block starts in decides what its later lines are.
	 *
	 * The last block is cut behind that line. With `isForNaming` the window goes on to the next safe line, so that a
	 * refusal names a heading of two lines or a table as what it is.
	 */
	around(splice: Splice, edited: string, isForNaming = false): Window | undefined {
		const { source } = this.site;
		const past = splice.offset + splice.length;
		const shift = shiftOf(splice);
		let to = source.length;
		let toPass = isForNaming ? 1 : 0;
		for (let index = this.index + 1; !this.isWhole && index < this.roots.length; index += 1) {
			const node = this.roots[index];
			const start = this.startOf(index);
			const line = lineStartOf(source, start);
			if (node === undefined || line < past || lineStartOf(edited, line + shift) !== line + shift) continue;
			// No input is known that needs the blank line in front of a block that does not open its line: such a block starts
			// there only when nothing above took it in. It is asked for as a caution, and costs a line or two more to read.
			const isApart = isBlankLineBefore(source, start) && isBlankLineBefore(edited, start + shift);
			if (!isApart && !opensItsLine(node)) continue;
			toPass -= 1;
			if (toPass >= 0) continue;
			to = pastLineEnding(source, lineEndOf(source, start));
			break;
		}
		if (!this.known.has(to)) this.known.set(to, this.windowTo(to));
		return this.known.get(to);
	}

	/**
	 * Where the edited block's text goes on behind `offset`, the best place first. That is `offset` itself, except where
	 * a line of the block ends in front of it: the prefix and indentation of the next line are no text, and would be with
	 * no line ending in front of them. With the target a whole line, that indentation can keep the next one a line of text.
	 */
	textFrom(offset: number): ReadonlyArray<number> {
		const { source } = this.site;
		if (!/[\r\n]/.test(source[offset - 1] ?? "")) return [offset];
		const window = this.around({ offset, length: 0, content: "" }, source);
		// A position can end inside a CRLF.
		const line = pastLineEnding(source, offset - 1);
		const from = window?.from ?? 0;
		const next = window?.focus.leaf?.segments.find(({ sourceOffset }) => from + sourceOffset >= line);
		if (next === undefined) return [offset];
		let at = from + next.sourceOffset;
		while (/[ \t]/.test(source[at] ?? "")) at += 1;
		let indented = at;
		while (indented > line && /[ \t]/.test(source[indented - 1] ?? "")) indented -= 1;
		return indented === at ? [at] : [at, indented];
	}

	private windowTo(to: number): Window | undefined {
		const { source, target } = this.site;
		const from = this.first === 0 ? 0 : lineStartOf(source, this.startOf(this.first));
		const options = this.first === 0 ? this.options : ParseOptions.make({ dialect: dialectOf(this.options) });
		const blocks = read(source.slice(from, to), options) ?? [];
		const at = blocksBefore(this.roots.slice(this.first), this.block);
		const focus = blocks[at];
		const { type, position } = this.block;
		// A document that was built can have a tree that its source does not parse to.
		if (focus?.node.type !== type || focus.node.position.start.offset + from !== position.start.offset)
			return undefined;
		const ancestors = new Set<Block>();
		let depth = focus.depth;
		for (let index = at - 1; index >= 0 && depth > 1; index -= 1) {
			const block = blocks[index];
			if (block === undefined || block.depth >= depth) continue;
			ancestors.add(block);
			depth = block.depth;
		}
		let next = at + 1;
		while ((blocks[next]?.depth ?? 0) > focus.depth) next += 1;
		const edited = target.position.start.offset - from;
		return { options, from, to, before: blocks.slice(0, at), after: blocks.slice(next), focus, ancestors, edited };
	}
}

/**
 * Whether `now` is the ancestor `was` of an edited block, whose extent the edit changes. One that lost a block can be
 * tight where it was loose: the blank line in front of the block went with it. A table row with no leading pipe starts at
 * the text of its first cell, so its start is held only where it is not the edited text's own.
 */
const isSameAncestor = (was: Block, now: Block | undefined, edited: number, isRemoval: boolean): boolean =>
	now !== undefined &&
	was.depth === now.depth &&
	(was.start === now.start || was.start === edited) &&
	(isLoose(was.node) === isLoose(now.node) || (isRemoval && isLoose(was.node))) &&
	hasSameFields(was.node, now.node);

const keepsSurroundings = (
	{ before, after, ancestors, edited }: Window,
	head: ReadonlyArray<Block>,
	tail: ReadonlyArray<Block>,
	shift: number,
	isRemoval: boolean,
): boolean =>
	head.length === before.length &&
	tail.length === after.length &&
	before.every((was, index) =>
		ancestors.has(was) ? isSameAncestor(was, head[index], edited, isRemoval) : isSame(was, head[index], 0),
	) &&
	after.every((was, index) => isSame(was, tail[index], shift));

const shiftOf = (splice: Splice): number => splice.content.length - splice.length;

const spliced = (source: string, { offset, length, content }: Splice): string =>
	source.slice(0, offset) + content + source.slice(offset + length);

const MISREAD = "it would not be read there as what it is";

/** What reading `blocks` in place of the window's old ones does to the first other block it changes, in words. */
const damageOf = (source: string, window: Window, blocks: ReadonlyArray<Block>, shift: number): string => {
	const at = new Map(blocks.map((block) => [`${block.depth}:${block.start}`, block]));
	const effectOn = (was: Block, moved: number): string | undefined => {
		const now = at.get(`${was.depth}:${was.start + moved}`);
		if (now === undefined) return "would no longer be a block of its own";
		if (now.node.type !== was.node.type) return `would be read as ${now.node.type}`;
		if (!isLoose(was.node) && isLoose(now.node)) return "would become loose";
		if (window.ancestors.has(was) || isSame(was, now, moved)) return undefined;
		return now.end > was.end + moved ? "would take in what follows it" : "would change";
	};
	for (const [others, moved] of [
		[window.after, shift],
		[window.before, 0],
	] as const) {
		for (const was of others) {
			const effect = effectOn(was, moved);
			if (effect !== undefined)
				return `the ${was.node.type} on line ${lineOf(source, window.from + was.start)} ${effect}`;
		}
	}
	return MISREAD;
};

const lineOf = (source: string, offset: number): number => source.slice(0, offset).split(/\r\n|\r|\n/).length;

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

interface Head {
	readonly offset: number;
	readonly content: string;
}

interface Tail {
	readonly end: number;
	readonly content: string;
}

/**
 * The ways to set a replacement apart in the place of `site.target`: what comes in front of it and behind it. `near`
 * keeps the lines of the neighbours, `far` also writes the first line of the block below again.
 */
const settingsOf = ({ source, readings, target, ancestry }: Site) => {
	const parent = ancestry[0];
	const siblings = parent !== undefined && "children" in parent ? (parent.children as ReadonlyArray<MarkdownNode>) : [];
	const index = siblings.indexOf(target);
	const atRoot = parent?.type === "root";
	const lineEnding = lineEndingOf(source);

	const begins = target.position.start.offset;
	const ends = target.position.end.offset;
	const line = lineStartOf(source, begins, contentStart(source, readings[0]?.bom === "skip"));
	const heads: Array<Head> = [{ offset: begins, content: "" }];
	// The first line of a heading under a definition can stand outside its container, and so can the last line of a
	// paragraph. The other one has the prefix then.
	const prefixes = atRoot ? [""] : [containerPrefixAt(source, ends), containerPrefixAt(source, begins)];
	if (atRoot || index > 0) {
		for (const own of new Set(prefixes)) {
			heads.push({ offset: line, content: own }, { offset: line, content: own.trimEnd() + lineEnding + own });
		}
	}
	if (parent?.type === "listItem") {
		// The target can start inside a tab that is partly the item's: what is missing up to the content is spaces.
		const missing = contentColumnOf(source, parent) - columnAt(source, begins);
		if (missing > 0) heads.push({ offset: begins, content: " ".repeat(missing) });
	}
	// One column behind a quote marker belongs to the marker.
	if (source[begins - 1] === ">") heads.push({ offset: begins, content: " " });

	// A position can end past the block's last line ending, and past the container prefix of the line below. Both stay.
	const covered = source.slice(begins, ends);
	const trailing = lineEndOf(source, ends) > ends ? /(?:\r\n|\r|\n)[ \t>]*$/ : /[\r\n]+$/;
	const text = ends - (trailing.exec(covered)?.[0].length ?? 0);
	const quotes = ancestry.filter((node) => node.type === "blockquote").length;
	const near: Array<Tail> = [
		{ end: ends, content: "" },
		{ end: text, content: "" },
		{ end: text, content: lineEnding + blankPrefixAfter(source, text, quotes) },
	];
	const next = siblings[index + 1];
	if (atRoot && next !== undefined) {
		near.push({ end: next.position.start.offset, content: lineEnding + lineEnding });
	}

	const shortest = textEndOf(source, begins, ends);
	const far: Array<Tail> = [
		{ end: shortest, content: "" },
		{ end: shortest, content: lineEnding + blankPrefixAfter(source, shortest, quotes) },
	];
	if (next !== undefined) {
		let start = next.position.start.offset;
		while (/[ \t]/.test(source[start] ?? "")) start += 1;
		const { position } = next;
		const last = textEndOf(source, position.start.offset, position.end.offset);
		const below = atRoot ? [] : [containerPrefixAt(source, start), containerPrefixAt(source, last)];
		for (const own of new Set([...prefixes, ...below])) {
			far.push({ end: start, content: lineEnding + own });
			far.push({ end: start, content: lineEnding + own.trimEnd() + lineEnding + own });
		}
	}
	return { heads, near, far };
};

const NOT_IN_SOURCE = "the document's source does not hold the node";

const MAX_INDENT = 3;

/** One way to write a replacement. */
interface Writing {
	readonly rendering: string;
	/** Where the rendering itself starts in the edited text. */
	readonly start: number;
	readonly splice: Splice;
}

/**
 * Every way to write `renderings` in the place of `site.target`, once each and the plainest first: the first rendering
 * in exactly the target's place, then the ways to set it apart. That is without the target's indentation, with a blank
 * line above or below it, and without the indentation of the block below. An `isIndentable` rendering, a list, comes
 * last further in, where indented code below it is outside its items.
 */
function* writingsOf(site: Site, renderings: ReadonlyArray<string>, isIndentable: boolean): Generator<Writing> {
	const { heads, near, far } = settingsOf(site);
	const indents = isIndentable ? Array.from({ length: MAX_INDENT }, (_, index) => " ".repeat(index + 1)) : [];
	const indented = indents.flatMap((indent) => heads.map((head) => ({ ...head, content: head.content + indent })));
	const seen = new Set<string>();
	for (const [starts, tails] of [
		[heads, near],
		[heads, far],
		[indented, [...near, ...far]],
	] as const) {
		for (const rendering of renderings) {
			for (const { offset, content: lead } of starts) {
				for (const { end, content: trail } of tails) {
					const splice = { offset, length: end - offset, content: lead + rendering + trail };
					const key = `${splice.offset}:${splice.length}:${splice.content}`;
					if (seen.has(key)) continue;
					seen.add(key);
					yield { rendering, start: offset + lead.length, splice };
				}
			}
		}
	}
}

/**
 * The splice that puts one of `renderings` where the block `site.target` is, or what is in the way when every way to
 * write it changes another block or the replacement itself.
 */
export const placeBlock = (site: Site, renderings: ReadonlyArray<string>, isIndentable: boolean): Placement => {
	const { source, readings } = site;
	const judges = readings.map((options) => {
		const dialect = ParseOptions.make({ dialect: dialectOf(options) });
		return {
			windows: new Windows(site, options),
			alone: new Map(renderings.map((rendering) => [rendering, read(rendering, dialect)])),
		};
	});
	// The first writing is the plain one, so its damage is what the others tried to avoid.
	let plain: { readonly windows: Windows; readonly splice: Splice } | undefined;
	for (const { rendering, start, splice } of writingsOf(site, renderings, isIndentable)) {
		const edited = spliced(source, splice);
		const shift = shiftOf(splice);
		for (const { windows, alone } of judges) {
			const window = windows.around(splice, edited);
			const own = alone.get(rendering);
			if (window === undefined || own === undefined) continue;
			const blocks = read(edited.slice(window.from, window.to + shift), window.options);
			if (blocks === undefined) continue;
			const at = start - window.from;
			const first = blocks.findIndex((block) => block.start >= at && block.end <= at + rendering.length);
			const from = first === -1 ? window.before.length : first;
			const to = first === -1 ? from : from + own.length;
			const deeper = window.focus.depth - 1;
			const isWhole = own.every((was, index) =>
				isSame({ ...was, depth: was.depth + deeper }, blocks[from + index], at),
			);
			if (isWhole && keepsSurroundings(window, blocks.slice(0, from), blocks.slice(to), shift, rendering === "")) {
				return { splice };
			}
			plain ??= { windows, splice };
		}
	}
	if (plain === undefined) return { refusal: NOT_IN_SOURCE };
	const edited = spliced(source, plain.splice);
	const window = plain.windows.around(plain.splice, edited, true);
	if (window === undefined) return { refusal: NOT_IN_SOURCE };
	const shift = shiftOf(plain.splice);
	const blocks = read(edited.slice(window.from, window.to + shift), window.options) ?? [];
	return { refusal: damageOf(source, window, blocks, shift) };
};

const withoutSpace = (text: string): string => text.replace(/\s+/g, "");

/**
 * Whether the edited block `now` of the kind `host` reads as `expected`, apart from what the block pass can leave out of
 * a text: white space, and the backslash of a pipe in a cell or above a table. A block that is no longer above one has
 * that backslash, which code and the like would show.
 */
const readsAs = (host: MarkdownNode, now: RawInlineSlice | undefined, expected: string): boolean => {
	const own = withoutSpace(now?.text ?? "");
	const asked = withoutSpace(expected);
	if (own === asked) return true;
	if (host.type === "tableCell") return unescapePipes(own) === unescapePipes(asked);
	if (now === undefined || asked.includes("\\|") || unescapePipes(own) !== asked) return false;
	return !LABEL_WITH_PIPE.test(now.text) && !inlineTextOf(now).includes(JSON.stringify("\\|").slice(1, -1));
};

/** Whether a definition under `node` has a label with a pipe, which text without the pipe's backslash does not name. */
const definesPipe = (node: MarkdownNode): boolean => {
	const isNamed = node.type === "definition" || node.type === "footnoteDefinition";
	if (isNamed && (node.label ?? node.identifier).includes("|")) return true;
	return !INLINE_HOSTS.has(node.type) && "children" in node && node.children.some(definesPipe);
};

/** Whether a text reads the same without the backslash of its pipes, definitions apart: not in code or raw HTML. */
const readsWithoutBackslash = (options: ParseOptions, text: string, bare: string): boolean => {
	const [was, now] = [text, bare].map((source) => {
		const pass = parsePassResult(source.trim(), ParseOptions.make({ dialect: dialectOf(options) }));
		return Result.isSuccess(pass)
			? withoutPositions(pass.success.root.children as ReadonlyArray<MarkdownNode>)
			: undefined;
	});
	return was !== undefined && was === now;
};

/** What the inline pass has to read when `content` stands in the place of the characters from `start` to `end`. */
const textWith = (leaf: RawInlineSlice | undefined, start: number, end: number, content: string): string => {
	let head = "";
	let tail = "";
	for (const { textOffset, sourceOffset, length } of leaf?.segments ?? []) {
		const text = leaf?.text.slice(textOffset, textOffset + length) ?? "";
		// A line ending is white space, and what is around it is not one word.
		head += `${text.slice(0, Math.max(0, start - sourceOffset))}${sourceOffset + length < start ? " " : ""}`;
		tail += `${text.slice(Math.max(0, end - sourceOffset))}${sourceOffset + length >= end ? " " : ""}`;
	}
	return head + content + tail;
};

/**
 * What `splice` over an inline target or a table cell damages when `window` is read again, or `undefined` for nothing.
 * `asked` is what the replacement is written as outside a cell, where every backslash is its own.
 */
const inlineDamageOf = (
	{ source, root, target }: Site,
	window: Window,
	splice: Splice,
	asked: string,
): string | undefined => {
	const { from, to, options, before, focus } = window;
	const { offset, length, content } = splice;
	const shift = shiftOf(splice);
	const blocks = read(spliced(source.slice(from, to), { offset: offset - from, length, content }), options);
	if (blocks === undefined) return "the document would not parse";
	const now = blocks[before.length];
	// Without the target's block, the one below it stands in its place in the order. A block's end can lie in front of
	// the edit: it leaves out a last line that is a literal `>`.
	const isThere =
		now !== undefined && now.depth === focus.depth && now.start <= Math.max(focus.start, focus.end + shift);
	const isKept = isThere && hasSameFields(focus.node, now.node);
	const textOf = (own: string): string => textWith(focus.leaf, offset - from, offset + length - from, own);
	const bareAsked = unescapePipes(asked);
	const [expected, bare] = [textOf(asked), textOf(bareAsked)];
	// A cell takes the backslash of a pipe. Code and raw HTML in the replacement read differently without it, unless the
	// writing has one more for the cell to take.
	const isTaken =
		focus.node.type === "tableCell" &&
		asked !== bareAsked &&
		withoutSpace(now?.leaf?.text ?? "") !== withoutSpace(expected) &&
		!readsWithoutBackslash(options, asked, bareAsked);
	const isRead =
		isKept &&
		!isTaken &&
		(readsAs(focus.node, now.leaf, expected) ||
			(readsAs(focus.node, now.leaf, bare) &&
				readsWithoutBackslash(options, expected, bare) &&
				!(LABEL_WITH_PIPE.test(expected) && definesPipe(root))));
	// A paragraph with no text left is no block at all.
	const fits = [...(isRead ? [1] : []), ...(content === "" ? [0] : [])].some((own) =>
		keepsSurroundings(window, blocks.slice(0, before.length), blocks.slice(before.length + own), shift, content === ""),
	);
	if (fits) return undefined;
	if (isRead) return damageOf(source, window, blocks, shift);
	const holder = `the ${focus.node.type}${target.type === "tableCell" ? "" : " that holds the target"}`;
	// The cell is still empty, so the text went to the cell that the row ends with.
	if (isKept && target.type === "tableCell" && withoutSpace(now.leaf?.text ?? "") === "") {
		return `the row ends before ${holder}, so the text would go to another cell`;
	}
	if (isKept) return `${holder} would lose some of its text to its markup`;
	if (!isThere || now.start !== focus.start) return `${holder} would no longer be a block of its own`;
	// The block itself with the same text would be an HTML block too, so replacing it is no way out.
	return now.node.type === "html"
		? `${holder} would be read as an HTML block`
		: `${holder} would be read as ${now.node.type}, so replace the ${focus.node.type} itself`;
};

/**
 * The splice that puts one of `renderings` where the inline node or table cell `site.target` is, or what is in the way
 * when each of them changes another block, what kind of block the target is in, or what of its text is text.
 */
export const placeInline = (site: Site, renderings: ReadonlyArray<string>): Placement => {
	const { source, target, readings } = site;
	const windows = readings.map((options) => new Windows(site, options));
	const { start: begins, end: ends } = target.position;
	// The backslash of a pipe in a table cell belongs to the table, so a node that starts there starts at the pipe.
	const isInCell = [target, ...site.ancestry].some(({ type }) => type === "tableCell");
	const start = begins.offset - (isInCell && source.startsWith("\\|", begins.offset - 1) ? 1 : 0);
	const writings = renderings.flatMap((content) =>
		windows.flatMap((finder) =>
			finder.textFrom(ends.offset).map((end) => ({ finder, splice: { offset: start, length: end - start, content } })),
		),
	);
	// The first rendering is the plain one, with no pipe escaped for a cell.
	const asked = renderings[0] ?? "";
	let plain: { readonly windows: Windows; readonly splice: Splice } | undefined;
	for (const { finder, splice } of writings) {
		const window = finder.around(splice, spliced(source, splice));
		if (window === undefined) continue;
		if (inlineDamageOf(site, window, splice, asked) === undefined) return { splice };
		plain ??= { windows: finder, splice };
	}
	const window = plain?.windows.around(plain.splice, spliced(source, plain.splice), true);
	if (plain === undefined || window === undefined) return { refusal: NOT_IN_SOURCE };
	return { refusal: inlineDamageOf(site, window, plain.splice, asked) ?? MISREAD };
};
