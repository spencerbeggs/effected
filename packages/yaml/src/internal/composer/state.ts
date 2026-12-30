// Composer state, shared metadata types, and position/text utilities used
// across the composer seams. Imports nothing from the other composer modules
// so every seam can depend on it without cycles.

import type { CstNode } from "../cst.js";
import type { RawDiagnostic } from "../diagnostics.js";
import { Range } from "../edit.js";
import type { YamlMap, YamlNode, YamlSeq } from "../node.js";
import type { ParseOptionsInput } from "../options.js";
import { isBlank } from "../white-space.js";
import type { EscapedComment } from "./comments.js";

// ---------------------------------------------------------------------------
// Line/column computation
// ---------------------------------------------------------------------------

// Single-entry memo keyed on the text reference: composition issues one
// lineCol call per AST node against the same document string, so scanning
// from offset 0 on every call made composition O(nodes × length). The index
// is rebuilt only when a different text arrives.
let lineStartsText: string | undefined;
let lineStartsCache: ReadonlyArray<number> = [];

export function getLineStarts(text: string): ReadonlyArray<number> {
	if (lineStartsText === text) return lineStartsCache;
	const starts = [0];
	for (let i = 0; i < text.length; i++) {
		if (text[i] === "\n") starts.push(i + 1);
	}
	lineStartsText = text;
	lineStartsCache = starts;
	return starts;
}

/** Zero-based line of `offset`. */
export function lineAt(text: string, offset: number): number {
	const starts = getLineStarts(text);
	// Binary search for the greatest line start <= offset.
	let lo = 0;
	let hi = starts.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if ((starts[mid] as number) <= offset) {
			lo = mid;
		} else {
			hi = mid - 1;
		}
	}
	return lo;
}

// Single-entry memo: every entry of a flow collection asks about the line above
// it, and all the entries of one line ask about the same one.
let blankLine = { text: "", line: -1, blank: false };

/** True when `line` of `text` holds only spaces, tabs or a byte order mark opening the text. */
export function isBlankLine(text: string, line: number): boolean {
	if (blankLine.line !== line || blankLine.text !== text) {
		const starts = getLineStarts(text);
		const start = starts[line] as number;
		const from = start === 0 && text.startsWith("\uFEFF") ? 1 : start;
		blankLine = { text, line, blank: isBlank(text.slice(from, starts[line + 1])) };
	}
	return blankLine.blank;
}

/**
 * Zero-based line and column of `offset`. A byte-order mark at the line start
 * occupies no column, matching the lexer, so a
 * diagnostic's `character` behind a BOM equals the BOM-less document's.
 */
export function lineCol(text: string, offset: number): { line: number; column: number } {
	const pos = Math.min(Math.max(offset, 0), text.length);
	const line = lineAt(text, pos);
	const lineStart = getLineStarts(text)[line] as number;
	const bom = text[lineStart] === "\uFEFF" && pos > lineStart ? 1 : 0;
	return { line, column: pos - lineStart - bom };
}

/**
 * Returns true if offsetA and offsetB are on the same source line (no newline between them).
 */
export function sameLine(text: string, offsetA: number, offsetB: number): boolean {
	return lineAt(text, offsetA) === lineAt(text, offsetB);
}

/** True when there is content before `offset` on its line. A byte order mark that opens the text is none. */
export function hasNonWhitespaceBeforeOnLine(text: string, offset: number): boolean {
	for (let i = offset - 1; i >= 0; i--) {
		const ch = text[i];
		if (ch === "\n" || ch === "\r") return false;
		if (ch !== " " && ch !== "\t") return i > 0 || ch !== "\uFEFF";
	}
	return false; // start of string
}

/**
 * Returns the column of the first non-whitespace character on the line
 * containing the given offset. Used to compute the "effective" indent of a
 * line when properties (tag/anchor) precede the actual content scalar —
 * the indent is the leftmost column on the line, not the scalar's column.
 */
export function lineIndentColumn(text: string, offset: number): number {
	const lineStart = getLineStarts(text)[lineAt(text, offset)] as number;
	let i = lineStart;
	while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
	return i - lineStart;
}

