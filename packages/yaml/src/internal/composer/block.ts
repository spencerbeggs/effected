// Block-collection composition: block mappings (with the sibling-first-key
// CST shape), block sequences, flat block maps, and the shared pair-building
// machinery (`SemanticItem`, `buildPairs`) that flow composition also uses.
//
// Cross-seam recursion into flow composition goes through `state.flow` (see
// `FlowComposers` in `state.ts`) so this module never imports `flow.ts`.

import type { CstNode } from "../cst.js";
import type { CollectionStyle, ScalarStyle, YamlNode } from "../node.js";
import { YamlAlias, YamlMap, YamlPair, YamlScalar, YamlSeq } from "../node.js";
import { isBlank } from "../white-space.js";
import { makeAlias, registerAnchor } from "./anchors.js";
import type { CommentFields, EscapedComment } from "./comments.js";
import {
	hasBlankLineAbove,
	hasBlankLineAboveNode,
	hasBlankLineBelow,
	holdsComment,
	isAfterIndicatorOnly,
	isDividedFrom,
	isDividedFromComment,
	isOwnLineAt,
	joinComments,
	joinOptional,
	nodeStart,
	rawCommentText,
	sameLineSpan,
	withCommentBehind,
	withCommentFields,
} from "./comments.js";
import { PendingProperties } from "./properties.js";
import {
	blockMapStartsWithValueSep,
	classifyPlainNumeric,
	collectMultilinePlainScalar,
	findNextContentInList,
	findNextSignificantChild,
	findValueSepOffset,
	getScalarStyle,
	hasEntryIndicatorBetween,
	hasValueSepAfterInList,
	makeEmptyScalar,
	makePlainScalar,
	makeScalar,
	validateScalarLines,
} from "./scalars.js";
import type { ComposerState, NodeMeta } from "./state.js";
import {
	enterNesting,
	exitNesting,
	hasMeta,
	hasNonWhitespaceBeforeOnLine,
	indentColumn,
	lineCol,
	propertyProps,
	refuseStrayCloser,
	sameLine,
} from "./state.js";

// ---------------------------------------------------------------------------
// Compose block map
// ---------------------------------------------------------------------------

/**
 * Compose a block map from its CST children, with an optional external first key.
 *
 * CST pattern for `a: 1, b: true`:
 *   `[flow-scalar("a"), block-map(children: [":"," ","1","\\n","b",":"," ","true"])]`
 *
 * The first key is external (sibling before block-map in document/parent).
 * Subsequent keys are inside the block-map children.
 */
export function composeBlockMap(
	blockMapCst: CstNode,
	state: ComposerState,
	externalFirstKey?: YamlNode,
	meta?: NodeMeta,
): YamlMap {
	// Nesting-depth guard: unbounded recursion is a stack-overflow DoS vector.
	enterNesting(state, blockMapCst);
	try {
		return composeBlockMapInner(blockMapCst, state, externalFirstKey, meta);
	} finally {
		exitNesting(state);
	}
}

/** The children of a block sequence that open the content of an entry; a nested block collection is checked by its own. */
const SEQ_ENTRY_CONTENT: ReadonlySet<CstNode["type"]> = new Set([
	"anchor",
	"tag",
	"alias",
	"flow-scalar",
	"block-scalar",
	"flow-map",
	"flow-seq",
]);

/** Compose an alias or a flow collection. `parentColumn` bounds the lines of the collection. */
function composeFlowNode(cst: CstNode, state: ComposerState, meta: NodeMeta, parentColumn: number): YamlNode {
	if (cst.type === "alias") return makeAlias(cst, state, meta);
	const compose = cst.type === "flow-map" ? state.flow.composeFlowMap : state.flow.composeFlowSeq;
	return compose(cst, state, meta, parentColumn);
}

/**
 * Compose a block map that no key scalar comes before, with the properties
 * that wait for it. Where it starts with `:` its first key is empty, and takes
 * the ones on its line (`- &a : value`).
 */
export function composeNestedBlockMap(cst: CstNode, state: ComposerState, properties: PendingProperties): YamlMap {
	if (!blockMapStartsWithValueSep(cst)) return composeBlockMap(cst, state, undefined, properties.take());
	const { map, key } = properties.takeForMapping();
	const emptyKey = hasMeta(key) ? makeEmptyScalar(key, cst.offset, state) : undefined;
	return composeBlockMap(cst, state, emptyKey, map);
}

function composeBlockMapInner(
	blockMapCst: CstNode,
	state: ComposerState,
	externalFirstKey?: YamlNode,
	meta?: NodeMeta,
): YamlMap {
	const children = blockMapCst.children ?? [];
	const pairs: YamlPair[] = [];

	// Phase 1: parse children into a flat stream of semantic items.
	const openingAt =
		externalFirstKey === undefined
			? undefined
			: openingOffset(state.text, externalFirstKey.offset, propertiesOf(externalFirstKey));
	const column = openingAt === undefined ? undefined : lineCol(state.text, openingAt).column;
	validateOpeningLine(openingAt ?? blockMapCst.offset, state);
	if (externalFirstKey !== undefined) validateNothingBehindKey(externalFirstKey, blockMapCst.offset, state);
	const items = flattenBlockMapChildren(children, state, column);

	// If there's an external first key, prepend it
	if (externalFirstKey) {
		items.unshift({ kind: "key", node: externalFirstKey });
	}

	validateEntryLayout(items, state);

	// Phase 2: pair up keys and values
	const trailingComment = buildPairs(items, pairs, state.text, state.escapedComments);

	if (state.options.uniqueKeys) checkDuplicateKeys(pairs, state);
	checkMultilineImplicitKeys(pairs, state, items, "block");

	const offset = externalFirstKey
		? "offset" in externalFirstKey
			? (externalFirstKey as YamlScalar).offset
			: blockMapCst.offset
		: blockMapCst.offset;
	const end = trimDisownedTrailingComments(
		state.text,
		offset,
		blockMapCst.offset + blockMapCst.length,
		state.escapedComments,
	);
	const length = end - offset;

	const map = new YamlMap({
		items: pairs,
		style: "block" as CollectionStyle,
		offset,
		length,
		...propertyProps(meta),
		...(trailingComment !== undefined ? { comment: trailingComment } : {}),
	});

	if (meta?.anchor) registerAnchor(map, meta.anchor, state, offset);
	return map;
}

/**
 * Narrow a block collection's raw CST span so it stops before any trailing
 * comment line the collection's own comment model has already DISOWNED.
 *
 * The CST length of a block map/seq runs to the end of the last physical line
 * the parser consumed, which includes a floating comment sitting at a column
 * shallower than the collection's content. The comment model deliberately
 * does not give that comment to the collection — `buildPairs` and the block-seq
 * terminal partition push it onto `state.escapedComments`, where the enclosing
 * scope re-attributes it (see `EscapedComment` in `comments.ts`: "it belongs to
 * an outer scope"). The span was the one place that disagreed, reporting an
 * `offset`/`length` whose end lay past a comment the node does not own — so a
 * caller splicing text at the end of the collection inserted AFTER the comment.
 *
 * The disowned set is the input rather than a re-derived column test, so the
 * span and the comment model cannot drift apart: whatever the partition threw
 * out, the span excludes.
 *
 * Blank lines immediately above a trimmed run go with the run, not with the
 * last entry — but only when something was trimmed, so a collection whose span
 * merely ends in blank lines keeps the end it has always reported.
 *
 * Composition is bottom-up, so a nested collection's own span has already been
 * trimmed by the time its parent's items are read.
 */
function trimDisownedTrailingComments(
	text: string,
	offset: number,
	end: number,
	disowned: ReadonlyArray<EscapedComment>,
): number {
	let cut = end;
	for (const ec of disowned) {
		// Only comments disowned by THIS collection: `state.escapedComments` is a
		// shared channel, so an entry outside the span belongs to another node.
		if (ec.offset < offset || ec.offset >= cut) continue;
		const lineStart = text.lastIndexOf("\n", ec.offset - 1) + 1;
		// A collection never shrinks past its own first line.
		if (lineStart <= offset || lineStart >= cut) continue;
		cut = lineStart;
	}
	if (cut === end) return end;
	while (cut > offset && text[cut - 1] === "\n") {
		const prevLineStart = text.lastIndexOf("\n", cut - 2) + 1;
		if (prevLineStart <= offset) break;
		if (!isBlank(text.slice(prevLineStart, cut - 1))) break;
		cut = prevLineStart;
	}
	return cut;
}

export interface SemanticItem {
	/** `separator` is the comma of a flow collection: nothing pairs across it. */
	kind: "key" | "value-sep" | "separator" | "node" | "comment";
	node?: YamlNode;
	comment?: string;
	offset?: number;
	/** The node is a key that a `?` introduces, at `offset`. */
	explicit?: true;
	/** The comment stands behind a `?` or a property, in front of the node those are for. */
	leads?: true;
}

/**
 * Add `item`, a node, behind `items`. An empty node is known only once what
 * comes next shows it: comments that stand behind it are in `items` already,
 * and it goes in front of them.
 */
