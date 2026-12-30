// Comment-fidelity helpers shared by the block and flow composers: blank-line
// detection between source spans, and immutable node rebuilds that merge the
// comment field triple (`commentBefore` / `comment` / `spaceBefore`) onto an
// already-composed node.
//
// Attribution semantics (the NODE-LEVEL model, prior art: the `yaml` npm
// package). Comments live on NODES; a `YamlPair` carries one alone, the comment
// on the line of its `:` where that line is neither the key's nor the value's
// (`? [a]` above `: # c`). An own-line comment attaches FORWARD to the
// following entry's KEY node as `commentBefore`; a comment on the same line as
// the end of an entry attaches to that entry's VALUE node as the trailing
// `comment`; own-line comments after a collection's last entry become the collection's own `comment` when
// at (or beyond) the collection's content column and escape to the outer
// scope when shallower; `spaceBefore` is set on the key node when a blank
// line precedes the entry (and its `commentBefore` block); blank lines
// within/after a comment run embed as extra `\n`s in the joined string;
// comment text is the RAW post-`#` slice (see `rawCommentText`).
//
// Two node slots per entry rather than one pair slot is the whole point: a
// key-line comment (`a: # kc`) and a value's trailing comment are different
// fields, so neither has to relocate onto the other's line. The slot of the
// pair stands for the one line that belongs to no node.
//
// A flow collection has two more places, and a field for each: `comment` is
// behind the closing bracket, `commentInside` in front of it.
//
// ── Recorded divergences from the reference `yaml` npm package ─────────────
//
// The one place the divergences live; each is deliberate, and the emitted
// bytes remain reparse-stable in every case. The list used to have six
// entries. Four of them — pair-level placement, the alias drop, the
// multi-line complex-key drop, and the document field naming — were all
// symptoms of storing comments on the pair, and went away with the move to
// node-level fields rather than being patched one at a time.
//
// 1. ABSENT-value placement. A trailing comment on an entry with no value
//    (`a: # kc`) lands on the KEY node; the reference materializes `a:` as
//    `Scalar(null)` and puts it on that. Our `value` is `null` for an absent
//    value, and making it always-a-node for parity would silently break every
//    consumer's `pair.value === null` check at RUNTIME rather than at compile
//    time. The emitted bytes are identical, so this is invisible to a
//    formatter and visible only to a consumer reading the field.
// 2. PRE-`#` spacing normalizes to one space on trailing comments
//    (`a: 1   # t` → `a: 1 # t`) — the post-`#` storage form cannot carry
//    it. The reference behaves identically.
// 3. MULTI-document `...` trailers. A comment after a `...` marker in a
//    multi-document stream may attach to the following document's header
//    rather than the preceding document's trailer, depending on CST document
//    splitting.

import type { YamlNode } from "../node.js";
import { YamlAlias, YamlMap, YamlPair, YamlScalar, YamlSeq } from "../node.js";
import { isBlank } from "../white-space.js";
import { getLineStarts, isBlankLine, lineAt, sameLine } from "./state.js";

/** The comment field triple that every node has, accepted by {@link withCommentFields}. */
export interface CommentFields {
	commentBefore?: string;
	comment?: string;
	spaceBefore?: boolean;
}

/** True when there is no line break between `start` and `end` in `text`. */
export function sameLineSpan(text: string, start: number, end: number): boolean {
	return start >= 0 && sameLine(text, start, end);
}

/**
 * True when only horizontal whitespace precedes `offset` on its line — i.e.
 * the token at `offset` starts its own line. Purely local, so it stays
 * correct even when a preceding node's span over-extends past line ends.
 */
export function isOwnLineAt(text: string, offset: number): boolean {
	let i = offset - 1;
	while (i >= 0) {
		const ch = text[i];
		if (ch === " " || ch === "\t") {
			i--;
			continue;
		}
		return ch === "\n" || ch === "\r";
	}
	return true;
}