/**
 * How far the text at `offset` is indented: its column, or on a line it opens
 * the spaces in front of it. A tab separates and never indents (YAML 1.2.2
 * production 63), so `a:` with a tab in front of the value below it holds no
 * value there.
 */
export function indentColumn(text: string, offset: number): number {
	const { column } = lineCol(text, offset);
	const lineStart = offset - column;
	// Only what stands right in front is read, so the entries of one line do not
	// each read its indentation.
	let i = offset;
	while (i > lineStart && (text[i - 1] === " " || text[i - 1] === "\t")) i--;
	if (i > lineStart) return column;
	while (i < offset && text[i] === " ") i++;
	return i - lineStart;
}

/** Report a `]` or a `}` that closes no collection. */
export function refuseStrayCloser(closer: CstNode, state: ComposerState): void {
	state.errors.push({
		code: "MalformedFlowCollection",
		message: `Unexpected flow indicator '${closer.source}': it closes no flow collection`,
		offset: closer.offset,
		length: closer.length,
	});
}

// ---------------------------------------------------------------------------
// Metadata for anchors/tags/comments attached to nodes
// ---------------------------------------------------------------------------

/**
 * Pending node properties. `tagRange` / `anchorRange` are the source spans of
 * the property tokens (`!!str`, `&a` including their sigils) and are set
 * together with `tag` / `anchor` by `setTag` / `setAnchor`, so a spread or
 * copy that carries one carries the other.
 */
export interface NodeMeta {
	anchor?: string;
	anchorRange?: Range;
	tag?: string;
	tagRange?: Range;
	comment?: string;
}

export function hasMeta(m: NodeMeta): boolean {
	return m.anchor !== undefined || m.tag !== undefined || m.comment !== undefined;
}

/** Record a tag property token (its source text and span) on `m`. */
export function setTag(m: NodeMeta, cst: CstNode): void {
	m.tag = cst.source;
	m.tagRange = new Range({ offset: cst.offset, length: cst.length });
}

/** Record an anchor property token (its name and the `&name` span) on `m`. */
export function setAnchor(m: NodeMeta, name: string, cst: CstNode): void {
	m.anchor = name;
	m.anchorRange = new Range({ offset: cst.offset, length: cst.length });
}

/**
 * The property fields (`tag`, `anchor` and their source spans) of pending
 * meta or an existing node, as a conditional spread for a node constructor —
 * never an explicit `undefined` into a v4 `optionalKey` field.
 */
export function propertyProps(m: NodeMeta | undefined): {
	tag?: string;
	tagRange?: Range;
	anchor?: string;
	anchorRange?: Range;
} {
	if (m === undefined) return {};
	return {
		...(m.tag !== undefined ? { tag: m.tag } : {}),
		...(m.tagRange !== undefined ? { tagRange: m.tagRange } : {}),
		...(m.anchor !== undefined ? { anchor: m.anchor } : {}),
		...(m.anchorRange !== undefined ? { anchorRange: m.anchorRange } : {}),
	};
}

/**
 * Where an empty scalar synthesized from pending properties sits: zero-length,
 * immediately after its last property token (whichever of the tag and anchor
 * ends later). `fallback` is used when the meta carries no property span (a
 * comment-only meta, or a synthetic one).
 */
export function emptyScalarOffset(m: NodeMeta, fallback: number): number {
	const tagEnd = m.tagRange !== undefined ? m.tagRange.offset + m.tagRange.length : -1;
	const anchorEnd = m.anchorRange !== undefined ? m.anchorRange.offset + m.anchorRange.length : -1;
	const end = Math.max(tagEnd, anchorEnd);
	return end >= 0 ? end : fallback;
}

/**
 * The comment-fidelity field triple carried by the four public node classes
 * (and `YamlPair`). Conditional-spread helper so AST rebuild sites copy all
 * three without hand-maintaining the list — and never emit an explicit
 * `undefined` into a v4 `optionalKey` field.
 */
export function commentProps(n: { commentBefore?: string; comment?: string; spaceBefore?: boolean }): {
	commentBefore?: string;
	comment?: string;
	spaceBefore?: boolean;
} {
	return {
		...(n.commentBefore !== undefined ? { commentBefore: n.commentBefore } : {}),
		...(n.comment !== undefined ? { comment: n.comment } : {}),
		...(n.spaceBefore !== undefined ? { spaceBefore: n.spaceBefore } : {}),
	};
}