export function insertNode(items: SemanticItem[], item: SemanticItem & { readonly node: YamlNode }): void {
	const { offset, length } = item.node;
	let at = items.length;
	while (length === 0 && items[at - 1]?.kind === "comment" && (items[at - 1]?.offset ?? -1) >= offset) {
		at--;
		delete (items[at] as SemanticItem).leads;
	}
	items.splice(at, 0, item);
}

export function flattenBlockMapChildren(
	children: readonly CstNode[],
	state: ComposerState,
	externalKeyColumn?: number,
): SemanticItem[] {
	const items: SemanticItem[] = [];
	const properties = new PendingProperties(state);
	let afterValueSep = false;
	let lastValueSepOffset = -1;
	// The column where the entry at hand opens: that of its key or of the first
	// property on the key's line, of its `?`, or of a `:` that opens it. Every
	// further line of the entry is deeper.
	let entryColumn = externalKeyColumn ?? -1;
	// The offset of a `?` whose key has not arrived; -1 otherwise.
	let explicitKeyOffset = -1;

	// A `?` with no content before the next entry has an EMPTY key, which
	// takes the properties written after the `?` (`? &x`).
	function flushEmptyExplicitKey(): void {
		if (explicitKeyOffset < 0) return;
		pushNode(makeEmptyScalar(properties.take(), explicitKeyOffset + 1, state));
	}

	// The next property belongs to the key it opens, so an entry still waiting
	// for its value ends empty, with the properties written after its `:`.
	function endEntryBeforeKey(): void {
		if (!afterValueSep) return;
		if (properties.waiting) pushNode(makeEmptyScalar(properties.take(), lastValueSepOffset + 1, state));
		afterValueSep = false;
	}

	// A key on a line below a value position that only has properties
	// (`a: &anchor\nb:`) leaves them to an empty value. A `:` on the node's own
	// line shows it is a key: in `? a\n: &b b\n: *a` the next one belongs to a
	// later pair.
	function endEntryAboveKey(child: CstNode, idx: number): void {
		if (!afterValueSep || !properties.waiting || sameLine(state.text, lastValueSepOffset, child.offset)) return;
		const valueSepOffset = findValueSepOffset(children, idx + 1);
		if (valueSepOffset < 0 || !sameLine(state.text, child.offset, valueSepOffset)) return;
		pushNode(makeEmptyScalar(properties.take(), child.offset, state));
	}

	// A `?` opens the next entry, so one still waiting for its value ends empty.
	// The key after the `?` may have no `:` to show it is a key, so the empty
	// value is recorded.
	function endEntryBeforeExplicitKey(): void {
		if (!afterValueSep) return;
		const node = makeEmptyScalar(properties.take(), lastValueSepOffset + 1, state);
		insertNode(items, { kind: "node", node });
		afterValueSep = false;
	}

	function rejectAfterKeyOnLine(offset: number, length: number): void {
		const previous = items.at(-1)?.node;
		if (afterValueSep || previous === undefined || previous.length === 0) return;
		if (!sameLine(state.text, contentEnd(state.text, previous), offset)) return;
		state.errors.push({
			code: "UnexpectedToken",
			message: "Unexpected content after a mapping entry on the same line",
			offset,
			length,
		});
	}

	function pushNode(node: YamlNode) {
		const explicit = !afterValueSep && explicitKeyOffset >= 0;
		if (!afterValueSep && !explicit && (node.length > 0 || hasMeta(propertiesOf(node)))) {
			entryColumn = openingColumn(state.text, node.offset, propertiesOf(node));
		}
		// The entry before it is complete, so this would be the next key, and a
		// block mapping is a key only behind a `?`.
		if (
			!afterValueSep &&
			explicitKeyOffset < 0 &&
			node instanceof YamlMap &&
			node.style === "block" &&
			items.some((item) => item.kind !== "comment")
		) {
			state.errors.push({
				code: "InvalidIndentation",
				message: "Bad indentation in block mapping",
				offset: node.offset,
				length: node.length,
			});
		}
		// Two nodes on one line with no indicator between them are not entries
		// of a mapping (`? [a]b`).
		if (node.length > 0) rejectAfterKeyOnLine(node.offset, node.length);
		insertNode(items, explicit ? { kind: "node", node, explicit, offset: explicitKeyOffset } : { kind: "node", node });
		explicitKeyOffset = -1;
		// Re-inject comments that escaped a nested compose (their column was
		// shallower than the nested collection's content) into THIS level's
		// stream — buildPairs re-classifies them, and may escape them further.
		if (state.escapedComments.length > 0) {
			for (const ec of state.escapedComments) {
				items.push({ kind: "comment", comment: ec.text, offset: ec.offset });
			}
			state.escapedComments.length = 0;
		}
		afterValueSep = false;
	}

	for (let i = 0; i < children.length; i++) {
		const child = children[i];
		if (!child) continue;

		if (child.type === "error") {
			state.errors.push({
				code: "UnexpectedToken",
				message: `Unexpected content: ${child.source.trim() || "(empty)"}`,
				offset: child.offset,
				length: child.length,
			});
			continue;
		}

		// The next entry of this mapping: another `?`, or content no deeper than
		// the `?` that is still waiting for its key. A block sequence is the
		// exception: at the column of the `?` it is that key (`?\n- a`).
		if (
			explicitKeyOffset >= 0 &&
			(isExplicitKeyIndicator(child) ||
				(child.type !== "newline" &&
					child.type !== "comment" &&
					child.type !== "whitespace" &&
					child.type !== "block-seq" &&
					child.length > 0 &&
					lineCol(state.text, child.offset).column <= entryColumn))
		) {
			flushEmptyExplicitKey();
		}

		if (child.type === "newline") {
			properties.lineBreak();
			continue;
		}
		if (child.type === "whitespace") {
			if (child.source === "?") {
				// Explicit key indicator (YAML §8.2.1). The "?" introduces
				// the key of this mapping entry. The key spans until the
				// matching `:` at the same column as `?`; if no such `:`
				// exists, the rest of the mapping scope is the key.
				// YAML 1.2.2 8.2.2: an entry opens its line. The value of an
				// implicit key that shares its line is a flow node or a scalar, so
				// a block mapping cannot open there (`a: ? b`). Behind a `-`, a `?`
				// or an explicit entry's `:` one can, and there the parser gives it
				// a node of its own, whose first child is this `?`.
				if (items.length > 0 && hasNonWhitespaceBeforeOnLine(state.text, child.offset)) {
					state.errors.push({
						code: "UnexpectedToken",
						message: "Explicit key indicator inside another entry's line",
						offset: child.offset,
						length: child.length,
					});
				}
				endEntryBeforeExplicitKey();
				if (properties.waiting) properties.refuseWaiting(PROPERTY_ABOVE_ENTRY);
				validateNoTabBeforeCollection(child, children, i, state);
				entryColumn = lineCol(state.text, child.offset).column;
				explicitKeyOffset = child.offset;
				continue;
			}
			if (child.source === ":") {
				validateNoTabBeforeCollection(child, children, i, state);
				validateOneValueSepOnLine(items, child, state);
				// Flush pending tag/anchor as empty scalar before value-sep.
				flushEmptyExplicitKey();
				if (properties.waiting) pushNode(makeEmptyScalar(properties.take(), child.offset, state));
				items.push({ kind: "value-sep", offset: child.offset });
				afterValueSep = true;
				lastValueSepOffset = child.offset;
				if (entryColumn < 0 || !hasNonWhitespaceBeforeOnLine(state.text, child.offset)) {
					entryColumn = lineCol(state.text, child.offset).column;
				}
			}
			if (child.source === "]" || child.source === "}") refuseStrayCloser(child, state);
			// The parser gives a list a node of its own, so a `-` here opens none:
			// one stands on the line of a `:` only in an entry with a `?` (5U3A),
			// and below it only at one column (4HVU).
			if (child.source === "-") {
				state.errors.push({
					code: "UnexpectedToken",
					message: "A sequence entry cannot open here",
					offset: child.offset,
					length: child.length,
				});
			}
			continue;
		}
		if (child.type === "comment") {
			const leads = !afterValueSep && (explicitKeyOffset >= 0 || properties.waiting);
			items.push({
				kind: "comment",
				comment: rawCommentText(child.source),
				offset: child.offset,
				...(leads ? { leads } : {}),
			});
			continue;
		}
		if (child.type === "anchor" || child.type === "tag") {
			// G9HC, H7J7: anchor/tag in value position on a continuation line
			// (different line from the `:` indicator) must be at a column
			// strictly greater than the parent key's column. Per YAML 1.2 §8.1.2,
			// properties before a block collection must be at indent n+1.
			if (opensKeyOnLine(children, i, state, entryColumn)) endEntryBeforeKey();
			validatePropertyContinuationColumn(child, state, afterValueSep, lastValueSepOffset, entryColumn);
			validatePropertyNotBeforeExplicitKey(child, children, i, state);
			properties.add(child);
			continue;
		}
		if (child.type === "flow-scalar" || child.type === "block-scalar") {
			endEntryAboveKey(child, i);
			// Check if this scalar is followed by a block-map (scalar is the first
			// key of a nested mapping: the parser puts the first key as a sibling
			// before its block-map child).
			// But NOT if there's a ":" value-sep between the scalar and the
			// block-map — in that case, the scalar is a key at the current level
			// and the block-map is its value (e.g., `mapping:\n  ? sky\n  : blue`).
			const nextContent = findNextContentInList(children, i + 1);
			if (nextContent?.node.type === "block-map" && !hasEntryIndicatorBetween(children, i + 1, nextContent.idx)) {
				// The scalar is the first key of the nested mapping.
				const { map: mapMeta, key: keyMeta } = properties.takeForMapping();
				const key = makeScalar(child, state, keyMeta);
				const map = composeBlockMap(nextContent.node, state, key, mapMeta);
				pushNode(map);
				i = nextContent.idx; // skip to past the block-map
				continue;
			}
			// For plain scalars not followed by ":", try multi-line merging
			if (
				child.type === "flow-scalar" &&
				getScalarStyle(child) === "plain" &&
				!hasValueSepAfterInList(children, i + 1)
			) {
				const { value, nextIdx, partsCount, endOffset } = collectMultilinePlainScalar(
					children,
					i,
					entryColumn + 1,
					state.text,
				);
				// Span the whole folded scalar, not just the first fragment,
				// so findAtOffset covers continuation lines and the
				// sourceMultiline decoration pass sees the real extent.
				const length = partsCount > 1 ? endOffset - child.offset : child.length;
				if (partsCount > 1) validateScalarLines({ offset: child.offset, length }, state, entryColumn);
				const scalar = makePlainScalar(value, child.offset, length, state, properties.take());
				pushNode(scalar);
				i = nextIdx - 1; // -1 because for-loop increments
				continue;
			}
			// Check for trailing content after quoted scalar in value position
			const style = getScalarStyle(child);
			const isValuePosition = afterValueSep;
			const isQuoted = style === "single-quoted" || style === "double-quoted";
			const scalar = makeScalar(child, state, properties.take());
			pushNode(scalar);

			if (isValuePosition && isQuoted) checkTrailingContentOnSameLine(children, i + 1, child, state);
			if (isQuoted) validateScalarLines(child, state, entryColumn);
			continue;
		}
		// An alias or a flow collection before a block-map is the first key of a
		// nested mapping. In front of a `:` at this level (`&b *alias : value`) it
		// is not: there the `:` comes first.
		const isFlow = child.type === "flow-map" || child.type === "flow-seq";
		if (child.type === "alias" || isFlow) {
			endEntryAboveKey(child, i);
			const next = findNextContentInList(children, i + 1);
			if (next?.node.type === "block-map" && !hasEntryIndicatorBetween(children, i + 1, next.idx)) {
				const { map, key } = properties.takeForMapping();
				pushNode(composeBlockMap(next.node, state, composeFlowNode(child, state, key, entryColumn), map));
				i = next.idx;
				continue;
			}
			const isValue = afterValueSep;
			pushNode(composeFlowNode(child, state, properties.take(), entryColumn));
			if (isValue && isFlow) checkTrailingContentOnSameLine(children, i + 1, child, state);
			continue;
		}
		if (child.type === "block-map") {
			pushNode(composeNestedBlockMap(child, state, properties));
			continue;
		}
		if (child.type === "block-seq") {
			// A non-empty block-seq appearing in key position (without `?`
			// explicit-key indicator) means the parser produced a structure
			// where a sequence is being treated as a key — that's invalid in
			// block context. Empty block-seqs are placeholders the parser
			// sometimes emits and should be ignored.
			if (!afterValueSep && explicitKeyOffset < 0 && child.length > 0) {
				state.errors.push({
					code: "InvalidIndentation",
					message: "Sequence in mapping key position",
					offset: child.offset,
					length: child.length,
				});
			}
			const seq = composeBlockSeq(child, state, properties.take());
			pushNode(seq);
		}
	}
	flushEmptyExplicitKey();
	// Flush trailing pending tag/anchor as empty scalar
	if (properties.waiting && !afterValueSep && items.length > 0) {
		properties.refuseWaiting("An anchor or tag after the last mapping entry has no node");
	} else if (properties.waiting) {
		const last = children.at(-1);
		const end = last !== undefined ? last.offset + last.length : 0;
		insertNode(items, { kind: "node", node: makeEmptyScalar(properties.take(), end, state) });
	}
	return items;
}