/**
 * True when the only thing before `offset` on its line is a block indicator —
 * `?`, `:` or `-` — plus whitespace. Such a comment sits on an indicator line
 * with its node BELOW, so it leads that node rather than trailing whatever
 * came before (`? # c` / ` - seq1`). Without this, the `? ` prefix makes the
 * comment look like a trailing comment on the previous entry.
 */
export function isAfterIndicatorOnly(text: string, offset: number): boolean {
	let i = offset - 1;
	let sawIndicator = false;
	while (i >= 0) {
		const ch = text[i];
		if (ch === " " || ch === "\t") {
			i--;
			continue;
		}
		if (!sawIndicator && (ch === "?" || ch === "-" || ch === ":")) {
			sawIndicator = true;
			i--;
			continue;
		}
		return sawIndicator && (ch === "\n" || ch === "\r");
	}
	return sawIndicator;
}

/**
 * True when the line immediately above the line containing `offset` is blank
 * (empty or horizontal whitespace only). Purely local — see
 * {@link isOwnLineAt} for why span-based gap checks are not used.
 */
export function hasBlankLineAbove(text: string, offset: number): boolean {
	return blankLineAboveStart(text, offset) >= 0;
}

/**
 * Start offset of the blank line immediately above the line containing
 * `offset`, or `-1` when that line is not blank. The offset form of
 * {@link hasBlankLineAbove}, for callers that must locate the blank line
 * (e.g. to test whether it falls behind the item above).
 */
export function blankLineAboveStart(text: string, offset: number): number {
	const line = lineAt(text, offset);
	return line > 0 && isBlankLine(text, line - 1) ? (getLineStarts(text)[line - 1] as number) : -1;
}

/**
 * True when a blank line stands directly above `node`, which starts at the
 * first of its anchor and its tag, on whatever line that is. Behind a comment
 * at `comment`, it starts at the first of them below that.
 */
export function hasBlankLineAboveNode(text: string, node: YamlNode, comment = -1): boolean {
	const start = nodeStart(node, comment);
	return start >= 0 && hasBlankLineAbove(text, start);
}

/** Where `node` starts: at the first of its anchor, its tag and its text that stands behind `comment`, or -1. */
export function nodeStart(node: YamlNode, comment = -1): number {
	const { tagRange, anchorRange } = node instanceof YamlAlias ? {} : node;
	const starts = [node.offset, tagRange?.offset ?? -1, anchorRange?.offset ?? -1].filter((offset) => offset > comment);
	return starts.length > 0 ? Math.min(...starts) : -1;
}

/**
 * The scalar that the text of `node` ends in: the one reached through the last
 * child of each collection. A comment below a last child ends the text itself.
 * `isKey` tells that it is in the key of an entry with no value, which is
 * written with the line of a `:` below it, whether the source has one or not.
 */
function deepestTrailingScalar(
	node: YamlNode | undefined,
): { readonly scalar: YamlScalar; readonly isKey: boolean } | undefined {
	let current: YamlNode | undefined = node;
	let isKey = false;
	while (current instanceof YamlMap || current instanceof YamlSeq) {
		if (current.comment !== undefined || current.commentInside !== undefined) return undefined;
		const last: YamlPair | YamlNode | undefined = current.items.at(-1);
		// With no value the comment behind the `:` ends the entry.
		if (last instanceof YamlPair && last.value === null && last.comment !== undefined) return undefined;
		if (last instanceof YamlPair && last.value === null) isKey = true;
		current = last instanceof YamlPair ? (last.value ?? last.key) : last;
	}
	return current instanceof YamlScalar ? { scalar: current, isKey } : undefined;
}

/** True for a block scalar that keeps its line breaks. An empty one is written `""`. */
const keepsLines = ({ style, chomp, value }: YamlScalar): boolean =>
	(style === "block-literal" || style === "block-folded") && chomp === "keep" && value !== "";

/**
 * True when the text of `node` ends in a block scalar that keeps its line
 * breaks (`|+`, `>+`), and `node` is not `undefined`. An empty line written
 * right behind it would be a part of the string, whatever stood between the
 * two in the source: a blank line of the scalar, one of tabs, or one below the
 * indicator of the next entry. So no `spaceBefore`, and no blank line in front
 * of a comment, is recorded there. Below the `:` of an entry with no value it
 * is no part of the key.
 */
