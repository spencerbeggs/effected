/**
 * Normalizes markdown markers and replaces a single node, as byte-minimal
 * edits that leave the rest of the source untouched.
 *
 * @example
 * ```ts
 * import { MarkdownDocument, MarkdownFormat } from "@effected/markdown";
 * import { Effect } from "effect";
 *
 * const options = MarkdownFormat.FormatOptions.make({ bulletChar: "-", headingStyle: "atx" });
 * const normalized = MarkdownFormat.formatToString("* a\n* b\n\nSetext\n======\n", undefined, options);
 * // => "- a\n- b\n\n# Setext\n"
 *
 * const program = Effect.gen(function* () {
 *   const doc = yield* MarkdownDocument.parse("# Title\n\nHello world\n");
 *   const paragraph = doc.root.children[1];
 *   if (paragraph === undefined) return doc.source;
 *   return yield* MarkdownFormat.modifyToString(doc, paragraph, "Goodbye");
 *   // => "# Title\n\nGoodbye\n"
 * });
 * ```
 *
 * @remarks
 * What a line of markdown means depends on the lines beside it, so both
 * operations look at the blocks around the one they rewrite. A formatted
 * document parses to the same blocks with the same content. A modified one
 * keeps every block but the replaced one.
 *
 * `format`/`formatToString` are pure and total: input that trips a parse
 * hardening guard yields no edits, and a marker with no safe other spelling
 * stays as it is written.
 * `modify`/`modifyToString` carry a real error channel
 * ({@link MarkdownFormat.MarkdownModificationError}) and refuse a replacement
 * that cannot be written in the target's place.
 *
 * @packageDocumentation
 */

// The formatting/modification concept: non-mutating text splices
// (MarkdownEdit) that normalize concrete-syntax markers or surgically replace
// one node, both computed against the original source so everything outside
// the spliced spans survives byte-for-byte — the offset-splice editing model
// chosen over a lossless CST.
//
// Both hold one rule: the edited text parses to the blocks the document had,
// the rewritten one apart. A block's own text does not decide that, because
// markdown gives a line its meaning from the lines around it.
//
// `format` stays linear, so it does not parse the document again. Each marker
// has its hazards written out as a check on the lines and siblings beside it,
// and a heading or a paragraph's emphasis is read again on its own. A heading
// that a neighbour would take in is set apart with a blank line. Every other
// hazard leaves the marker as it is written: a `-` break that underlines a
// paragraph or opens or closes frontmatter, bullets that run together into a
// break or join two sibling lists, emphasis whose new marker pairs with another
// one, a backtick fence whose info string holds a backtick, a heading whose
// text is another block on a line of its own.
//
// `modify` is one edit, so it can afford to ask the parser: `blockFrame.ts`
// tries the places and spellings a replacement can have and keeps the first
// that leaves the other blocks alone. A replacement is a node fragment or plain
// text, both rendered through the canonical stringifier. Raw markdown is
// deliberately not offered; it would delegate the structure-escape problem to
// the caller. Target scope: flow nodes, phrasing nodes and table cells;
// container-slot nodes (list items, table rows, the root, frontmatter) refuse
// with a typed error, as does any multi-line replacement whose target sits
// inside a container whose continuation lines carry a prefix the splice cannot
// reproduce.

import * as SourceEdit from "@effected/source/SourceEdit";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { Splice } from "./internal/blockFrame.js";
import { INLINE_HOSTS, placeBlock, placeInline } from "./internal/blockFrame.js";
import type { BlockPassResult } from "./internal/blockParser.js";
import { scanRawFence } from "./internal/blocks/frontmatter.js";
import { parseOptionsOfDocument } from "./internal/documentDialect.js";
import type { MarkerChange } from "./internal/emphasisMarkers.js";
import { safeMarkerChanges } from "./internal/emphasisMarkers.js";
import {
	columnAt,
	containerPrefixAt,
	contentColumnOf,
	lineEndOf,
	lineEndingOf,
	lineStartOf,
} from "./internal/lines.js";
import type { Emphasis, FlowContent, Heading, MarkdownNode, PhrasingContent, Strong } from "./internal/node.js";
import {
	BulletChar,
	Code,
	EmphasisChar,
	FenceChar,
	HeadingStyle,
	List,
	Paragraph,
	Root,
	Text,
	ThematicBreak,
	ThematicBreakChar,
} from "./internal/node.js";
import { dialectOf, parsePassResult } from "./internal/parsePass.js";
import { CODE_INDENT, contentStart as documentStart } from "./internal/preprocess.js";
import { escapeCellPipes } from "./internal/stringify.js";
import * as Markdown from "./Markdown.js";
import type * as MarkdownDocument from "./MarkdownDocument.js";
import * as MarkdownEdit from "./MarkdownEdit.js";

/**
 * A range accepted at the `format`/`formatToString` call sites: either a
 * {@link MarkdownEdit.Range} instance or a plain `{ offset, length }` literal (the
 * two are structurally interchangeable — only `offset`/`length` are read).
 *
 * @public
 */
export type RangeLike = MarkdownEdit.Range | { readonly offset: number; readonly length: number };

/**
 * The two ways CommonMark spells a code block: `fenced` (a backtick or tilde
 * fence) and `indented` (four-space indentation).
 *
 * @remarks
 * A formatting target for {@link MarkdownFormat.FormatOptions}, not a node
 * fidelity field: on a {@link MarkdownNode.Code} node the two spellings are told apart by
 * the presence or absence of `fenceChar`/`fenceLength`, and a language-less
 * node with neither serializes as an **indented** block by default.
 *
 * @public
 */
export const CodeBlockStyle = Schema.Literals(["fenced", "indented"]);

/**
 * The union of all code-block-style string literals.
 *
 * @public
 */
export type CodeBlockStyle = typeof CodeBlockStyle.Type;