/**
 * Build pairs from a semantic item stream.
 * Pattern: node, value-sep, node produces a key:value pair.
 * Pattern: node, value-sep (no node) produces a key:null pair.
 * Pattern: value-sep, node produces a null:value pair.
 *
 * Comment attribution: a comment on the same line as the end of the
 * previous pair attaches to it as the trailing `comment`; an own-line
 * comment attaches FORWARD to the next pair as `commentBefore` (consecutive
 * lines join with `\n`); a blank line before a pair (or before its
 * `commentBefore` block) sets `spaceBefore`. Own-line comments left over
 * after the last pair are returned so the caller can attach them as the
 * containing collection's trailing `comment`.
 */
export function buildPairs(
	items: SemanticItem[],
	pairs: YamlPair[],
	text: string,
	escaped?: Array<EscapedComment>,
): string | undefined {
	let i = 0;
	// Forward-attribution state: own-line comment parts and blank-line flag
	// pending for the NEXT pair. Parts keep their offsets so the terminal
	// leftovers can be column-partitioned (kept vs escaped to the outer scope).
	interface PendingComment {
		text: string;
		offset: number;
		blankAbove: boolean;
	}
	let pending: PendingComment[] = [];
	let pendingSpace = false;
	// End offset of the last completed pair's content (-1 before the first),
	// and the content node it belongs to — the anchor for the keep-chomp
	// blank-line gate (a blank inside a `|+` scalar's span is VALUE, not style).
	let lastEnd = -1;
	let lastNode: YamlNode | undefined;
	// Column where this mapping's first entry opens — the yardstick for the terminal
	// column partition. -1 until the first key is seen.
	let contentColumn = -1;
	// The `:` of the last completed pair, or -1, and whether its line belongs to the entry.
	let lastSep = -1;
	let isSepOfEntry = false;

	const nodeEnd = (n: YamlNode): number => n.offset + n.length;

	/**
	 * Rebuild `pair` with `comment` appended to what the entry ends in: the value when there is one, else the comment
	 * on the line of the `:`, else the key.
	 */
	const withTrailingComment = (pair: YamlPair, comment: string, onKey = false): YamlPair => {
		if (!onKey && pair.comment !== undefined && (pair.value === null || isEmptyNode(pair.value))) {
			return new YamlPair({ ...pair, comment: joinComments(pair.comment, comment) });
		}
		return pair.value !== null && !onKey
			? new YamlPair({ ...pair, value: withCommentBehind(pair.value, comment) })
			: new YamlPair({ ...pair, key: withCommentBehind(pair.key, comment) });
	};

	/**
	 * Finish a pair: the pending leading fields go to its KEY node, the entry's
	 * trailing comment to whichever node owns the last line. The one place the
	 * node-level split is applied, so no construction site has to know it.
	 */
	const pushPair = (
		pair: YamlPair,
		leading: CommentFields,
		trailing: string | undefined,
		trailingOnKey = false,
	): YamlPair => {
		const withLeading =
			Object.keys(leading).length === 0 ? pair : new YamlPair({ ...pair, key: withCommentFields(pair.key, leading) });
		return trailing === undefined ? withLeading : withTrailingComment(withLeading, trailing, trailingOnKey);
	};

	const noteContentColumn = (offset: number): void => {
		if (contentColumn < 0 && offset >= 0) contentColumn = lineCol(text, offset).column;
	};

	/** Join pending parts: `\n` between lines, an extra `\n` per embedded blank. */
	const joinPending = (parts: ReadonlyArray<PendingComment>): string | undefined => {
		if (parts.length === 0) return undefined;
		let out = (parts[0] as PendingComment).text;
		for (let k = 1; k < parts.length; k++) {
			const part = parts[k] as PendingComment;
			out += part.blankAbove ? `\n\n${part.text}` : `\n${part.text}`;
		}
		return out;
	};

	/** The pending comment fields for the pair being constructed, then reset. */
	const takePendingFields = (anchorOffset: number): CommentFields => {
		let commentBefore = joinPending(pending);
		// The entries of a flow collection may share a line, and the blank line above it stands above the first one alone.
		const opensLine =
			anchorOffset >= 0 && (isOwnLineAt(text, anchorOffset) || isAfterIndicatorOnly(text, anchorOffset));
		const isBlankAbove = opensLine && hasBlankLineAbove(text, anchorOffset);
		const last = pending.at(-1);
		if (commentBefore !== undefined && last !== undefined) {
			// A blank line between the comment run and the node embeds as a
			// trailing empty line in the comment string (reference parity).
			if (isBlankAbove || hasBlankLineBelow(text, last.offset)) commentBefore += "\n";
		} else if (isBlankAbove && lastEnd >= 0 && isDividedFrom(text, lastNode, anchorOffset)) {
			pendingSpace = true;
		}
		const fields: CommentFields = {
			...(commentBefore !== undefined ? { commentBefore } : {}),
			...(pendingSpace ? { spaceBefore: true } : {}),
		};
		pending = [];
		pendingSpace = false;
		return fields;
	};

	while (i < items.length) {
		const item = items[i];
		if (!item) {
			i++;
			continue;
		}
		if (item.kind === "comment") {
			const cOff = item.offset ?? -1;
			const cText = item.comment ?? "";
			// Own-line vs trailing is decided purely from the comment's own
			// line (content before it or not) — span-based checks mislead when
			// a preceding block collection's span over-extends.
			// An indicator-only prefix (`? # c`, `- # c`) still means the node is
			// below, so the comment LEADS it rather than trailing the entry
			// before it.
			// But behind the `:` of the entry before it, which has no value on that line, it is that entry's; and behind a
			// `?` or a property that waits for its node it is that node's.
			const ownLine =
				cOff < 0 ||
				item.leads === true ||
				isOwnLineAt(text, cOff) ||
				(isAfterIndicatorOnly(text, cOff) && !(lastSep >= 0 && sameLine(text, lastSep, cOff)));
			if (!ownLine && pairs.length > 0 && pending.length === 0) {
				// Trailing: content precedes the comment on its line, so it belongs
				// to the node that owns that line — the value when there is one,
				// otherwise the key (divergence 1 in comments.ts). Behind the comma
				// of a flow collection others may stand above it, and it stays
				// below them.
				const last = pairs[pairs.length - 1];
				if (last) {
					// An empty value has no text on the line of the `:` either.
					const isBehindSep =
						isSepOfEntry &&
						last.value !== null &&
						isEmptyNode(last.value) &&
						text.slice(lastSep + 1, cOff).trim() === "";
					pairs[pairs.length - 1] = isBehindSep
						? new YamlPair({ ...last, comment: joinComments(last.comment, cText) })
						: withTrailingComment(last, cText);
				}
			} else {
				// Own-line: attribute forward to the next pair. A blank line
				// before the FIRST comment of a run becomes spaceBefore; a
				// blank line WITHIN the run embeds as an empty line in the
				// joined comment string (reference parity).
				const blankAbove = cOff >= 0 && hasBlankLineAbove(text, cOff);
				if (blankAbove && pending.length === 0 && lastEnd >= 0 && isDividedFrom(text, lastNode, cOff)) {
					pendingSpace = true;
				}
				const isDivided = isDividedFromComment(text, pending.at(-1)?.offset, cOff);
				pending.push({ text: cText, offset: cOff, blankAbove: isDivided });
			}
			i++;
			continue;
		}
		if (item.kind === "node" || item.kind === "key" || item.kind === "value-sep") {
			let keyNode = item.node;
			const isExplicit = item.explicit === true || (item.kind === "key" && keyNode === undefined);
			// A `:` with no key in front of it has an empty one, which stands at the `:` so that a diagnostic about the key
			// has a position.
			if (item.kind === "value-sep") {
				keyNode = new YamlScalar({ value: null, style: "plain", offset: item.offset ?? 0, length: 0 });
			} else i++;
			// For explicit key markers (? in flow), consume the next node as the key
			if (item.kind === "key" && !keyNode) {
				for (; items[i]?.kind === "comment"; i++) {
					const { comment = "", offset = -1 } = items[i] as SemanticItem;
					const blankAbove = isDividedFromComment(text, pending.at(-1)?.offset, offset);
					pending.push({ text: comment, offset, blankAbove });
				}
				if (i < items.length && items[i]?.kind === "node") {
					keyNode = items[i]?.node;
					i++;
				}
			}
			// Where the entry opens: at its `?`, or else at its key.
			const opensAt = item.offset ?? (keyNode ? openingOffset(text, keyNode.offset, propertiesOf(keyNode)) : -1);
			if (keyNode) noteContentColumn(opensAt);
			const pendingFields = takePendingFields(opensAt);
			// Comments between key and value-sep (e.g., ? key # comment\n: value)
			// attach to the pair's trailing comment, but for the key's own.
			let ofKey: string | undefined;
			let pairTrailing: string | undefined;
			let afterComments = i;
			while (items[afterComments]?.kind === "comment") afterComments++;
			const keyEnd = keyNode ? contentEnd(text, keyNode) : opensAt;
			const hasValue = items[afterComments]?.kind === "value-sep";
			while (i < items.length && items[i]?.kind === "comment") {
				// With no `:` below, only a comment on the line that the key ends on is the entry's.
				if (!hasValue && !sameLineSpan(text, keyEnd, items[i]?.offset ?? -1)) break;
				const { comment, offset = -1 } = items[i] as SemanticItem;
				if (keyNode !== undefined && ownsComment(keyNode, sameLineSpan(text, keyEnd, offset)))
					ofKey = joinOptional(ofKey, comment);
				else pairTrailing = joinOptional(pairTrailing, comment);
				i++;
			}
			if (keyNode !== undefined && ofKey !== undefined) keyNode = withCommentBehind(keyNode, ofKey);
			const keyOrNull = (): YamlNode =>
				keyNode ?? new YamlScalar({ value: null, style: "plain" as ScalarStyle, offset: 0, length: 0 });
			// Look for value-sep
			if (i < items.length && items[i]?.kind === "value-sep") {
				const sepOffset = items[i]?.offset ?? (keyNode ? nodeEnd(keyNode) : 0);
				i++; // skip value-sep
				lastSep = sepOffset;
				isSepOfEntry = isExplicit || !keyIsSimple(keyNode);
				const valueResult = consumeValueNode(items, i, text, sepOffset) ?? {
					node: null,
					nextIdx: i,
					leadingComments: [],
					sameLineComments: [],
				};
				// Comments between the `:` and the value: same-line comments
				// are the entry's; own-line comments lead the value node.
				const behindColon =
					valueResult.sameLineComments.length > 0 ? valueResult.sameLineComments.join("\n") : undefined;
				let valNode = valueResult.node;
				if (valNode !== null && valueResult.leadingComments.length > 0) {
					valNode = withCommentFields(valNode, { commentBefore: valueResult.leadingComments.join("\n") });
				}
				// The line of the `:` belongs to the entry below a `?`, which a key that is no simple one is written with, and
				// to the key otherwise. A comment in front of the `:` goes there too where the key has no line for it, and a
				// value that takes further lines or has a comment of its own has none either.
				let ofEntry: string | undefined;
				if (!keyIsSimple(keyNode)) {
					const isOfEntry =
						behindColon !== undefined ||
						valNode === null ||
						isEmptyNode(valNode) ||
						valNode.commentBefore !== undefined ||
						valNode.comment !== undefined ||
						holdsComment(valNode) ||
						!sameLineSpan(text, valNode.offset, nodeEnd(valNode));
					if (isOfEntry) {
						ofEntry = joinOptional(pairTrailing, behindColon);
						pairTrailing = undefined;
					}
				} else if (isExplicit) ofEntry = behindColon;
				else pairTrailing = joinOptional(pairTrailing, behindColon);
				pairs.push(
					pushPair(
						new YamlPair({
							key: keyOrNull(),
							value: valNode,
							...(ofEntry !== undefined ? { comment: ofEntry } : {}),
						}),
						pendingFields,
						pairTrailing,
						// Decided from the COMPOSED value: when it does not sit on
						// the `:` line, that line belongs to the key — but only in
						// implicit `key: value` form. A complex key renders as
						// `? key` / `: value`, where the `:` line is not the key's
						// line at all, so the comment stays with the value there.
						keyIsSimple(keyNode) &&
							(valNode === null ||
								(isExplicit && isEmptyNode(valNode)) ||
								valNode.comment !== undefined ||
								holdsComment(valNode) ||
								!sameLineSpan(text, sepOffset, valNode.offset) ||
								(valNode instanceof YamlMap || valNode instanceof YamlSeq ? valNode.style === "block" : false)),
					),
				);
				i = valueResult.nextIdx;
				lastEnd = valNode ? nodeEnd(valNode) : sepOffset + 1;
				lastNode = valNode ?? undefined;
			} else {
				// Key with no value
				pairs.push(pushPair(new YamlPair({ key: keyOrNull(), value: null }), pendingFields, pairTrailing));
				lastEnd = keyNode ? nodeEnd(keyNode) : lastEnd;
				if (keyNode) lastNode = keyNode;
			}
			continue;
		}
		i++;
	}
	// Own-line comments after the last pair: terminal comments at (or beyond)
	// the mapping's content column become the collection's trailing comment;
	// from the first SHALLOWER one on they belong to an outer scope and escape
	// (a column-0 `# tail` after a nested block documents the next outer key).
	// A blank line between the last pair and the terminal run embeds as a
	// LEADING empty line in the joined string — the mirror of the
	// trailing-blank embed on a `commentBefore` run.
	if (pending.length === 0) return undefined;
	const withLeadingBlank = (parts: ReadonlyArray<PendingComment>): string | undefined => {
		const joined = joinPending(parts);
		const first = parts[0];
		return joined !== undefined &&
			first !== undefined &&
			lastEnd >= 0 &&
			first.offset >= 0 &&
			isDividedFrom(text, lastNode, first.offset)
			? `\n${joined}`
			: joined;
	};
	return withLeadingBlank(escaped === undefined ? pending : partitionByColumn(pending, contentColumn, text, escaped));
}