export function endsInKeptLines(node: YamlNode | undefined): boolean {
	const end = deepestTrailingScalar(node);
	return end !== undefined && !end.isKey && keepsLines(end.scalar);
}

/**
 * True when a blank line divides the line of `offset` from `above`, the node
 * the text above it ends in. A blank line that a block scalar holds is a line
 * of its string: every one it keeps, and one with spaces past its indentation.
 */
export function isDividedFrom(text: string, above: YamlNode | undefined, offset: number): boolean {
	const blank = blankLineAboveStart(text, offset);
	return blank >= 0 && !endsInKeptLines(above) && !(above !== undefined && holdsLine(text, above, blank));
}

/** True when the line of blanks at `start` is the last line of the block scalar that the text of `node` ends in. */
function holdsLine(text: string, node: YamlNode, start: number): boolean {
	const { scalar, isKey = false } = deepestTrailingScalar(node) ?? {};
	if (typeof scalar?.value !== "string") return false;
	if (isKey && keepsLines(scalar)) return start < scalar.offset + scalar.length;
	if (scalar.style !== "block-literal" && scalar.style !== "block-folded") return false;
	const last = /(?:^|\n)([ \t]+)\n*$/.exec(scalar.value)?.[1];
	if (last === undefined) return false;
	const line = text.slice(start, text.indexOf("\n", start));
	if (!line.endsWith(last)) return false;
	// The indentation of the scalar, from the first line of it that holds more than blanks.
	const written = /\n( *)[^ \t\n]/.exec(text.slice(scalar.offset, scalar.offset + scalar.length))?.[1];
	const read = /(?:^|\n)( *)[^ \t\n]/.exec(scalar.value)?.[1];
	return written === undefined || read === undefined || line.length - last.length === written.length - read.length;
}

/**
 * True when the line immediately below the line containing `offset` is blank
 * (empty or horizontal whitespace only) AND is itself followed by another
 * line. Purely local, the mirror of {@link hasBlankLineAbove} — used to embed
 * a blank line AFTER a comment run as a trailing empty line in the stored
 * comment string.
 */
export function hasBlankLineBelow(text: string, offset: number): boolean {
	const lineEnd = text.indexOf("\n", Math.max(0, offset));
	if (lineEnd < 0) return false;
	const nextEnd = text.indexOf("\n", lineEnd + 1);
	if (nextEnd < 0) return false;
	return isBlank(text.slice(lineEnd + 1, nextEnd));
}

/**
 * True when a blank line stands between the comment at `comment` and what
 * comes next at `offset`: below the one or above the other, as an indicator,
 * an anchor or a tag can stand on a line between them. False with no comment.
 */
export function isDividedFromComment(text: string, comment: number | undefined, offset: number): boolean {
	if (comment === undefined) return false;
	return hasBlankLineAbove(text, offset) || (comment >= 0 && hasBlankLineBelow(text, comment));
}

/**
 * The stored text of a comment token: the RAW post-`#` slice, reference
 * parity with the `yaml` npm package — `# section` stores `" section"`,
 * `#no-space` stores `"no-space"`, `#   aligned` keeps its alignment.
 *
 * The one reserved string is `""`, which encodes an embedded blank line
 * inside a joined comment run — so a spaces-only raw slice stores with ONE
 * extra trailing space and the renderers strip it back off. A bare `#`
 * (raw `""`) stores `" "`, `# ` (raw `" "`) stores `"  "`, and so on; the
 * escape is injective, so every comment spelling roundtrips byte-intact.
 * Raw storage is what makes byte-intact roundtrip possible; trimming would
 * canonicalize every comment to `# text`.
 */
export function rawCommentText(source: string): string {
	const raw = source.startsWith("#") ? source.slice(1) : source;
	return /^ *$/.test(raw) ? `${raw} ` : raw;
}