/**
 * Options controlling formatting: which concrete-syntax markers to normalize,
 * plus the parse knobs (`dialect`, `frontmatter`, `bom`) the formatter parses
 * the source with (same defaults as `Markdown.parse`). Every marker option is
 * optional and independent; an absent option normalizes nothing.
 *
 * Scope is marker normalization only — heading style, bullet
 * character, emphasis/strong marker, fence character, thematic-break
 * character, code-block style. Content is never rewritten, rewrapped or
 * reflowed.
 *
 * @remarks
 * `codeBlockStyle` is the opt-in that converts between the two code-block
 * spellings for **language-less** blocks (a block with a `lang` has no
 * indented spelling and is never touched). It exists because the default
 * surprises: absent this option, a language-less code block keeps its
 * spelling — and a language-less {@link MarkdownNode.Code} node with no explicit
 * `fenceChar` **serializes as an indented block** through
 * `Markdown.stringify`. `"fenced"` rewrites indented blocks to fences (the
 * fence character follows `fenceChar` when also set, backtick otherwise);
 * `"indented"` rewrites language-less fences to indented form where provably
 * safe. Both directions apply to root-level, flush-left blocks only,
 * and the `"indented"` direction additionally skips blocks whose indented
 * spelling would lazily continue a paragraph, be absorbed into a preceding
 * list or footnote definition, merge with an adjacent code block, or fail
 * representability (empty, or blank first/last lines).
 *
 * A marker keeps its spelling where the requested one would change the
 * document: `- ***` keeps its break under `thematicBreakChar: "-"`, because
 * `- ---` is one thematic break and no list. A heading made setext directly
 * under a paragraph, list, quote, footnote or table gets a blank line in front.
 *
 * `bom` is `Markdown.ParseOptions.bom`: `"skip"` formats a source that opens
 * with a byte order mark as its markless twin (a mark-led `Title\n===` is a
 * heading to normalize, not a paragraph). The mark belongs to no node, so no
 * edit ever covers it and the formatted text keeps it.
 *
 * @public
 */
export class FormatOptions extends Schema.Class<FormatOptions>("MarkdownFormattingOptions")({
	dialect: Schema.optionalKey(Markdown.Dialect),
	frontmatter: Schema.optionalKey(Schema.Boolean),
	bom: Schema.optionalKey(Schema.Literals(["keep", "skip"])),
	headingStyle: Schema.optionalKey(HeadingStyle),
	bulletChar: Schema.optionalKey(BulletChar),
	emphasisChar: Schema.optionalKey(EmphasisChar),
	fenceChar: Schema.optionalKey(FenceChar),
	thematicBreakChar: Schema.optionalKey(ThematicBreakChar),
	codeBlockStyle: Schema.optionalKey(CodeBlockStyle),
}) {}

/**
 * Error codes `MarkdownFormat.modify` can fail with.
 *
 * @public
 */
export const ModificationErrorCode = Schema.Literals([
	"NodeNotInDocument",
	"UnsupportedTarget",
	"FragmentCategoryMismatch",
	"FragmentUnrenderable",
]);

/**
 * The union of all modification-error code string literals.
 *
 * @public
 */
export type ModificationErrorCode = typeof ModificationErrorCode.Type;

/**
 * Raised when `MarkdownFormat.modify` cannot perform the requested
 * replacement: the target node is not in the document (`NodeNotInDocument`),
 * the target kind or splice context is outside the supported scope, or the
 * replacement cannot stand there without changing another block
 * (`UnsupportedTarget`), the fragment's content category does not fit the
 * target's slot (`FragmentCategoryMismatch`), or the fragment trips the
 * stringifier's hardening guard (`FragmentUnrenderable`). Carries the typed
 * `code` plus the target's `offset`/`length` where known — never a collapsed
 * reason string alone.
 *
 * @public
 */
export class MarkdownModificationError extends Schema.TaggedError<MarkdownModificationError>()(
	"MarkdownModificationError",
	{
		code: ModificationErrorCode,
		detail: Schema.String,
		offset: Schema.Number,
		length: Schema.Number,
	},
) {
	override get message(): string {
		return `Markdown modification failed: ${this.code} ${this.detail}`;
	}
}

// ── Internal: tree walking ──────────────────────────────────────────────────

interface WithChildren {
	readonly children?: ReadonlyArray<MarkdownNode>;
}

const childrenOf = (node: MarkdownNode): ReadonlyArray<MarkdownNode> => (node as WithChildren).children ?? [];

const spanOf = (node: MarkdownNode): { readonly start: number; readonly end: number } => ({
	start: node.position.start.offset,
	end: node.position.end.offset,
});

// ── Internal: format guards ─────────────────────────────────────────────────

const ALPHANUMERIC = /[\p{L}\p{N}]/u;

/** True when the `\n`-ended line before the one containing `offset` is blank or absent. */
const previousLineBlank = (source: string, offset: number): boolean => {
	const lineStart = lineStartOf(source, offset);
	if (lineStart === 0 || source[lineStart - 1] === "\r") return true;
	const previousEnd = lineStart - (source[lineStart - 2] === "\r" ? 2 : 1);
	return BLANK_LINE.test(source.slice(lineStartOf(source, previousEnd), previousEnd));
};

/** A line that is empty or holds only spaces and tabs. */
const BLANK_LINE = /^[ \t]*$/;