/**
 * The comments below the last entry of a collection whose entries stand at
 * `column` that are its own. The first one at a shallower column belongs to an
 * outer scope, and so does every one below that, whatever its column: they are
 * pushed to `escaped`, so the comments keep their order.
 */
function partitionByColumn<T extends EscapedComment>(
	parts: ReadonlyArray<T>,
	column: number,
	text: string,
	escaped: Array<EscapedComment>,
): ReadonlyArray<T> {
	const from = parts.findIndex(({ offset }) => offset >= 0 && lineCol(text, offset).column < column);
	if (from < 0) return parts;
	for (const { text: comment, offset } of parts.slice(from)) escaped.push({ text: comment, offset });
	return parts.slice(0, from);
}

/**
 * True when a key renders in implicit `key: value` form, so the `:` sits on
 * the key's own line. A multi-line or block-scalar key forces the explicit
 * `? key` / `: value` spelling, where the `:` gets a line of its own.
 */
function keyIsSimple(keyNode: YamlNode | undefined): boolean {
	// An alias key emits in implicit form (`*x : value`), so it owns its line
	// exactly as a plain scalar key does and can carry a trailing comment.
	if (keyNode instanceof YamlAlias) return true;
	if (keyNode instanceof YamlMap || keyNode instanceof YamlSeq) return keyNode.items.length === 0;
	if (!(keyNode instanceof YamlScalar)) return false;
	if (typeof keyNode.value === "string" && keyNode.value.includes("\n")) return false;
	return keyNode.style !== "block-literal" && keyNode.style !== "block-folded";
}