/** Join two optional comment blocks with a newline. */
export function joinComments(a: string | undefined, b: string): string {
	return a === undefined ? b : `${a}\n${b}`;
}

/** Join two comment blocks of which either may be missing. */
export const joinOptional = (above: string | undefined, below: string | undefined): string | undefined =>
	below === undefined ? above : joinComments(above, below);

/**
 * A comment that outlived its collection: it sat after the collection's last
 * entry at a column SHALLOWER than the collection's content, so it belongs
 * to an outer scope (reference parity — a column-0 `# tail` between a nested
 * block and the next root key documents the next root key, not the nested
 * block). Escaped comments ride `ComposerState` up one level, where the
 * enclosing composer re-injects them into its own item stream.
 */
export interface EscapedComment {
	readonly text: string;
	readonly offset: number;
}

/**
 * Rebuild `node` with the given comment fields merged in (existing fields are
 * kept unless overridden; `commentBefore`/`comment` join with a newline when
 * both sides are present). Every node class carries the triple, aliases
 * included.
 */
export function withCommentFields(node: YamlNode, fields: CommentFields): YamlNode {
	return overlaid(node, mergedCommentFields(node, fields));
}

/** Rebuild `node` with `comment` above whatever comment it has above it already. */
export function withCommentAbove(node: YamlNode, comment: string): YamlNode {
	const own = node.commentBefore;
	return overlaid(node, { commentBefore: own === undefined ? comment : joinComments(comment, own) });
}

/** Rebuild `node` without `field`. */
export function withoutField(
	node: YamlNode,
	field: "commentBefore" | "comment" | "commentInside" | "spaceBefore",
): YamlNode {
	const { [field as "comment"]: _, ...others } = node;
	if (others._tag === "YamlMap") return new YamlMap(others);
	if (others._tag === "YamlSeq") return new YamlSeq(others);
	return others._tag === "YamlScalar" ? new YamlScalar(others) : new YamlAlias(others);
}

/** Spread the node and overlay `fields` alone, so a field added to a node class later is carried over. */
function overlaid(node: YamlNode, fields: CommentFields): YamlNode {
	if (node instanceof YamlScalar) return new YamlScalar({ ...node, ...fields });
	if (node instanceof YamlMap) return new YamlMap({ ...node, ...fields });
	if (node instanceof YamlSeq) return new YamlSeq({ ...node, ...fields });
	return new YamlAlias({ ...node, ...fields });
}

function mergedCommentFields(existing: CommentFields, incoming: CommentFields): CommentFields {
	const commentBefore = joinOptional(existing.commentBefore, incoming.commentBefore);
	const comment = joinOptional(existing.comment, incoming.comment);
	const spaceBefore = incoming.spaceBefore ?? existing.spaceBefore;
	return {
		...(commentBefore !== undefined ? { commentBefore } : {}),
		...(comment !== undefined ? { comment } : {}),
		...(spaceBefore !== undefined ? { spaceBefore } : {}),
	};
}

/** True when a comment stands between the brackets of the flow collection `node`, at any depth. */
export function holdsComment(node: YamlNode): boolean {
	const commented = (inner: YamlNode): boolean =>
		inner.commentBefore !== undefined || inner.comment !== undefined || holdsComment(inner);
	if (node instanceof YamlMap) {
		return (
			node.commentInside !== undefined ||
			node.items.some(
				(pair) => pair.comment !== undefined || commented(pair.key) || (pair.value !== null && commented(pair.value)),
			)
		);
	}
	return node instanceof YamlSeq && (node.commentInside !== undefined || node.items.some(commented));
}

/**
 * The comments of `node` as they stand behind it when it is written with
 * nothing inside: `{}` and `[]` have no line for the one between the brackets.
 */
export const commentOfEmpty = (node: YamlNode): string | undefined =>
	joinOptional(node instanceof YamlMap || node instanceof YamlSeq ? node.commentInside : undefined, node.comment);

/** Rebuild `node` with `comment`, which stands behind it. */
export const withCommentBehind = (node: YamlNode, comment: string): YamlNode => withCommentFields(node, { comment });