/** Content that cannot stand as a setext heading's text line. */
const SETEXT_CONTENT_HAZARD = /^(?:[-+*>#=]|\d{1,9}[.)](?:\s|$)|`{3}|~{3}|\s)/;

/** The longest run of `char` anywhere in `value`. */
const longestRun = (value: string, char: string): number => {
	let longest = 0;
	let current = 0;
	for (const ch of value) {
		current = ch === char ? current + 1 : 0;
		if (current > longest) {
			longest = current;
		}
	}
	return longest;
};

const isUnorderedList = (node: MarkdownNode): node is List => node.type === "list" && (node as List).ordered !== true;

/** True when only blank text separates the two spans. */
const adjacentSpans = (source: string, endOfFirst: number, startOfSecond: number): boolean => {
	for (let i = endOfFirst; i < startOfSecond; i++) {
		const code = source.charCodeAt(i);
		if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
			return false;
		}
	}
	return true;
};

/** Whether both are bullet lists with only blank text between them: one bullet for both would make one list. */
const areAdjacentLists = (source: string, first: MarkdownNode | undefined, second: MarkdownNode | undefined): boolean =>
	first !== undefined &&
	second !== undefined &&
	isUnorderedList(first) &&
	isUnorderedList(second) &&
	adjacentSpans(source, spanOf(first).end, spanOf(second).start);

// ── Internal: format edit collection ────────────────────────────────────────

/** One `format` call: the document as it was read, what was asked for, and the edits so far. */
interface Formatting {
	readonly source: string;
	readonly pass: BlockPassResult;
	readonly options: FormatOptions;
	readonly parseOptions: Markdown.ParseOptions;
	readonly inRange: (node: MarkdownNode) => boolean;
	/** The line that would close a frontmatter block the source opens and never closes. */
	readonly unclosedFence: string | undefined;
	/** The emphasis to rewrite, by the block that holds it. */
	readonly markers: ReadonlyMap<MarkdownNode, ReadonlyArray<MarkerChange>>;
	readonly edits: Array<Splice>;
}

/** Record a splice; one that changes nothing is dropped, which keeps `format` idempotent. */
const emit = ({ source, edits }: Formatting, offset: number, length: number, content: string): void => {
	if (source.slice(offset, offset + length) !== content) edits.push({ offset, length, content });
};

/** Whether `content` has a line that would close the frontmatter fence the source opens. */
const closesFrontmatter = ({ unclosedFence }: Formatting, content: string): boolean =>
	unclosedFence !== undefined && content.split("\n").includes(unclosedFence);

const BREAK_LENGTH = 3;

/** Whether a line of text put where `node` starts would be read together with the last line of `previous`. */
const isDirectlyUnder = (node: MarkdownNode, previous: MarkdownNode | undefined): previous is MarkdownNode =>
	previous !== undefined && previous.position.end.line === node.position.start.line - 1;

/** Whether `node` is a thematic break that may change to `target`, the bullets in front of it aside. */
const isConvertibleBreak = (
	format: Formatting,
	node: ThematicBreak,
	previous: MarkdownNode | undefined,
	target: ThematicBreakChar,
): boolean => {
	const { source } = format;
	const { start, end } = spanOf(node);
	if ((node.markerChar ?? "*") === target || !format.inRange(node)) return false;
	if (target !== "-") return true;
	// A run of `-` under a paragraph makes a heading of it.
	if (!previousLineBlank(source, start)) return false;
	if (previous?.type === "paragraph" && isDirectlyUnder(node, previous)) return false;
	const line = source.slice(lineStartOf(source, start), start) + target.repeat(BREAK_LENGTH);
	return !(lineEndOf(source, end) === end && closesFrontmatter(format, line));
};

/** Whether the document's first block is a thematic break at `offset`, inside the range. */
const isBreakAt = (root: Root, offset: number, inRange: (node: MarkdownNode) => boolean): boolean => {
	const first = root.children[0];
	return first?.type === "thematicBreak" && spanOf(first).start === offset && inRange(first);
};

/** What stands at the end of a line that holds nothing but bullets, and maybe a thematic break. */
interface MarkerLine {
	/** The lists the bullets belong to, outermost first: the last one before a break, or the last three. */
	readonly lists: ReadonlyArray<List>;
	readonly thematicBreak?: ThematicBreak;
}

/**
 * The lines that are bullets only, or bullets and a thematic break. `- ***` is a break in a list item, and it is one
 * break and no list once the bullet and the break have one character.
 */
const markerLinesOf = (root: Root): ReadonlyArray<MarkerLine> => {
	const lines: Array<MarkerLine> = [];
	const lineOf = (node: MarkdownNode): number => node.position.start.line;
	// `bullets`: the lists whose bullets stand directly in front of `node`, on its line.
	const visit = (node: MarkdownNode, bullets: ReadonlyArray<List>): void => {
		const last = bullets[bullets.length - 1];
		if (node.type === "thematicBreak" && last !== undefined) lines.push({ lists: [last], thematicBreak: node });
		if (node.type === "list") {
			for (const [index, item] of node.children.entries()) {
				const own = isUnorderedList(node) ? [...(index === 0 ? bullets : []), node].slice(-BREAK_LENGTH) : [];
				const first = item.children[0];
				const isBare = first === undefined || lineOf(first) !== lineOf(item);
				if (isBare && own.length === BREAK_LENGTH) lines.push({ lists: own });
				for (const child of item.children) visit(child, child === first && !isBare ? own : []);
			}
			return;
		}
		if (node.type === "root" || node.type === "blockquote" || node.type === "footnoteDefinition") {
			for (const child of node.children) visit(child as MarkdownNode, []);
		}
	};
	visit(root, []);
	return lines;
};

/** The bullet lists and thematic breaks to rewrite, chosen together because they share lines. */
const chooseMarkers = (format: Formatting): ReadonlySet<MarkdownNode> => {
	const { source, options, pass } = format;
	const { bulletChar, thematicBreakChar } = options;
	const chosen = new Set<MarkdownNode>();
	const visit = (node: MarkdownNode, siblings: ReadonlyArray<MarkdownNode>, index: number): void => {
		if (node.type === "thematicBreak" && thematicBreakChar !== undefined) {
			if (isConvertibleBreak(format, node, siblings[index - 1], thematicBreakChar)) chosen.add(node);
		} else if (bulletChar !== undefined && isUnorderedList(node) && (node.bulletChar ?? "-") !== bulletChar) {
			const joins =
				areAdjacentLists(source, siblings[index - 1], node) || areAdjacentLists(source, node, siblings[index + 1]);
			if (!joins && format.inRange(node)) chosen.add(node);
		}
		if (INLINE_HOSTS.has(node.type)) return;
		const children = childrenOf(node);
		for (const [at, child] of children.entries()) visit(child, children, at);
	};
	visit(pass.root, [], 0);

	const charOf = (node: List | ThematicBreak): string | undefined =>
		node.type === "list"
			? chosen.has(node)
				? bulletChar
				: (node.bulletChar ?? "-")
			: chosen.has(node)
				? thematicBreakChar
				: (node.markerChar ?? "*");
	const isBreak = ({ lists, thematicBreak }: MarkerLine): boolean => {
		const chars = [...lists, ...(thematicBreak === undefined ? [] : [thematicBreak])].map(charOf);
		return chars[0] !== "+" && chars.every((char) => char === chars[0]);
	};
	// A list is kept back only where no break on the line can be, and then the breaks are judged beside the final bullets.
	const lines = markerLinesOf(pass.root);
	const canKeepBreak = ({ thematicBreak }: MarkerLine): boolean =>
		thematicBreak !== undefined && chosen.has(thematicBreak);
	for (const line of lines) {
		const last = line.lists.findLast((list) => chosen.has(list));
		if (last !== undefined && !canKeepBreak(line) && isBreak(line)) chosen.delete(last);
	}
	for (const line of lines) {
		if (line.thematicBreak !== undefined && canKeepBreak(line) && isBreak(line)) chosen.delete(line.thematicBreak);
	}
	return chosen;
};

/** The content of `heading` in the source, with the emphasis markers that are to change already changed. */
const headingContent = (format: Formatting, heading: Heading): string => {
	const { source, options, markers } = format;
	const first = heading.children[0];
	const last = heading.children[heading.children.length - 1];
	if (first === undefined || last === undefined) return "";
	const from = first.position.start.offset;
	const edits = (markers.get(heading) ?? []).flatMap(({ open, close, width }) =>
		[open, close].map((offset) => ({
			offset: offset - from,
			length: width,
			content: (options.emphasisChar ?? "*").repeat(width),
		})),
	);
	return SourceEdit.applyAll(source.slice(from, last.position.end.offset), edits, "MarkdownFormat.format");
};

/** The heading `source` ends in, when it is a root-level block that starts at `offset`. */
const lastHeadingAt = (source: string, offset: number, options: Markdown.ParseOptions): Heading | undefined => {
	const parsed = Markdown.parseResult(source, Markdown.ParseOptions.make({ dialect: dialectOf(options) }));
	const last = Result.isSuccess(parsed) ? parsed.success.children.at(-1) : undefined;
	return last?.type === "heading" && last.position.start.offset === offset ? last : undefined;
};

/** The block whose last line a line of text directly under `node` would continue, if any. */
const openBlockOf = (node: MarkdownNode): MarkdownNode | undefined => {
	let last: MarkdownNode | undefined = node;
	while (last !== undefined && NESTING_TYPES.has(last.type)) last = childrenOf(last).at(-1);
	if (last === undefined) return undefined;
	// A table takes the line as a row, but only where the line is inside the table's container.
	const isOpen = last.type === "paragraph" || last.type === "definition" || (last.type === "table" && last === node);
	return isOpen ? last : undefined;
};

/** Rewrite an atx heading as a setext one; returns whether it did. */
const formatAsSetext = (format: Formatting, node: Heading, previous: MarkdownNode | undefined): boolean => {
	const { source, parseOptions } = format;
	const { start, end } = spanOf(node);
	const content = headingContent(format, node);
	if (node.depth > 2 || content.length === 0 || SETEXT_CONTENT_HAZARD.test(content)) return false;
	// The heading must open its line. The offset just past a leading byte
	// order mark is the first line's start too: a node only sits there when
	// the parse skipped the mark (`bom: "skip"`); kept, the mark is text.
	if (start !== 0 && start !== documentStart(source, true) && source.charCodeAt(start - 1) !== 0x0a) return false;
	const char = node.depth === 1 ? "=" : "-";
	let underline = char.repeat(Math.max(3, content.length));
	if (closesFrontmatter(format, underline)) underline += char;
	const written = `${content}\n${underline}`;
	const isWritten = (before: string): boolean =>
		lastHeadingAt(before + written, before.length, parseOptions)?.depth === node.depth;

	const open = previous === undefined ? undefined : openBlockOf(previous);
	const continues = open !== undefined && isDirectlyUnder(node, open);
	// Text under a definition starts a new block, unless it reads as the definition's title.
	if (continues && open === previous && open.type === "definition") {
		if (isWritten(source.slice(open.position.start.offset, start))) {
			emit(format, start, end - start, written);
			return true;
		}
	}
	if (!isWritten("")) return false;
	emit(format, start, end - start, (continues ? lineEndingOf(source) : "") + written);
	return true;
};

/**
 * Whether the line `offset` is on stands inside all of `ancestors` there, less than four columns in. `false` also
 * where the columns do not tell: a block quote can sit at another column on every line.
 */
const standsInside = (source: string, offset: number, ancestors: ReadonlyArray<MarkdownNode>): boolean => {
	const prefix = source.slice(lineStartOf(source, offset), offset);
	const quotes = ancestors.filter(({ type }) => type === "blockquote").length;
	const item = ancestors.findLast(({ type }) => type === "listItem");
	const isPlain = !ancestors.some(({ type }) => type === "footnoteDefinition") && !(quotes > 0 && item !== undefined);
	if (!isPlain || !/^[ \t>]*$/.test(prefix) || prefix.split(">").length - 1 !== quotes) return false;
	const column = columnAt(source, offset);
	if (item !== undefined) {
		const inside = column - contentColumnOf(source, item);
		return inside >= 0 && inside < CODE_INDENT;
	}
	// One column after a block quote marker belongs to the marker.
	const container = quotes === 0 ? 0 : columnAt(source, offset - prefix.length + prefix.lastIndexOf(">") + 1) + 1;
	return column - container < CODE_INDENT;
};

/** Rewrite a setext heading as an atx one; returns whether it did. */
const formatAsAtx = (
	format: Formatting,
	node: Heading,
	previous: MarkdownNode | undefined,
	ancestors: ReadonlyArray<MarkdownNode>,
): boolean => {
	const { source } = format;
	const { start, end } = spanOf(node);
	const content = headingContent(format, node);
	// A run of `#` at the end would close the heading instead of being its text.
	if (/(?:^|[ \t])#+$/.test(content)) return false;
	const written = `${"#".repeat(node.depth)} ${content}`;
	let from = start;
	let prefix = "";
	// Only under a definition is a heading's first line the continuation of a paragraph. There it can be indented like
	// code, or stand outside the heading's container. The underline can do neither, so its line shows what goes in front.
	if (previous?.type === "definition" && isDirectlyUnder(node, previous) && !standsInside(source, start, ancestors)) {
		from = lineStartOf(source, start);
		prefix = containerPrefixAt(source, end);
	}
	emit(format, from, end - from, prefix + written);
	return true;
};

/** Convert a heading toward `target`; returns whether it did, with its emphasis markers included. */
const formatHeading = (
	format: Formatting,
	node: Heading,
	previous: MarkdownNode | undefined,
	ancestors: ReadonlyArray<MarkdownNode>,
	target: HeadingStyle,
): boolean => {
	if ((node.headingStyle ?? "atx") === target || node.children.length === 0 || !format.inRange(node)) return false;
	if (/[\r\n]/.test(headingContent(format, node))) return false;
	return target === "atx" ? formatAsAtx(format, node, previous, ancestors) : formatAsSetext(format, node, previous);
};

const isEmphasisLike = (node: MarkdownNode): node is Emphasis | Strong =>
	node.type === "emphasis" || node.type === "strong";

/** The marker change for one emphasis node, or `undefined` when its own surroundings already rule it out. */
const markerChangeOf = (
	source: string,
	node: Emphasis | Strong,
	siblings: ReadonlyArray<MarkdownNode>,
	index: number,
	target: EmphasisChar,
): MarkerChange | undefined => {
	if ((node.markerChar ?? "*") === target) return undefined;
	const width = node.type === "strong" ? 2 : 1;
	const { start, end } = spanOf(node);
	if (
		target === "_" &&
		((start > 0 && ALPHANUMERIC.test(source[start - 1])) || (end < source.length && ALPHANUMERIC.test(source[end])))
	) {
		return undefined;
	}
	for (const child of node.children) {
		if (!isEmphasisLike(child)) continue;
		const span = spanOf(child);
		if (span.start === start + width || span.end === end - width) return undefined;
	}
	const previous = siblings[index - 1];
	const next = siblings[index + 1];
	if (previous !== undefined && isEmphasisLike(previous) && spanOf(previous).end === start) return undefined;
	if (next !== undefined && isEmphasisLike(next) && spanOf(next).start === end) return undefined;
	return { node, width, open: start, close: end - width };
};

/** The emphasis to rewrite in every block of the document, each block's judged together. */
const chooseEmphasis = (
	source: string,
	pass: BlockPassResult,
	options: Markdown.ParseOptions,
	target: EmphasisChar,
	inRange: (node: MarkdownNode) => boolean,
): ReadonlyMap<MarkdownNode, ReadonlyArray<MarkerChange>> => {
	const chosen = new Map<MarkdownNode, ReadonlyArray<MarkerChange>>();
	for (const leaf of pass.rawInlines) {
		const changes: Array<MarkerChange> = [];
		const visit = (siblings: ReadonlyArray<MarkdownNode>): void => {
			for (const [index, node] of siblings.entries()) {
				// The text of a reference written `[label]` or `[label][]` is its label.
				if (node.type === "linkReference" && node.referenceType !== "full") continue;
				if (isEmphasisLike(node) && inRange(node)) {
					const change = markerChangeOf(source, node, siblings, index, target);
					if (change !== undefined) changes.push(change);
				}
				visit(childrenOf(node));
			}
		};
		visit(leaf.parent.children);
		const safe = safeMarkerChanges(source, leaf, changes, target, pass, dialectOf(options));
		if (safe.length > 0) chosen.set(leaf.parent, safe);
	}
	return chosen;
};

/** Whether a fenced block has a closing fence, which its last line only looks like when it is indented as code is. */
const isFenceClosed = ({ position, value }: Code): boolean =>
	position.end.line - position.start.line === value.split("\n").length;

const formatFence = (format: Formatting, node: Code, target: FenceChar): void => {
	const { source } = format;
	const fidelity = node.fenceChar;
	if (fidelity === undefined || fidelity === target) {
		return;
	}
	if (target === "`" && `${node.lang ?? ""}${node.meta ?? ""}`.includes("`")) {
		return;
	}
	const { start, end } = spanOf(node);
	let openLength = 0;
	while (start + openLength < end && source[start + openLength] === fidelity) {
		openLength++;
	}
	if (openLength === 0) {
		return;
	}
	const newLength = Math.max(3, openLength, longestRun(node.value, target) + 1);
	emit(format, start, openLength, target.repeat(newLength));
	if (!isFenceClosed(node)) return;
	let closeLength = 0;
	while (end - closeLength > start + openLength && source[end - closeLength - 1] === fidelity) {
		closeLength++;
	}
	emit(format, end - closeLength, closeLength, target.repeat(newLength));
};

/** Whether a sibling is a code block with no info string (either spelling). */
const isLanguagelessCode = (node: MarkdownNode): boolean =>
	node.type === "code" && (node as Code).lang === undefined && (node as Code).meta === undefined;

/**
 * Convert a language-less code block toward the requested style. Returns
 * whether a whole-block conversion edit was emitted, so the caller can keep
 * `formatFence` off a span this conversion already rewrote.
 *
 * Both directions are whole-block rewrites, so both are restricted to
 * root-level, flush-left blocks — a container's continuation-line prefix
 * (`> `, list indentation) is not reproducible by a single splice. The
 * indented direction carries the re-parse hazards an indented block is
 * subject to and skips each one: it cannot follow a non-blank line (lazy
 * paragraph continuation), a list or footnote definition absorbs it as item
 * continuation, an adjacent language-less code block would merge with it
 * across the blank line, and an empty value or one with blank first/last
 * lines (or interior whitespace-only lines, which blankness would erase) has
 * no indented spelling at all.
 */
const formatCodeBlockStyle = (
	format: Formatting,
	node: Code,
	parent: MarkdownNode | undefined,
	siblings: ReadonlyArray<MarkdownNode>,
	index: number,
	target: CodeBlockStyle,
	fenceChar: FenceChar | undefined,
): boolean => {
	const { source } = format;
	if (node.lang !== undefined || node.meta !== undefined) {
		return false;
	}
	if (parent === undefined || parent.type !== "root") {
		return false;
	}
	const { start, end } = spanOf(node);
	if (start !== 0 && source[start - 1] !== "\n") {
		return false;
	}
	const value = node.value.endsWith("\n") ? node.value.slice(0, -1) : node.value;
	if (target === "fenced") {
		if (node.fenceChar !== undefined) {
			return false;
		}
		const char = fenceChar ?? "`";
		const fence = char.repeat(Math.max(3, longestRun(value, char) + 1));
		if (closesFrontmatter(format, value)) {
			return false;
		}
		emit(format, start, end - start, `${fence}\n${value}\n${fence}`);
		return true;
	}
	if (node.fenceChar === undefined) {
		return false;
	}
	const lines = value === "" ? [] : value.split("\n");
	if (lines.length === 0 || BLANK_LINE.test(lines[0]) || BLANK_LINE.test(lines[lines.length - 1])) {
		return false;
	}
	if (lines.some((line) => line !== "" && BLANK_LINE.test(line))) {
		return false;
	}
	if (!previousLineBlank(source, start)) {
		return false;
	}
	const previous = index > 0 ? siblings[index - 1] : undefined;
	const next = index + 1 < siblings.length ? siblings[index + 1] : undefined;
	if (previous !== undefined && (previous.type === "list" || previous.type === "footnoteDefinition")) {
		return false;
	}
	if ((previous !== undefined && isLanguagelessCode(previous)) || (next !== undefined && isLanguagelessCode(next))) {
		return false;
	}
	emit(format, start, end - start, lines.map((line) => (line === "" ? "" : `    ${line}`)).join("\n"));
	return true;
};

/** The edits, less the one that turns a break on the first line into the fence of a frontmatter block. */
const withoutNewFrontmatter = ({ source, options, edits }: Formatting, bodyStart: number): ReadonlyArray<Splice> => {
	const opening = edits.find(({ offset, content }) => offset === bodyStart && content === "---");
	if (options.frontmatter !== true || opening === undefined) return edits;
	const formatted = SourceEdit.applyAll(source, edits, "MarkdownFormat.format");
	return scanRawFence(formatted.slice(bodyStart)).state === "closed" ? edits.filter((edit) => edit !== opening) : edits;
};

// ── Internal: modify support ────────────────────────────────────────────────

const FLOW_TYPES: ReadonlySet<string> = new Set([
	"blockquote",
	"code",
	"definition",
	"footnoteDefinition",
	"heading",
	"html",
	"list",
	"paragraph",
	"table",
	"thematicBreak",
]);

const PHRASING_TYPES: ReadonlySet<string> = new Set([
	"break",
	"delete",
	"emphasis",
	"footnoteReference",
	"html",
	"image",
	"imageReference",
	"inlineCode",
	"link",
	"linkReference",
	"strong",
	"text",
]);

/** Parent types whose child slot holds flow content. */
const FLOW_PARENTS: ReadonlySet<string> = new Set(["root", "blockquote", "listItem", "footnoteDefinition"]);

/** Parent types whose child slot holds phrasing content. */
const PHRASING_PARENTS: ReadonlySet<string> = new Set([
	"paragraph",
	"heading",
	"emphasis",
	"strong",
	"delete",
	"link",
	"linkReference",
	"tableCell",
]);

/** Ancestor types whose continuation lines carry a prefix (or forbid newlines outright). */
const NO_MULTILINE_ANCESTORS: ReadonlySet<string> = new Set([
	"blockquote",
	"list",
	"listItem",
	"footnoteDefinition",
	"table",
	"tableRow",
	"tableCell",
	"heading",
]);

/** The block types that hold other blocks and let a paragraph inside them continue on an unindented line. */
const NESTING_TYPES: ReadonlySet<string> = new Set(["blockquote", "list", "listItem", "footnoteDefinition"]);

/** Find `target` by identity; returns its ancestor chain (nearest first) or undefined. */
const findAncestry = (root: Root, target: MarkdownNode): ReadonlyArray<MarkdownNode> | undefined => {
	const search = (node: MarkdownNode, trail: Array<MarkdownNode>): ReadonlyArray<MarkdownNode> | undefined => {
		if (node === target) {
			return trail;
		}
		for (const child of childrenOf(node)) {
			const found = search(child, [node, ...trail]);
			if (found !== undefined) {
				return found;
			}
		}
		return undefined;
	};
	return search(root, []);
};

/** The ways `document` can have been read: as it was parsed, or both dialects for one that was built or decoded. */
const readingsOf = (document: MarkdownDocument.MarkdownDocument): ReadonlyArray<Markdown.ParseOptions> => {
	const parsed = parseOptionsOfDocument(document);
	if (parsed !== undefined) return [parsed];
	const frontmatter = document.root.children[0]?.type === "frontmatter";
	const bom = document.bom === true ? "skip" : "keep";
	return Markdown.Dialect.literals.map((dialect) => Markdown.ParseOptions.make({ dialect, frontmatter, bom }));
};

/** Other spellings of one block, for where a neighbour of the same kind would take its usual one over. */
const otherSpellings = (node: MarkdownNode): ReadonlyArray<string> => {
	const variants =
		node.type === "list"
			? node.ordered === true
				? ([".", ")"] as const).map((delimiter) => List.make({ ...node, delimiter }))
				: BulletChar.literals.map((bulletChar) => List.make({ ...node, bulletChar }))
			: node.type === "code" && node.fenceChar === undefined
				? [Code.make({ ...node, fenceChar: "`" })]
				: node.type === "thematicBreak"
					? ThematicBreakChar.literals.map((markerChar) => ThematicBreak.make({ ...node, markerChar }))
					: [];
	return variants.flatMap((variant) => {
		const rendered = Markdown.stringifyResult(variant);
		return Result.isSuccess(rendered) ? [rendered.success.replace(/\n+$/, "")] : [];
	});
};

// ── Facade ──────────────────────────────────────────────────────────────────

/**
 * Compute marker-normalization edits per the requested
 * {@link MarkdownFormat.FormatOptions}: heading style, bullet character,
 * emphasis/strong marker, fence character, thematic-break character and
 * code-block style, each only where the node's concrete syntax differs
 * from the target. The formatted text parses to the same blocks with the
 * same content, read with the same options; a marker whose other spelling
 * would change that stays as it is written. `range` restricts edits to the nodes intersecting it (the
 * owning-node intersection posture, matching toml). Non-mutating — apply
 * with `MarkdownEdit.applyAll` (or use
 * {@link MarkdownFormat.formatToString}).
 *
 * Note the code-block default: absent `codeBlockStyle`, a language-less
 * code block keeps whichever spelling it has — `fenceChar` alone
 * normalizes existing fences and deliberately leaves indented blocks
 * indented.
 *
 * @param text - The markdown source to format.
 * @param range - Optional sub-range; only edits whose node intersects it are
 *   returned.
 * @param options - Optional {@link MarkdownFormat.FormatOptions}; an absent
 *   marker option normalizes nothing.
 * @returns The edits that normalize the requested markers; apply them with
 *   `MarkdownEdit.applyAll`. Empty when the input trips a parse hardening
 *   guard.
 *
 * @public
 */
export function format(
	text: string,
	range?: RangeLike,
	options?: FormatOptions,
): ReadonlyArray<MarkdownEdit.MarkdownEdit> {
	const parseOptions = Markdown.ParseOptions.make({
		...(options?.dialect !== undefined ? { dialect: options.dialect } : {}),
		...(options?.frontmatter !== undefined ? { frontmatter: options.frontmatter } : {}),
		...(options?.bom !== undefined ? { bom: options.bom } : {}),
	});
	const parsed = parsePassResult(text, parseOptions);
	if (options === undefined || Result.isFailure(parsed)) {
		return [];
	}
	const pass = parsed.success;
	const inRange = (node: MarkdownNode): boolean => {
		if (range === undefined) return true;
		const { start, end } = spanOf(node);
		return Math.max(start, range.offset) <= Math.min(end, range.offset + range.length);
	};
	const { headingStyle, emphasisChar, fenceChar, thematicBreakChar, codeBlockStyle } = options;
	const bodyStart = documentStart(text, options.bom === "skip");
	// A break on the first line that changes to another character opens no block any more.
	const opens = !(
		thematicBreakChar !== undefined &&
		thematicBreakChar !== "-" &&
		isBreakAt(pass.root, bodyStart, inRange)
	);
	const fence = options.frontmatter === true && opens ? scanRawFence(text.slice(bodyStart)) : undefined;
	const formatting: Formatting = {
		source: text,
		pass,
		options,
		parseOptions,
		inRange,
		unclosedFence: fence?.state === "unclosed" ? (fence.format === "toml" ? "+++" : "---") : undefined,
		markers: emphasisChar === undefined ? new Map() : chooseEmphasis(text, pass, parseOptions, emphasisChar, inRange),
		edits: [],
	};
	const chosen = chooseMarkers(formatting);
	const visit = (
		node: MarkdownNode,
		ancestors: ReadonlyArray<MarkdownNode>,
		siblings: ReadonlyArray<MarkdownNode>,
		index: number,
	): void => {
		const { start, end } = spanOf(node);
		if (node.type === "thematicBreak" && thematicBreakChar !== undefined && chosen.has(node)) {
			emit(formatting, start, end - start, thematicBreakChar.repeat(BREAK_LENGTH));
		}
		if (node.type === "list" && options.bulletChar !== undefined && chosen.has(node)) {
			for (const item of node.children) emit(formatting, item.position.start.offset, 1, options.bulletChar);
		}
		if (INLINE_HOSTS.has(node.type)) {
			const converted =
				headingStyle !== undefined &&
				node.type === "heading" &&
				formatHeading(formatting, node, siblings[index - 1], ancestors, headingStyle);
			// A converted heading is written whole, its emphasis included.
			if (converted || emphasisChar === undefined) return;
			for (const { open, close, width } of formatting.markers.get(node) ?? []) {
				emit(formatting, open, width, emphasisChar.repeat(width));
				emit(formatting, close, width, emphasisChar.repeat(width));
			}
			return;
		}
		if (node.type === "code" && inRange(node)) {
			// A style conversion rewrites the whole block; formatFence must
			// not also splice inside a span the conversion replaced.
			const converted =
				codeBlockStyle !== undefined &&
				formatCodeBlockStyle(formatting, node, ancestors.at(-1), siblings, index, codeBlockStyle, fenceChar);
			if (!converted && fenceChar !== undefined) formatFence(formatting, node, fenceChar);
		}
		const children = childrenOf(node);
		if (children.length === 0) return;
		const trail = [...ancestors, node];
		for (const [at, child] of children.entries()) visit(child, trail, children, at);
	};
	visit(pass.root, [], [], 0);
	return withoutNewFrontmatter(formatting, bodyStart).map((edit) => MarkdownEdit.MarkdownEdit.make(edit));
}

/**
 * Format `text` and apply the resulting edits in one step
 * (`MarkdownEdit.applyAll ∘ format`). Pure and total.
 *
 * @param text - The markdown source to format.
 * @param range - Optional sub-range; only edits whose node intersects it are
 *   applied.
 * @param options - Optional {@link MarkdownFormat.FormatOptions}.
 * @returns The formatted text.
 *
 * @public
 */
export function formatToString(text: string, range?: RangeLike, options?: FormatOptions): string {
	return MarkdownEdit.applyAll(text, format(text, range, options));
}

/**
 * Compute the edit that replaces `target` — a node from `document`'s own
 * tree, matched by identity — with `replacement`: a plain string (treated
 * as literal text and escaped; block-wrapped when the target is a flow
 * node) or a node fragment whose content category must fit the target's
 * slot (flow for flow targets, phrasing for phrasing targets and table
 * cells). Every replacement renders through the canonical stringifier.
 *
 * @remarks
 * Every block but the target stays the block it was, with the same text. Where
 * the replacement would run into a neighbour, the edit sets it apart: with a
 * blank line, with other indentation, or in another spelling (another bullet, a
 * fence for indented code). It can therefore cover the blank text around the
 * target. One thing does change: removing a block can leave the list item that
 * held it with a single block, and an item with one block is tight.
 *
 * `modify` refuses with `UnsupportedTarget`, and `detail` says which of these it
 * met:
 *
 * - The target is the root, frontmatter, a list item or a table row.
 * - The replacement has several lines and the target is inside a block quote, a
 *   list, a footnote definition, a table or a heading.
 * - Every way to write the replacement there would change another block, or the
 *   replacement would not be read as what it is. `detail` names the block and
 *   what would happen to it. Removing the only block between two lists with the
 *   same marker, or between two pieces of indented code, joins the two. A list
 *   of several lines, or one below another list, takes in indented code below
 *   it. A second block in a tight
 *   list item makes the list loose. A line that is text only because of the
 *   definition above it is a block of its own without it.
 * - A phrasing replacement would make the block around it another kind of block,
 *   or cost it text. A comment or a `<div>` at the start of a paragraph starts an
 *   HTML block whatever text follows it, and another tag does when it is alone on
 *   the line. A paragraph or heading whose text is removed gives way to the line
 *   below it. Replace the block itself in these cases.
 *
 * The lines around the target are parsed again for each way to write the
 * replacement, with the options `document` was parsed with. The size of the
 * document does not multiply that work, unless no line below the target stands
 * apart from it. In a document parsed for frontmatter that has none, the whole of
 * it is parsed each time.
 *
 * Three things are the caller's to know. Replacing or adding a link or footnote
 * definition changes what `[label]` means elsewhere in the document. Markers are
 * not compared, so a phrasing replacement can still pair with a marker beside it
 * in the same paragraph. And each edit is judged alone: to replace two
 * nodes, apply the first edit and parse again before the second.
 *
 * @param document - The parsed {@link MarkdownDocument.MarkdownDocument} the target belongs to.
 * @param target - The node to replace; it must be a node of
 *   `document.root`, matched by identity.
 * @param replacement - A plain string (literal text) or a node fragment of
 *   the target's content category.
 * @returns An `Effect` that succeeds with the edit to apply (via
 *   `MarkdownEdit.applyAll`), or fails with {@link MarkdownFormat.MarkdownModificationError}.
 *
 * @public
 */
export const modify = Effect.fn("effected.markdown.MarkdownFormat.modify")(function* (
	document: MarkdownDocument.MarkdownDocument,
	target: MarkdownNode,
	replacement: MarkdownNode | string,
) {
	const { start, end } = spanOf(target);
	const fail = (code: ModificationErrorCode, detail: string) =>
		new MarkdownModificationError({ code, detail, offset: start, length: end - start });
	const ancestry = findAncestry(document.root, target);
	if (ancestry === undefined) {
		return yield* fail("NodeNotInDocument", "the target node is not part of the document's tree");
	}
	const parent = ancestry[0];
	if (parent === undefined || target.type === "frontmatter") {
		return yield* fail("UnsupportedTarget", `a ${target.type} node cannot be replaced`);
	}
	let slot: "flow" | "phrasing" | "cell";
	if (target.type === "tableCell" && parent.type === "tableRow") {
		slot = "cell";
	} else if (FLOW_PARENTS.has(parent.type)) {
		slot = "flow";
	} else if (PHRASING_PARENTS.has(parent.type)) {
		slot = "phrasing";
	} else {
		return yield* fail("UnsupportedTarget", `a ${target.type} node inside a ${parent.type} cannot be replaced`);
	}
	let renderRoot: Root;
	if (typeof replacement === "string") {
		// Synthesized render scaffolding: `make` fills the zero-width
		// sentinel position, and the stringifier never reads it.
		const textNode = Text.make({ value: replacement });
		const paragraph = Paragraph.make({ children: [textNode] });
		renderRoot = Root.make({ children: [paragraph] });
	} else if (slot === "flow") {
		if (!FLOW_TYPES.has(replacement.type)) {
			return yield* fail(
				"FragmentCategoryMismatch",
				`a ${replacement.type} fragment does not fit a flow slot — pass flow content or a plain string`,
			);
		}
		renderRoot = Root.make({ children: [replacement as FlowContent] });
	} else {
		if (!PHRASING_TYPES.has(replacement.type)) {
			return yield* fail(
				"FragmentCategoryMismatch",
				`a ${replacement.type} fragment does not fit a phrasing slot — pass phrasing content or a plain string`,
			);
		}
		const paragraph = Paragraph.make({ children: [replacement as PhrasingContent] });
		renderRoot = Root.make({ children: [paragraph] });
	}
	const rendered = Markdown.stringifyResult(renderRoot);
	if (Result.isFailure(rendered)) {
		return yield* fail("FragmentUnrenderable", rendered.failure.message);
	}
	const content = rendered.success.replace(/\n+$/, "");
	const isInContainer = ancestry.some((ancestor) => NO_MULTILINE_ANCESTORS.has(ancestor.type));
	if (content.includes("\n") && isInContainer) {
		return yield* fail(
			"UnsupportedTarget",
			"a multi-line replacement cannot be spliced inside a container whose continuation lines carry a prefix",
		);
	}
	const site = { source: document.source, root: document.root, readings: readingsOf(document), target, ancestry };
	const placement =
		slot === "flow"
			? placeBlock(
					site,
					[
						content,
						...(typeof replacement === "string" ? [] : otherSpellings(replacement)).filter(
							(spelling) => !(isInContainer && spelling.includes("\n")),
						),
					],
					typeof replacement !== "string" && replacement.type === "list" && !content.includes("\n"),
				)
			: placeInline(site, [
					content,
					...(ancestry.concat(target).some(({ type }) => type === "tableCell") ? [escapeCellPipes(content)] : []),
				]);
	if ("refusal" in placement) {
		return yield* fail("UnsupportedTarget", `the replacement cannot be written there: ${placement.refusal}`);
	}
	return [MarkdownEdit.MarkdownEdit.make(placement.splice)] as ReadonlyArray<MarkdownEdit.MarkdownEdit>;
}, SpanSeal.seal);

/**
 * Modify `document` and apply the resulting edit in one step
 * (`MarkdownEdit.applyAll ∘ modify`).
 *
 * @param document - The parsed {@link MarkdownDocument.MarkdownDocument} the target belongs to.
 * @param target - The node to replace; it must be a node of
 *   `document.root`, matched by identity.
 * @param replacement - A plain string (literal text) or a node fragment of
 *   the target's content category.
 * @returns An `Effect` that succeeds with the modified source, or fails with
 *   {@link MarkdownFormat.MarkdownModificationError}.
 *
 * @public
 */
export const modifyToString = Effect.fn("effected.markdown.MarkdownFormat.modifyToString")(function* (
	document: MarkdownDocument.MarkdownDocument,
	target: MarkdownNode,
	replacement: MarkdownNode | string,
) {
	const edits = yield* modify(document, target, replacement);
	return MarkdownEdit.applyAll(document.source, edits);
}, SpanSeal.seal);