/**
 * True where a comment ahead of the `:` is the own one of a key that needs a
 * `?`. Behind the bracket of a flow collection each one is. A plain or a quoted
 * text owns the one on the line it ends on (`isOnLastLine`) and no more: it may
 * be written as a block scalar, which has room for a comment on the line of its
 * header only. A block scalar ends in its text, and a block collection owns
 * none.
 */
const ownsComment = (key: YamlNode, isOnLastLine: boolean): boolean =>
	key instanceof YamlScalar ? !keyIsSimple(key) && isOnLastLine : !(key instanceof YamlAlias) && key.style === "flow";

/** True for a node that holds nothing, no anchor or tag either: what an entry with no value may have for one. */
const isEmptyNode = (node: YamlNode): boolean =>
	node instanceof YamlScalar && node.length === 0 && node.tag === undefined && node.anchor === undefined;

interface ConsumedValue {
	node: YamlNode | null;
	nextIdx: number;
	/** Comments on the value-sep's line, before the value. */
	sameLineComments: string[];
	/** Own-line comments between the value-sep and the value; an empty entry is a blank line after the first of them. */
	leadingComments: string[];
}

/**
 * Whether `node`, the first one behind the `:` at `sepOffset`, is the key of
 * the next pair: it stands on a later line, and has a `:` of its own on its
 * line. A `:` on a line below the node opens an entry with an empty key.
 */
function isNextKey(text: string, sepOffset: number, node: YamlNode, next: SemanticItem | undefined): boolean {
	return (
		next?.kind === "value-sep" &&
		next.offset !== undefined &&
		!sameLine(text, sepOffset, node.offset) &&
		sameLine(text, node.offset, next.offset)
	);
}

function consumeValueNode(
	items: SemanticItem[],
	startIdx: number,
	text: string,
	sepOffset: number,
): ConsumedValue | null {
	// Peek past comments to the first node WITHOUT consuming it: a node
	// on a LATER line than our `:` that is immediately followed by its own
	// value-sep is the next pair's KEY, not this pair's value — the pending
	// pair's value is empty/null (`key:\nother: 1` composed `other` as
	// the value of `key` and then paired the orphaned `:` with an empty key).
	// Same-line nodes stay consumed so `a: b: c: d` keeps its original,
	// error-flagged pairing (ZCZ6).
	// The comments on lines of their own are not consumed, so they re-enter the
	// main loop and attribute to the surrounding pairs as usual.
	const sameLineComments: string[] = [];
	let i = startIdx;
	for (; items[i]?.kind === "comment" && sameLineSpan(text, sepOffset, items[i]?.offset ?? sepOffset); i++) {
		sameLineComments.push(items[i]?.comment ?? "");
	}
	const endOfLineComments = i;
	let peek = i;
	while (items[peek]?.kind === "comment") peek++;
	const candidate = peek < items.length ? items[peek] : undefined;
	if (
		candidate?.kind === "node" &&
		candidate.node !== undefined &&
		isNextKey(text, sepOffset, candidate.node, items[peek + 1])
	) {
		return { node: null, nextIdx: endOfLineComments, sameLineComments, leadingComments: [] };
	}
	const leadingComments: string[] = [];
	// Index of the first OWN-LINE comment after the `:` — the rewind point when
	// it turns out no value node follows.
	let firstOwnLineIdx = -1;
	while (i < items.length) {
		const item = items[i];
		if (!item) break;
		if (item.kind === "comment") {
			if (firstOwnLineIdx < 0) firstOwnLineIdx = i;
			else if (item.offset !== undefined && isDividedFromComment(text, items[i - 1]?.offset ?? -1, item.offset)) {
				leadingComments.push("");
			}
			leadingComments.push(item.comment ?? "");
			i++;
			continue;
		}
		if (item.kind === "node") {
			// Whether the value shares the `:` line decides who owns that line's
			// comment slot: the VALUE when it ends there (`a: 1 # t`), the KEY
			// when the value sits below (`a: # kc`). Keeping the two apart is
			// what lets both source shapes round-trip — a key-line comment and a
			// comment on its own line above the value are different bytes and
			// must stay different fields.
			const { node } = item;
			if (leadingComments.length > 0 && node && hasBlankLineAboveNode(text, node, items[i - 1]?.offset)) {
				leadingComments.push("");
			}
			return { node: item.node ?? null, nextIdx: i + 1, sameLineComments, leadingComments };
		}
		break;
	}
	// No value node follows, so these own-line comments never had a value
	// to lead — they belong to the enclosing mapping (its terminal comment run,
	// or the next pair's `commentBefore`). Consuming them here dropped them on
	// the floor, because the caller can only attach `leadingComments` to a value
	// node that exists. Rewind to the first of them and let the caller's own
	// forward-attribution and terminal column partition decide. Same-line
	// comments stay consumed — they are the pair's trailing comment.
	if (firstOwnLineIdx >= 0) {
		return { node: null, nextIdx: firstOwnLineIdx, sameLineComments, leadingComments: [] };
	}
	return i > startIdx ? { node: null, nextIdx: i, sameLineComments, leadingComments } : null;
}

/**
 * Canonical duplicate-key identity for a scalar key. Two keys collide only if
 * they are the same YAML node: same type *and* value. Resolved JS values alone
 * are ambiguous for numbers — `!!int 1` and `!!float 1.0` both become the JS
 * number `1` yet are distinct keys — so the number branch disambiguates int
 * from float via the source form (or an explicit tag). String/bool/null keys
 * are distinguished by their type prefix, so `1` (int) never collides with
 * `"1"` (string) or `true`.
 */
export function keyIdentity(key: YamlScalar, text: string): string {
	const v = key.value;
	if (v === null) return "null";
	switch (typeof v) {
		case "boolean":
			return `b:${v}`;
		case "string":
			return `s:${v}`;
		case "bigint":
			return `i:${v.toString()}`;
		case "number": {
			const raw = text.slice(key.offset, key.offset + key.length);
			let kind = classifyPlainNumeric(raw);
			if (key.tag !== undefined) {
				if (key.tag.includes("float")) kind = "float";
				else if (key.tag.includes("int")) kind = "int";
			}
			return `${kind === "float" ? "f" : "i"}:${v}`;
		}
		default:
			return `o:${String(v)}`;
	}
}

export function checkDuplicateKeys(pairs: YamlPair[], state: ComposerState): void {
	const seen = new Set<string>();
	for (const pair of pairs) {
		if (pair.key instanceof YamlScalar) {
			const id = keyIdentity(pair.key, state.text);
			if (seen.has(id)) {
				state.warnings.push({
					code: "DuplicateKey",
					message: `Duplicate key: ${String(pair.key.value)}`,
					offset: pair.key.offset,
					length: pair.key.length,
				});
			}
			seen.add(id);
		}
	}
}

const MULTILINE_STYLES: ReadonlySet<string> = new Set(["single-quoted", "double-quoted", "flow"]);
const LINE_BREAK = /[\n\r]/;

/**
 * Validate that implicit mapping keys do not span multiple lines.
 * YAML 1.2 §7.4.2 requires implicit keys to fit on a single line.
 */