// ---------------------------------------------------------------------------
// Composer state
// ---------------------------------------------------------------------------

/**
 * The flow-composer dispatch injected by `document.ts` when creating state.
 * Block composition recurses into flow composition (a block value can be a
 * flow collection) while flow never recurses back into block; threading the
 * flow composers through state keeps `block.ts` from importing `flow.ts`
 * (which imports the shared pair-building machinery from `block.ts` —
 * `noImportCycles` is error-level).
 */
export interface FlowComposers {
	readonly composeFlowMap: (cst: CstNode, state: ComposerState, meta?: NodeMeta, parentBlockColumn?: number) => YamlMap;
	readonly composeFlowSeq: (cst: CstNode, state: ComposerState, meta?: NodeMeta, parentBlockColumn?: number) => YamlSeq;
}

export interface ComposerState {
	readonly text: string;
	readonly anchors: Map<string, YamlNode>;
	aliasCount: number;
	readonly errors: RawDiagnostic[];
	readonly warnings: RawDiagnostic[];
	readonly options: {
		readonly strict: boolean;
		readonly maxAliasCount: number;
		readonly uniqueKeys: boolean;
	};
	/** Tag handle to prefix map from %TAG directives (e.g. "!!" maps to "tag:yaml.org,2002:") */
	tagMap: Map<string, string>;
	/** Flow-composer dispatch — see {@link FlowComposers}. */
	readonly flow: FlowComposers;
	/** Current collection-nesting depth — see {@link enterNesting}. */
	depth: number;
	/**
	 * Comments that outlived a nested collection at a column shallower than
	 * its content — the enclosing composer drains these into its own item
	 * stream right after the nested node lands (see comments.ts
	 * EscapedComment). Cleared at every document boundary.
	 */
	readonly escapedComments: Array<EscapedComment>;
}

/**
 * The state of one document. `text` is the whole stream with its line breaks
 * normalized (see line-breaks.ts): the caller does it once, since a stream
 * holds as many documents as its text makes it.
 */
export function createState(text: string, flow: FlowComposers, options?: ParseOptionsInput): ComposerState {
	return {
		text,
		anchors: new Map(),
		aliasCount: 0,
		errors: [],
		warnings: [],
		options: {
			strict: options?.strict ?? true,
			maxAliasCount: options?.maxAliasCount ?? 100,
			uniqueKeys: options?.uniqueKeys ?? true,
		},
		tagMap: new Map(),
		flow,
		depth: 0,
		escapedComments: [],
	};
}

/**
 * Maximum collection-nesting depth the composer will recurse into. The
 * composer (and every downstream tree walker: value extraction, stringify,
 * the visitor) recurses per node, so unbounded nesting is a stack-overflow
 * denial-of-service vector. 256 is far beyond any real document and leaves
 * a wide margin under the observed overflow point (~900 nesting levels with
 * the composer's multi-frame recursion chain per level).
 */
export const MAX_NESTING_DEPTH = 256;

/** Thrown by {@link enterNesting} to end the composition of a document that nests too deep. */
export class NestingLimitReached extends Error {
	/** Where the first collection past the limit starts. */
	readonly offset: number;
	constructor(offset: number) {
		super(`Nesting depth exceeded maximum of ${MAX_NESTING_DEPTH}`);
		this.name = "NestingLimitReached";
		this.offset = offset;
	}
}

/**
 * Enter one collection-nesting level. Throws {@link NestingLimitReached} when
 * the depth budget is exhausted: the engine entry points in `document.ts`
 * catch it and answer with that one diagnostic, so no other module sees it.
 * Balance every call with {@link exitNesting}.
 */
export function enterNesting(state: ComposerState, cst: CstNode): void {
	if (state.depth >= MAX_NESTING_DEPTH) throw new NestingLimitReached(cst.offset);
	state.depth++;
}

/** Leave one collection-nesting level. */
export function exitNesting(state: ComposerState): void {
	state.depth--;
}