export function checkMultilineImplicitKeys(
	pairs: readonly YamlPair[],
	state: ComposerState,
	items: readonly SemanticItem[],
	context: "block" | "flow",
): void {
	// By offset: a key with comments is rebuilt, so the pair may not hold the item's node.
	let explicit: ReadonlySet<number | undefined> | undefined;
	const isFlow = context === "flow";
	for (const pair of pairs) {
		const key = pair.key;
		// Quoted scalars and flow collections (C2SP) hold the line breaks of their
		// source, and between brackets so does a plain scalar, which ends with its
		// line in block context. An explicit key may span several lines (M5DY).
		if (key._tag === "YamlAlias" || !(MULTILINE_STYLES.has(key.style) || (isFlow && key.style === "plain"))) continue;
		const keySource = state.text.slice(key.offset, key.offset + key.length);
		if (!LINE_BREAK.test(keySource)) continue;
		explicit ??= new Set(items.filter((item) => item.explicit).map((item) => item.node?.offset));
		if (explicit.has(key.offset)) continue;
		state.errors.push({
			code: "UnexpectedToken",
			message: "Implicit mapping key must not span multiple lines",
			offset: key.offset,
			length: key.length,
		});
	}

	// In flow context, also check if key and value-sep (:) are on different lines
	if (!isFlow) return;
	for (let i = 0; i < items.length; i++) {
		const item = items[i];
		if (!item) continue;
		if (item.kind !== "node" && item.kind !== "key") continue;
		const node = item.node;
		if (node?._tag !== "YamlScalar" || node.length === 0) continue;
		// Look ahead for value-sep
		let j = i + 1;
		while (j < items.length && items[j]?.kind === "comment") j++;
		const next = items[j];
		if (next?.kind !== "value-sep" || next.offset === undefined) continue;
		const keyEndLine = lineCol(state.text, node.offset + node.length - 1).line;
		const sepLine = lineCol(state.text, next.offset).line;
		if (keyEndLine !== sepLine) {
			state.errors.push({
				code: "UnexpectedToken",
				message: "Implicit mapping key and value indicator must be on the same line",
				offset: node.offset,
				length: node.length,
			});
		}
	}
}

/**
 * Check for non-trivial CST content on the same line after a completed value node.
 * Used to detect trailing content after quoted scalars and flow collections.
 * Skips if the next non-trivia content is a ":" (value-sep), since that means
 * this node is actually a key, not a value.
 */
export function checkTrailingContentOnSameLine(
	children: readonly CstNode[],
	startIdx: number,
	valueNode: CstNode,
	state: ComposerState,
): void {
	const valueEnd = valueNode.offset + valueNode.length;
	for (let j = startIdx; j < children.length; j++) {
		const next = children[j];
		if (!next) continue;
		if (next.type === "newline") break;
		if (next.type === "comment") break; // comments are allowed
		if (next.type === "whitespace") {
			if (next.source === ":") break; // this scalar is a key, not a value
			if (next.source.trim() === "") continue;
		}
		// Non-trivial content — check if on same line
		if (sameLine(state.text, valueEnd - 1, next.offset)) {
			state.errors.push({
				code: "UnexpectedToken",
				message: "Trailing content after value on same line",
				offset: next.offset,
				length: next.length,
			});
		}
		break;
	}
}

/**
 * An implicit key has its `:` on its line, and what stands below a `:` is a
 * value only when it is deeper than the keys, or a list at their column.
 */
function validateEntryLayout(all: readonly SemanticItem[], state: ComposerState): void {
	const { text } = state;
	const items = all.filter((item) => item.kind !== "comment");
	// Every entry opens at the column of the first, and so does the `:` of an explicit one.
	let mapColumn = -1;
	const validateEntryColumn = (offset: number): void => {
		const { column } = lineCol(text, offset);
		if (mapColumn < 0) mapColumn = column;
		if (column === mapColumn) return;
		state.errors.push({
			code: "InvalidIndentation",
			message: "The entries of a block mapping must open at one column",
			offset,
			length: 1,
		});
	};
	const validateDeeper = (node: YamlNode, entryOffset: number): void => {
		// A list may open at the column of its entry.
		const column = lineCol(text, entryOffset).column - (isBlockSeq(node) ? 1 : 0);
		if (node.length === 0 || openingColumn(text, node.offset, propertiesOf(node)) > column) return;
		state.errors.push({
			code: "InvalidIndentation",
			message: "A key or a value on a line of its own must be indented deeper than its entry",
			offset: node.offset,
			length: node.length,
		});
	};
	for (let i = 0; i < items.length; i++) {
		const key = items[i]?.kind === "value-sep" ? undefined : items[i];
		if (key !== undefined) i++;
		const sep = items[i]?.kind === "value-sep" ? items[i]?.offset : undefined;
		const implicitKey = key?.explicit ? undefined : key?.node;
		if (implicitKey !== undefined && (sep === undefined || !sameLine(text, contentEnd(text, implicitKey), sep))) {
			state.errors.push({
				code: "UnexpectedToken",
				message: "An implicit mapping key has no value indicator on its line",
				offset: implicitKey.offset,
				length: implicitKey.length,
			});
			// The `:` below it has an empty key.
			i--;
			continue;
		}
		// The column of an explicit entry is that of its `?` and of its `:`.
		let entryOffset = sep;
		if (implicitKey !== undefined) {
			if (i > 1) validateKeyProperties(implicitKey, state);
			entryOffset = openingOffset(text, implicitKey.offset, propertiesOf(implicitKey));
		} else if (key?.node !== undefined && key.offset !== undefined) {
			validateEntryColumn(key.offset);
			validateDeeper(key.node, key.offset);
		}
		if (entryOffset !== undefined) validateEntryColumn(entryOffset);
		if (sep === undefined || entryOffset === undefined) {
			i--;
			continue;
		}
		const value = items[i + 1]?.node;
		if (value === undefined || isNextKey(text, sep, value, items[i + 2])) continue;
		i++;
		validateDeeper(value, entryOffset);
	}
}

const PROPERTY_ABOVE_ENTRY = "An anchor or a tag on a line above a mapping entry belongs to no node";

/** The properties of a key stand on its line: only those above the first key are the mapping's. */
function validateKeyProperties(key: YamlNode, state: ComposerState): void {
	const { tagRange, anchorRange } = propertiesOf(key);
	for (const range of [tagRange, anchorRange]) {
		if (range === undefined || sameLine(state.text, range.offset, key.offset)) continue;
		state.errors.push({ code: "UnexpectedToken", message: PROPERTY_ABOVE_ENTRY, ...range });
	}
}

function isBlockSeq(node: YamlNode): boolean {
	return node instanceof YamlSeq && node.style === "block";
}

/**
 * A `:` on the line where a value ends opens no entry. The value on the line
 * of an implicit key is a flow node or a scalar, never the key of another
 * mapping (`a: [1]: 1`, `a: *b : 1`), and one of several lines is no key at
 * all. The value of an explicit entry can be a mapping, and there the parser
 * gives it a node of its own.
 */
function validateOneValueSepOnLine(items: readonly SemanticItem[], valueSep: CstNode, state: ComposerState): void {
	const { text } = state;
	const last = items.at(-1);
	const value = last?.kind === "value-sep" ? undefined : last?.node;
	const before = value === undefined ? last : items.at(-2);
	if (before?.kind !== "value-sep" || before.offset === undefined) return;
	if (value === undefined) {
		if (!sameLine(text, before.offset, valueSep.offset)) return;
	} else {
		if (isNextKey(text, before.offset, value, { kind: "value-sep", offset: valueSep.offset })) return;
		if (!sameLine(text, contentEnd(text, value), valueSep.offset)) return;
	}
	state.errors.push({
		code: "UnexpectedToken",
		message: "A second value indicator on the line of an entry",
		offset: valueSep.offset,
		length: valueSep.length,
	});
}

/** The offset of the last character of a node's content. A collection's span can run into the line below it. */
function contentEnd(text: string, node: YamlNode): number {
	let end = node.offset + node.length - 1;
	while (end > node.offset && isBlank(text[end] ?? "")) end--;
	return end;
}

/** The parser puts a stray `]` or `}` between the first key of a mapping and the rest of it (`[a]]: 1`). */
function validateNothingBehindKey(key: YamlNode, end: number, state: ComposerState): void {
	const from = contentEnd(state.text, key) + 1;
	const at = state.text.slice(from, end).search(/[^ \t\r\n]/);
	if (at < 0) return;
	state.errors.push({
		code: "UnexpectedToken",
		message: "Unexpected content behind a mapping key",
		offset: from + at,
		length: 1,
	});
}

/**
 * A block collection on the line of the `-`, `?` or `:` it belongs to is indented
 * from it, by spaces only (YAML 1.2.2 production 185). A tab there may stand
 * in front of a flow node, a block scalar or a comment, which it separates.
 */
function validateNoTabBeforeCollection(
	indicator: CstNode,
	children: readonly CstNode[],
	idx: number,
	state: ComposerState,
): void {
	const { text } = state;
	let from = indicator.offset + indicator.length;
	while (text[from] === " ") from++;
	if (text[from] !== "\t") return;
	for (let j = idx + 1; j < children.length; j++) {
		const child = children[j];
		if (child === undefined || child.type === "newline" || child.type === "comment") return;
		const opens = child.type === "whitespace" && (child.source === "?" || child.source === ":");
		if (!opens && child.type !== "block-map" && child.type !== "block-seq") continue;
		if (!sameLine(text, from, child.offset)) return;
		state.errors.push({
			code: "TabIndentation",
			message: "Tab character cannot be used as indentation after an indicator",
			offset: from,
			length: 1,
		});
		return;
	}
}

/** Whether a CST node is the `?` explicit-key indicator. */
function isExplicitKeyIndicator(node: CstNode): boolean {
	return node.type === "whitespace" && node.source === "?";
}

/**
 * An anchor or tag cannot sit on the line of the `?` that opens a block
 * mapping (`&x ? a`): on that line only the entry's own key can take a
 * property, and it goes after the `?`. The mapping's properties go on a line
 * of their own.
 */
export function validatePropertyNotBeforeExplicitKey(
	property: CstNode,
	children: readonly CstNode[],
	idx: number,
	state: ComposerState,
): void {
	for (let j = idx + 1; j < children.length; j++) {
		const next = children[j];
		if (!next || next.length === 0) continue;
		// The next property looks for the same `?`: a look past it here would make a run of them quadratic.
		if (next.type === "anchor" || next.type === "tag") return;
		if (next.type === "whitespace" && next.source.trim() === "") continue;
		const first = next.type === "block-map" ? next.children?.find((c) => !isBlank(c.source)) : next;
		if (first !== undefined && isExplicitKeyIndicator(first) && sameLine(state.text, property.offset, first.offset)) {
			state.errors.push({
				code: "UnexpectedToken",
				message: "An anchor or tag cannot precede the '?' indicator on its line",
				offset: property.offset,
				length: property.length,
			});
		}
		return;
	}
}

/**
 * True when the property at `idx` stands at the mapping's key column and a key
 * follows it on its line (`a:\n&x b: 1`): it belongs to that key, so the entry
 * above has an empty value.
 */
function opensKeyOnLine(children: readonly CstNode[], idx: number, state: ComposerState, keyColumn: number): boolean {
	const property = children[idx];
	if (!property || lineCol(state.text, property.offset).column !== keyColumn) return false;
	let sawKey = false;
	// Each step reads only the text since the last one, so a run of properties is read once.
	let from = property.offset;
	for (let j = idx + 1; j < children.length; j++) {
		const next = children[j];
		if (!next || next.length === 0) continue;
		if (!sameLine(state.text, from, next.offset)) return false;
		from = next.offset;
		if (next.type === "anchor" || next.type === "tag") continue;
		if (next.type === "whitespace") {
			if (next.source === ":") return true;
			if (next.source.trim() === "") continue;
			return false;
		}
		if (sawKey) return false;
		sawKey = true;
	}
	return false;
}

/** The anchor and the tag of `node`. An alias takes none (YAML 1.2.2, production 104). */
const propertiesOf = (node: YamlNode): NodeMeta => (node instanceof YamlAlias ? {} : node);

/** The offset where the node at `offset` opens: its own, or that of the first property before it on its line. */
function openingOffset(text: string, offset: number, properties: NodeMeta): number {
	let start = offset;
	for (const range of [properties.tagRange, properties.anchorRange]) {
		if (range !== undefined && range.offset < start && sameLine(text, range.offset, offset)) start = range.offset;
	}
	return start;
}

function openingColumn(text: string, offset: number, properties: NodeMeta): number {
	return indentColumn(text, openingOffset(text, offset, properties));
}

/**
 * What stands on its line in front of a block collection: only spaces indent
 * one (YAML 1.2.2 production 63), and it is not the content of a `---` line
 * (200 and 208). One behind an indicator is checked at the indicator.
 */
function validateOpeningLine(offset: number, state: ComposerState): void {
	const { text } = state;
	const before = text.slice(text.lastIndexOf("\n", offset - 1) + 1, offset);
	if (/^ *\t[ \t]*$/.test(before)) {
		state.errors.push({
			code: "TabIndentation",
			message: "Tab character cannot be used as indentation of a block collection",
			offset: offset - before.length + before.indexOf("\t"),
			length: 1,
		});
	} else if (/^---[ \t]*$/.test(before)) {
		state.errors.push({
			code: "UnexpectedToken",
			message: "A block collection cannot open on the line of a document start (---)",
			offset,
			length: 1,
		});
	}
}

/**
 * G9HC, H7J7: anchor/tag in value position on a continuation line (not on
 * the same line as `:`) must be at a column strictly greater than the
 * parent key's column. Per YAML 1.2 §8.1.2, properties before a block
 * collection must be at indent n+1, where n is the parent key column.
 */
function validatePropertyContinuationColumn(
	property: CstNode,
	state: ComposerState,
	afterValueSep: boolean,
	lastValueSepOffset: number,
	parentKeyColumn: number,
): void {
	if (!afterValueSep) return;
	if (parentKeyColumn < 0) return;
	// On the same line as `:` is always OK.
	if (lastValueSepOffset >= 0 && sameLine(state.text, lastValueSepOffset, property.offset)) {
		return;
	}
	const col = lineCol(state.text, property.offset).column;
	if (col <= parentKeyColumn) {
		state.errors.push({
			code: "InvalidIndentation",
			message: "Property (anchor or tag) must be indented past the parent block",
			offset: property.offset,
			length: property.length,
		});
	}
}

// ---------------------------------------------------------------------------
// Compose block seq
// ---------------------------------------------------------------------------

export function composeBlockSeq(cst: CstNode, state: ComposerState, meta?: NodeMeta): YamlSeq {
	// Nesting-depth guard: unbounded recursion is a stack-overflow DoS vector.
	enterNesting(state, cst);
	try {
		return composeBlockSeqInner(cst, state, meta);
	} finally {
		exitNesting(state);
	}
}

function composeBlockSeqInner(cst: CstNode, state: ComposerState, meta?: NodeMeta): YamlSeq {
	const children = cst.children ?? [];
	const rawItems: YamlNode[] = [];
	const properties = new PendingProperties(state);
	let sawEntry = false;
	const dashColumn = lineCol(state.text, cst.offset).column;
	const openingAt = openingOffset(state.text, cst.offset, meta ?? {});
	validateOpeningLine(openingAt, state);
	// SY6V: the properties of a list stand on a line above it (YAML 1.2.2 productions 185 and 200).
	if (openingAt < cst.offset) {
		state.errors.push({
			code: "UnexpectedToken",
			message: "Block sequence entry indicator '-' cannot follow an anchor or tag on the same line",
			offset: cst.offset,
			length: 1,
		});
	}

	// Comment attribution, mirroring buildPairs: own-line comments
	// attach forward to the next item as `commentBefore`; a comment on the
	// same line as the end of the previous item attaches as its trailing
	// `comment`; a blank line before an item sets `spaceBefore`; terminal
	// leftovers at (or beyond) the sequence's indent become its trailing
	// comment, SHALLOWER ones escape to the outer scope.
	interface PendingSeqComment {
		text: string;
		offset: number;
		blankAbove: boolean;
	}
	let pending: PendingSeqComment[] = [];
	let pendingSpace = false;
	let lastItemEnd = -1;
	// The last pushed item node — the anchor for the keep-chomp blank-line
	// gate (a blank inside a `|+` item's span is VALUE, not style).
	let lastItemNode: YamlNode | undefined;
	// How many comments waited when the last `-` came, and whether a blank line did: the others stand behind it.
	let pendingAtDash = 0;
	let spaceAtDash = false;
	let dashEnd = -1;
	const joinPending = (parts: ReadonlyArray<PendingSeqComment>): string | undefined => {
		if (parts.length === 0) return undefined;
		let out = (parts[0] as PendingSeqComment).text;
		for (let k = 1; k < parts.length; k++) {
			const part = parts[k] as PendingSeqComment;
			out += part.blankAbove ? `\n\n${part.text}` : `\n${part.text}`;
		}
		return out;
	};
	const acceptOwnLineComment = (cText: string, cOff: number): void => {
		const blankAbove = cOff >= 0 && hasBlankLineAbove(state.text, cOff);
		if (blankAbove && pending.length === 0 && lastItemEnd >= 0 && isDividedFrom(state.text, lastItemNode, cOff)) {
			pendingSpace = true;
		}
		const isDivided = isDividedFromComment(state.text, pending.at(-1)?.offset, cOff);
		pending.push({ text: cText, offset: cOff, blankAbove: isDivided });
	};
	const items = {
		get length(): number {
			return rawItems.length;
		},
		push(node: YamlNode): void {
			let commentBefore = joinPending(pending);
			const last = pending.at(-1);
			// The place of an empty item with no anchor and no tag is that of its `-`, which is looked at there.
			const isWritten =
				node.length > 0 || (node instanceof YamlScalar && (node.anchor !== undefined || node.tag !== undefined));
			const isBlankAbove = isWritten && hasBlankLineAboveNode(state.text, node, last?.offset);
			if (commentBefore !== undefined && last !== undefined) {
				if (isBlankAbove || hasBlankLineBelow(state.text, last.offset)) commentBefore += "\n";
			} else if (isBlankAbove && lastItemEnd >= 0 && isDividedFrom(state.text, lastItemNode, nodeStart(node))) {
				pendingSpace = true;
			}
			let decorated = node;
			if (commentBefore !== undefined || pendingSpace) {
				decorated = withCommentFields(node, {
					...(commentBefore !== undefined ? { commentBefore } : {}),
					...(pendingSpace ? { spaceBefore: true } : {}),
				});
			}
			pending = [];
			pendingSpace = false;
			rawItems.push(decorated);
			lastItemEnd = node.offset + node.length;
			lastItemNode = node;
			// Re-inject comments escaped by a nested compose — see pushNode.
			if (state.escapedComments.length > 0) {
				for (const ec of state.escapedComments) acceptOwnLineComment(ec.text, ec.offset);
				state.escapedComments.length = 0;
			}
		},
	};

	/** An entry that holds nothing but the properties read for it. The comments behind its `-` do not lead it. */
	const pushEmpty = (offset: number): void => {
		const node = makeEmptyScalar(properties.take(), offset, state);
		const from = hasMeta(node) ? nodeStart(node) : -1;
		// One above its anchor or its tag does.
		const at = pending.findIndex((comment, i) => i >= pendingAtDash && comment.offset > from);
		const behind = at < 0 ? [] : pending.splice(at);
		if (pending.length === pendingAtDash) pendingSpace = spaceAtDash;
		items.push(node);
		for (const comment of behind) acceptComment(comment.text, comment.offset);
	};
	const acceptComment = (cText: string, cOff: number): void => {
		const prev = rawItems[rawItems.length - 1];
		// Behind the `-` of an entry with no content it is that entry's.
		if (prev !== undefined && !sawEntry && !isOwnLineAt(state.text, cOff)) {
			rawItems[rawItems.length - 1] = withCommentBehind(prev, cText);
		} else acceptOwnLineComment(cText, cOff);
	};

	for (let ci = 0; ci < children.length; ci++) {
		const child = children[ci];
		if (!child) continue;
		if (child.type === "newline") {
			properties.lineBreak();
			continue;
		}
		if (child.type === "comment") {
			acceptComment(rawCommentText(child.source), child.offset);
			continue;
		}
		if (SEQ_ENTRY_CONTENT.has(child.type) && indentColumn(state.text, child.offset) <= dashColumn) {
			state.errors.push({
				code: "InvalidIndentation",
				message: "The content of a sequence entry must be indented deeper than its -",
				offset: child.offset,
				length: child.length,
			});
		}
		if (child.type === "whitespace") {
			// "-" is the sequence entry indicator
			if (child.source.trim() === "-") {
				// If we saw a previous entry with no content, push null. Any
				// pending anchor/tag belongs to that empty scalar (e.g. `- &a\n- b`
				// anchors the first entry, not the second).
				if (sawEntry) {
					sawEntry = false;
					pushEmpty(dashEnd);
				}
				sawEntry = true;
				dashEnd = child.offset + 1;
				pendingAtDash = pending.length;
				if (pending.length === 0 && lastItemEnd >= 0 && isDividedFrom(state.text, lastItemNode, child.offset)) {
					pendingSpace = true;
				}
				spaceAtDash = pendingSpace;
				validateNoTabBeforeCollection(child, children, ci, state);
			} else if (child.source.trim() !== "") {
				// A `:` left of the entry above, which no mapping took.
				state.errors.push({
					code: "UnexpectedToken",
					message: `Unexpected content: ${child.source}`,
					offset: child.offset,
					length: child.length,
				});
			}
			continue;
		}
		if (child.type === "error") {
			state.errors.push({
				code: "UnexpectedToken",
				message: `Unexpected content: ${child.source.trim() || "(empty)"}`,
				offset: child.offset,
				length: child.length,
			});
			continue;
		}
		// Only a `-` opens an entry, and an entry holds one node.
		if (!sawEntry) {
			state.errors.push({
				code: "UnexpectedToken",
				message: "Content after a sequence entry without a - indicator",
				offset: child.offset,
				length: child.length,
			});
			sawEntry = true;
		}
		if (child.type === "anchor" || child.type === "tag") {
			validatePropertyNotBeforeExplicitKey(child, children, ci, state);
			properties.add(child);
			continue;
		}
		if (child.type === "flow-scalar" || child.type === "block-scalar") {
			// Look ahead: if followed by a block-map sibling, this scalar is
			// the first key of an implicit mapping (e.g., "- name: value")
			const nextSig = findNextSignificantChild(children, ci + 1, true);
			const nextSigChild = nextSig !== null ? children[nextSig] : undefined;
			if (nextSig !== null && nextSigChild && nextSigChild.type === "block-map") {
				const { map: mapMeta, key: keyMeta } = properties.takeForMapping();
				const keyScalar = makeScalar(child, state, keyMeta);
				const map = composeBlockMap(nextSigChild, state, keyScalar, mapMeta);
				sawEntry = false;
				items.push(map);
				ci = nextSig;
				continue;
			}
			// Merge consecutive plain scalars in same entry (multi-line plain scalar)
			// Uses collectMultilinePlainScalar to also handle continuation lines
			// where the lexer mis-tokenized content as anchors, tags, block-seq, etc. (AB8U)
			if (child.type === "flow-scalar" && getScalarStyle(child) === "plain") {
				const {
					value: merged,
					nextIdx: mergeEnd,
					partsCount,
					endOffset,
				} = collectMultilinePlainScalar(children, ci, dashColumn + 1, state.text);
				if (partsCount > 1) {
					// Span the whole folded scalar, as in the value position above.
					validateScalarLines({ offset: child.offset, length: endOffset - child.offset }, state, dashColumn);
					const scalar = makePlainScalar(merged, child.offset, endOffset - child.offset, state, properties.take());
					sawEntry = false;
					items.push(scalar);
					ci = mergeEnd - 1;
					continue;
				}
			}
			if (child.type === "flow-scalar") validateScalarLines(child, state, dashColumn);
			const scalar = makeScalar(child, state, properties.take());
			sawEntry = false;
			items.push(scalar);
			continue;
		}
		if (child.type === "alias" || child.type === "flow-map" || child.type === "flow-seq") {
			sawEntry = false;
			const next = findNextSignificantChild(children, ci + 1, true);
			const nextChild = next !== null ? children[next] : undefined;
			if (next !== null && nextChild?.type === "block-map") {
				const { map, key } = properties.takeForMapping();
				items.push(composeBlockMap(nextChild, state, composeFlowNode(child, state, key, dashColumn), map));
				ci = next;
				continue;
			}
			items.push(composeFlowNode(child, state, properties.take(), dashColumn));
			// In block-seq, flow collections are always entry values, check for trailing
			if (child.type !== "alias") checkTrailingContentOnSameLine(children, ci + 1, child, state);
			continue;
		}
		if (child.type === "block-map") {
			const map = composeNestedBlockMap(child, state, properties);
			sawEntry = false;
			items.push(map);
			continue;
		}
		if (child.type === "block-seq") {
			const seq = composeBlockSeq(child, state, properties.take());
			sawEntry = false;
			items.push(seq);
		}
	}
	// Flush trailing entry with no content as null, or as the empty scalar its anchor or tag is for (`- !!str`)
	if (sawEntry || properties.waiting) {
		sawEntry = false;
		pushEmpty(cst.offset + cst.length);
	}

	// Own-line comments after the last item: terminal comments at (or beyond)
	// the sequence's indent become its trailing comment; from the first
	// shallower one on they escape to the outer scope. A blank line between the
	// last item and the terminal run embeds as a LEADING empty line —
	// mirroring buildPairs.
	const withLeadingBlank = (parts: ReadonlyArray<PendingSeqComment>): string | undefined => {
		const joined = joinPending(parts);
		const first = parts[0];
		return joined !== undefined &&
			first !== undefined &&
			lastItemEnd >= 0 &&
			first.offset >= 0 &&
			isDividedFrom(state.text, lastItemNode, first.offset)
			? `\n${joined}`
			: joined;
	};
	let seqTrailing: string | undefined;
	if (pending.length > 0) {
		seqTrailing = withLeadingBlank(partitionByColumn(pending, dashColumn, state.text, state.escapedComments));
	}
	const seqEnd = trimDisownedTrailingComments(state.text, cst.offset, cst.offset + cst.length, state.escapedComments);
	const seq = new YamlSeq({
		items: rawItems,
		style: "block" as CollectionStyle,
		offset: cst.offset,
		length: seqEnd - cst.offset,
		...propertyProps(meta),
		...(seqTrailing !== undefined ? { comment: seqTrailing } : {}),
	});

	if (meta?.anchor) registerAnchor(seq, meta.anchor, state, cst.offset);
	return seq;
}

// ---------------------------------------------------------------------------
// Flat block map helpers (for document children without block-map wrapper)
// ---------------------------------------------------------------------------

/**
 * Compose a block map from flat document children (no block-map wrapper node).
 * This happens in multi-document scenarios where the parser doesn't create a block-map node.
 */
export function composeFlatBlockMap(
	children: readonly CstNode[],
	startIdx: number,
	parentCst: CstNode,
	state: ComposerState,
	externalFirstKey: YamlNode,
	meta?: NodeMeta,
): YamlMap {
	// Collect the remaining children into semantic items
	const remainingChildren = children.slice(startIdx);
	const items = flattenBlockMapChildren(remainingChildren, state);
	items.unshift({ kind: "key", node: externalFirstKey });

	const pairs: YamlPair[] = [];
	const trailingComment = buildPairs(items, pairs, state.text, state.escapedComments);

	if (state.options.uniqueKeys) checkDuplicateKeys(pairs, state);
	checkMultilineImplicitKeys(pairs, state, items, "block");

	const offset = "offset" in externalFirstKey ? (externalFirstKey as YamlScalar).offset : parentCst.offset;
	const end = trimDisownedTrailingComments(
		state.text,
		offset,
		parentCst.offset + parentCst.length,
		state.escapedComments,
	);

	const map = new YamlMap({
		items: pairs,
		style: "block" as CollectionStyle,
		offset,
		length: end - offset,
		...propertyProps(meta),
		...(trailingComment !== undefined ? { comment: trailingComment } : {}),
	});

	if (meta?.anchor) registerAnchor(map, meta.anchor, state, offset);
	return map;
}
