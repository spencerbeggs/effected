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
	blankAboveIsKeepChompContent,
	hasBlankLineAbove,
	isAfterIndicatorOnly,
	isOwnLineAt,
	joinComments,
	rawCommentText,
	sameLineSpan,
	withCommentFields,
} from "./comments.js";
import { PendingProperties } from "./properties.js";
import {
	blockMapStartsWithValueSep,
	classifyPlainNumeric,
	collectMultilineKey,
	collectMultilinePlainScalar,
	findNextContentInList,
	findNextSignificantChild,
	findValueSepOffset,
	getScalarStyle,
	hasEntryIndicatorBetween,
	hasValueSepAfterInList,
	hasValueSepThroughPlainScalars,
	makeEmptyScalar,
	makePlainScalar,
	makeScalar,
} from "./scalars.js";
import type { ComposerState, NodeMeta } from "./state.js";
import {
	enterNesting,
	exitNesting,
	hasMeta,
	hasNonWhitespaceBeforeOnLine,
	lineCol,
	lineIndentColumn,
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
	validateOpeningLine(
		externalFirstKey === undefined
			? blockMapCst.offset
			: openingOffset(state.text, externalFirstKey.offset, externalFirstKey),
		state,
	);

	// Phase 1: parse children into a flat stream of semantic items.
	// The key's "effective column" for indentation purposes is the leftmost
	// non-whitespace column on the line containing the key — properties (tags,
	// anchors) before the scalar can shift the actual scalar offset to a
	// larger column, but the property column is what matters for validating
	// continuation-line indentation.
	const extKeyOffset =
		externalFirstKey && "offset" in externalFirstKey ? (externalFirstKey as YamlScalar).offset : undefined;
	const extKeyCol = extKeyOffset !== undefined ? lineIndentColumn(state.text, extKeyOffset) : undefined;
	const items = flattenBlockMapChildren(children, state, extKeyCol, extKeyOffset);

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

	const mapComment =
		meta?.comment !== undefined
			? trailingComment !== undefined
				? `${meta.comment}\n${trailingComment}`
				: meta.comment
			: trailingComment;
	const map = new YamlMap({
		items: pairs,
		style: "block" as CollectionStyle,
		offset,
		length,
		...propertyProps(meta),
		...(mapComment !== undefined ? { comment: mapComment } : {}),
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
	/** The node is a key that a `?` introduces. */
	explicit?: true;
}

export function flattenBlockMapChildren(
	children: readonly CstNode[],
	state: ComposerState,
	externalKeyColumn?: number,
	externalKeyOffset?: number,
): SemanticItem[] {
	const items: SemanticItem[] = [];
	const properties = new PendingProperties(state);
	let afterValueSep = false;
	let lastValueSepOffset = -1;
	let lastKeyColumn = externalKeyColumn ?? -1;
	let lastKeyOffset = externalKeyOffset ?? -1;
	// When `?` explicit-key indicator is seen, the entry indent is the column
	// of `?`, not of the key scalar. Track it so the next key uses the right
	// column for indentation validation. Reset after the key is consumed.
	let pendingExplicitKeyCol = -1;
	// Offset just past a `?` whose key has not arrived; -1 otherwise.
	let emptyExplicitKeyOffset = -1;

	// A `?` with no content before the next entry has an EMPTY key, which
	// takes the properties written after the `?` (`? &x`).
	function flushEmptyExplicitKey(): void {
		if (emptyExplicitKeyOffset < 0) return;
		pushNode(makeEmptyScalar(properties.take(), emptyExplicitKeyOffset, state));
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
	// value is recorded, right after its `:` and ahead of any comment since.
	function endEntryBeforeExplicitKey(): void {
		if (!afterValueSep) return;
		const node = makeEmptyScalar(properties.take(), lastValueSepOffset + 1, state);
		items.splice(items.findLastIndex((item) => item.kind === "value-sep") + 1, 0, { kind: "node", node });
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

	function pushNode(node: YamlNode, nodeOffset?: number) {
		const explicit = !afterValueSep && pendingExplicitKeyCol >= 0;
		// Track key column/offset when pushing in key position (before value-sep)
		if (!afterValueSep && nodeOffset !== undefined && node instanceof YamlScalar) {
			// If `?` explicit-key indicator preceded this scalar, the entry's
			// indent is the `?` column. Otherwise the entry opens with the key,
			// or with a property of the key on its line.
			lastKeyColumn = pendingExplicitKeyCol >= 0 ? pendingExplicitKeyCol : openingColumn(state.text, nodeOffset, node);
			lastKeyOffset = nodeOffset;
		}
		// The entry before it is complete, so this would be the next key, and a
		// block mapping is a key only behind a `?`.
		if (
			!afterValueSep &&
			pendingExplicitKeyCol < 0 &&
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
		pendingExplicitKeyCol = -1;
		emptyExplicitKeyOffset = -1;
		// Two nodes on one line with no indicator between them are not entries
		// of a mapping (`? [a]b`).
		if (node.length > 0) rejectAfterKeyOnLine(node.offset, node.length);
		items.push(explicit ? { kind: "node", node, explicit } : { kind: "node", node });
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
			emptyExplicitKeyOffset >= 0 &&
			(isExplicitKeyIndicator(child) ||
				(child.type !== "newline" &&
					child.type !== "comment" &&
					child.type !== "whitespace" &&
					child.type !== "block-seq" &&
					child.length > 0 &&
					lineCol(state.text, child.offset).column <= pendingExplicitKeyCol))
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
				const qCol = lineCol(state.text, child.offset).column;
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
				validateNoTabBeforeCollection(child, children, i, state);
				pendingExplicitKeyCol = qCol;
				emptyExplicitKeyOffset = child.offset + child.length;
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
			}
			if (child.source === "]" || child.source === "}") refuseStrayCloser(child, state);
			// Check for sequence entry on same line as value-sep (5U3A: `key: - a`).
			// Only flag for implicit key mappings (has a key scalar on the same line
			// before ":"), not explicit mappings (? key\n: - value) where this is valid.
			if (child.source === "-") rejectAfterKeyOnLine(child.offset, child.length);
			if (
				child.source === "-" &&
				lastValueSepOffset >= 0 &&
				sameLine(state.text, lastValueSepOffset, child.offset) &&
				hasNonWhitespaceBeforeOnLine(state.text, lastValueSepOffset)
			) {
				state.errors.push({
					code: "UnexpectedToken",
					message: "Sequence entry on same line as mapping value indicator",
					offset: child.offset,
					length: child.length,
				});
			} else if (
				// 4HVU: a stray block-seq entry indicator "-" outside any block-seq
				// (e.g. after a sibling block-seq value at a different indent) is
				// malformed. Legitimate "-" indicators are consumed by composeBlockSeq.
				// Allow "-" after a `?` explicit-key indicator (KK5P: `? - a`),
				// detected via either pendingExplicitKeyCol being set OR the
				// preceding non-trivia child being an empty block-seq placeholder
				// or a `?`-marker block-map (KK5P parser shape for `? - a`).
				child.source === "-" &&
				lastValueSepOffset >= 0 &&
				!sameLine(state.text, lastValueSepOffset, child.offset) &&
				pendingExplicitKeyCol < 0 &&
				!precededByExplicitKeyMarker(children, i)
			) {
				state.errors.push({
					code: "InvalidIndentation",
					message: "Block sequence entry indicator outside any sequence",
					offset: child.offset,
					length: child.length,
				});
			}
			continue;
		}
		if (child.type === "comment") {
			items.push({ kind: "comment", comment: rawCommentText(child.source), offset: child.offset });
			continue;
		}
		if (child.type === "anchor" || child.type === "tag") {
			// G9HC, H7J7: anchor/tag in value position on a continuation line
			// (different line from the `:` indicator) must be at a column
			// strictly greater than the parent key's column. Per YAML 1.2 §8.1.2,
			// properties before a block collection must be at indent n+1.
			if (opensKeyOnLine(children, i, state, lastKeyColumn)) endEntryBeforeKey();
			validatePropertyContinuationColumn(child, state, afterValueSep, lastValueSepOffset, lastKeyColumn);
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
			// For explicit keys (? key\n  continuation\n:), use collectMultilineKey
			// which merges plain scalars up to the ":" value-sep (JTV5).
			if (
				!afterValueSep &&
				child.type === "flow-scalar" &&
				getScalarStyle(child) === "plain" &&
				!hasValueSepAfterInList(children, i + 1) &&
				hasValueSepThroughPlainScalars(children, i + 1)
			) {
				// Check that we're preceded by "?" (explicit key context).
				// The key holds the scalars below it that are indented beyond the "?" column.
				// `? a\n  true\n:` → merge (true at col 2 > ? at col 0) (JTV5)
				// `? b\nc:\n` → don't merge (c at col 0 = ? at col 0) (7W2P)
				let explicitKeyCol = -1;
				for (let p = i - 1; p >= 0; p--) {
					const prev = children[p];
					if (!prev) continue;
					if (prev.type === "whitespace" && prev.source === "?") {
						explicitKeyCol = lineCol(state.text, prev.offset).column;
						break;
					}
					if (prev.type === "whitespace" && prev.source.trim() === "") continue;
					if (prev.type === "newline") continue;
					break;
				}
				if (explicitKeyCol >= 0) {
					const { value: keyValue, nextIdx: keyNextIdx } = collectMultilineKey(children, i, state.text, explicitKeyCol);
					const scalar = makePlainScalar(keyValue, child.offset, child.length, state, properties.take());
					pushNode(scalar, child.offset);
					i = keyNextIdx - 1;
					continue;
				}
			}
			// For plain scalars not followed by ":", try multi-line merging
			if (
				child.type === "flow-scalar" &&
				getScalarStyle(child) === "plain" &&
				!hasValueSepAfterInList(children, i + 1)
			) {
				const isValuePosition = afterValueSep;
				// In value position for implicit mappings (key and ":" on the same line),
				// continuation lines must be indented more than the key column.
				// For explicit mappings (? key\n: value), don't constrain.
				const isImplicitMapping =
					isValuePosition &&
					lastKeyColumn >= 0 &&
					lastKeyOffset >= 0 &&
					lastValueSepOffset >= 0 &&
					sameLine(state.text, lastKeyOffset, lastValueSepOffset);
				// A `:` that opens its line (an explicit entry's, or an empty key's)
				// sits at the mapping's own column, so it is the bound there.
				const opensOnValueSep =
					isValuePosition && lastValueSepOffset >= 0 && !hasNonWhitespaceBeforeOnLine(state.text, lastValueSepOffset);
				const minContCol = isImplicitMapping
					? lastKeyColumn + 1
					: opensOnValueSep
						? lineCol(state.text, lastValueSepOffset).column + 1
						: pendingExplicitKeyCol >= 0
							? pendingExplicitKeyCol + 1
							: undefined;
				const { value, nextIdx, partsCount, endOffset } = collectMultilinePlainScalar(
					children,
					i,
					minContCol,
					minContCol !== undefined ? state.text : undefined,
				);
				// Span the whole folded scalar, not just the first fragment,
				// so findAtOffset covers continuation lines and the
				// sourceMultiline decoration pass sees the real extent.
				const length = partsCount > 1 ? endOffset - child.offset : child.length;
				const scalar = makePlainScalar(value, child.offset, length, state, properties.take());
				pushNode(scalar, child.offset);
				// After a truly MULTILINE plain scalar in value position (partsCount > 1
				// means multiple source lines were merged), if collectMultilinePlainScalar
				// stopped at a key at the SAME or deeper indent as the value, that's an
				// invalid nested mapping (HU3P). Keys at a lesser indent are sibling pairs
				// at the parent mapping level (valid, e.g. 4CQQ).
				if (isValuePosition && partsCount > 1) {
					const stoppedAtContent = findNextContentInList(children, nextIdx);
					if (stoppedAtContent) {
						const sn = stoppedAtContent.node;
						const valueCol = lineCol(state.text, child.offset).column;
						const nextCol = lineCol(state.text, sn.offset).column;
						// Only flag if the next key is at same or deeper indent
						if (nextCol >= valueCol) {
							const isTrailingMapping =
								// scalar followed by ":"
								(sn.type === "flow-scalar" &&
									getScalarStyle(sn) === "plain" &&
									hasValueSepAfterInList(children, stoppedAtContent.idx + 1)) ||
								// scalar followed by block-map (key before nested mapping)
								(sn.type === "flow-scalar" &&
									getScalarStyle(sn) === "plain" &&
									(() => {
										const after = findNextContentInList(children, stoppedAtContent.idx + 1);
										return after !== null && after.node.type === "block-map";
									})()) ||
								// direct block-map (nested mapping without external key)
								sn.type === "block-map";
							if (isTrailingMapping) {
								state.errors.push({
									code: "UnexpectedToken",
									message: "Mapping key after multiline plain scalar value",
									offset: sn.offset,
									length: sn.length,
								});
							}
						}
					}
				}
				i = nextIdx - 1; // -1 because for-loop increments
				continue;
			}
			// Check for trailing content after quoted scalar in value position
			const style = getScalarStyle(child);
			const isValuePosition = afterValueSep;
			const isQuoted = style === "single-quoted" || style === "double-quoted";
			if (isQuoted && pendingExplicitKeyCol >= 0) {
				validateQuotedScalarContinuationIndent(child, state, pendingExplicitKeyCol);
			}
			const scalar = makeScalar(child, state, properties.take());
			pushNode(scalar, child.offset);

			if (isValuePosition && isQuoted) {
				checkTrailingContentOnSameLine(children, i + 1, child, state);
				// QB6E: multi-line quoted scalar continuation must be indented past
				// the parent key column.
				validateQuotedScalarContinuationIndent(child, state, lastKeyColumn);
			}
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
				pushNode(composeBlockMap(next.node, state, composeFlowNode(child, state, key, lastKeyColumn), map));
				i = next.idx;
				continue;
			}
			const isValue = afterValueSep;
			pushNode(composeFlowNode(child, state, properties.take(), lastKeyColumn));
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
			if (!afterValueSep && pendingExplicitKeyCol < 0 && child.length > 0) {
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
		items.push({ kind: "node", node: makeEmptyScalar(properties.take(), end, state) });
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
	// Column of this mapping's first key — the yardstick for the terminal
	// column partition. -1 until the first key is seen.
	let contentColumn = -1;

	const nodeEnd = (n: YamlNode): number => n.offset + n.length;

	/**
	 * Rebuild `pair` with `text` appended to the trailing comment of whichever
	 * node owns the pair's last line: the value when present, otherwise the key.
	 */
	const withTrailingComment = (pair: YamlPair, text: string, onKey = false): YamlPair =>
		pair.value !== null && !onKey
			? new YamlPair({ key: pair.key, value: withCommentFields(pair.value, { comment: text }) })
			: new YamlPair({ key: withCommentFields(pair.key, { comment: text }), value: pair.value });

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
			Object.keys(leading).length === 0
				? pair
				: new YamlPair({ key: withCommentFields(pair.key, leading), value: pair.value });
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
		if (anchorOffset >= 0 && hasBlankLineAbove(text, anchorOffset)) {
			if (commentBefore !== undefined) {
				// A blank line between the comment run and the node embeds as a
				// trailing empty line in the comment string (reference parity).
				commentBefore = `${commentBefore}\n`;
			} else if (!pendingSpace && lastEnd >= 0 && !blankAboveIsKeepChompContent(text, anchorOffset, lastNode)) {
				pendingSpace = true;
			}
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
			const ownLine = cOff < 0 ? true : isOwnLineAt(text, cOff) || isAfterIndicatorOnly(text, cOff);
			if (!ownLine && pairs.length > 0) {
				// Trailing: content precedes the comment on its line, so it belongs
				// to the node that owns that line — the value when there is one,
				// otherwise the key (divergence 1 in comments.ts).
				const last = pairs[pairs.length - 1];
				if (last) {
					pairs[pairs.length - 1] = withTrailingComment(last, cText);
				}
			} else {
				// Own-line: attribute forward to the next pair. A blank line
				// before the FIRST comment of a run becomes spaceBefore; a
				// blank line WITHIN the run embeds as an empty line in the
				// joined comment string (reference parity).
				const blankAbove =
					cOff >= 0 && hasBlankLineAbove(text, cOff) && !blankAboveIsKeepChompContent(text, cOff, lastNode);
				if (blankAbove && pending.length === 0 && lastEnd >= 0) {
					pendingSpace = true;
				}
				pending.push({ text: cText, offset: cOff, blankAbove: blankAbove && pending.length > 0 });
			}
			i++;
			continue;
		}
		if (item.kind === "value-sep") {
			// value-sep without preceding key: implicit null key
			const valueSepOffset = item.offset ?? 0;
			i++;
			const pendingFields = takePendingFields(valueSepOffset);
			// Peek ahead: if the next non-comment node is followed by a
			// value-sep AND is on a different line, it's a KEY for the next
			// pair, not our value. This prevents greedily consuming
			// `"quoted key":` as the value of a preceding null-key entry
			// (S3PD) while preserving rejection of `a: b: c: d` (ZCZ6).
			// Anchor the synthetic null key at its `:` indicator so diagnostics
			// that point at the key (e.g. DuplicateKey) carry a real position
			// instead of 0:0.
			noteContentColumn(valueSepOffset);
			const valueNode = consumeValueNodeForNullKey(items, i, text, valueSepOffset);
			const nullKey = new YamlScalar({
				value: null,
				style: "plain" as ScalarStyle,
				offset: valueSepOffset,
				length: 0,
			});
			if (valueNode) {
				pairs.push(pushPair(new YamlPair({ key: nullKey, value: valueNode.node ?? null }), pendingFields, undefined));
				i = valueNode.nextIdx;
				lastEnd = valueNode.node ? nodeEnd(valueNode.node) : valueSepOffset + 1;
				lastNode = valueNode.node ?? undefined;
			} else {
				pairs.push(pushPair(new YamlPair({ key: nullKey, value: null }), pendingFields, undefined));
				lastEnd = valueSepOffset + 1;
				lastNode = undefined;
			}
			continue;
		}
		if (item.kind === "node" || item.kind === "key") {
			let keyNode = item.node;
			i++;
			// For explicit key markers (? in flow), consume the next node as the key
			if (item.kind === "key" && !keyNode) {
				while (i < items.length && items[i]?.kind === "comment") i++;
				if (i < items.length && items[i]?.kind === "node") {
					keyNode = items[i]?.node;
					i++;
				}
			}
			if (keyNode) noteContentColumn(keyNode.offset);
			const pendingFields = takePendingFields(keyNode ? keyNode.offset : -1);
			// Comments between key and value-sep (e.g., ? key # comment\n: value)
			// attach to the pair's trailing comment — they have no own construct
			// in the pair model.
			let pairTrailing: string | undefined;
			while (i < items.length && items[i]?.kind === "comment") {
				const c = items[i]?.comment;
				if (c !== undefined) pairTrailing = joinComments(pairTrailing, c);
				i++;
			}
			const keyOrNull = (): YamlNode =>
				keyNode ?? new YamlScalar({ value: null, style: "plain" as ScalarStyle, offset: 0, length: 0 });
			// Look for value-sep
			if (i < items.length && items[i]?.kind === "value-sep") {
				const sepOffset = items[i]?.offset ?? (keyNode ? nodeEnd(keyNode) : 0);
				i++; // skip value-sep
				const valueResult = consumeValueNode(items, i, text, sepOffset);
				if (valueResult) {
					// Comments between the `:` and the value: same-line comments
					// are the pair's trailing comment; own-line comments lead the
					// value node.
					for (const c of valueResult.sameLineComments) pairTrailing = joinComments(pairTrailing, c);
					let valNode = valueResult.node;
					if (valNode !== null && valueResult.leadingComments.length > 0) {
						valNode = withCommentFields(valNode, { commentBefore: valueResult.leadingComments.join("\n") });
					}
					pairs.push(
						pushPair(
							new YamlPair({ key: keyOrNull(), value: valNode }),
							pendingFields,
							pairTrailing,
							// Decided from the COMPOSED value: when it does not sit on
							// the `:` line, that line belongs to the key — but only in
							// implicit `key: value` form. A complex key renders as
							// `? key` / `: value`, where the `:` line is not the key's
							// line at all, so the comment stays with the value there.
							keyIsSimple(keyNode) && (valNode === null || !sameLineSpan(text, sepOffset, valNode.offset)),
						),
					);
					i = valueResult.nextIdx;
					lastEnd = valNode ? nodeEnd(valNode) : sepOffset + 1;
					lastNode = valNode ?? undefined;
				} else {
					pairs.push(pushPair(new YamlPair({ key: keyOrNull(), value: null }), pendingFields, pairTrailing));
					lastEnd = sepOffset + 1;
					lastNode = undefined;
				}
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
	// SHALLOWER ones belong to an outer scope and escape (reference parity —
	// a column-0 `# tail` after a nested block documents the next outer key).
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
			hasBlankLineAbove(text, first.offset) &&
			!blankAboveIsKeepChompContent(text, first.offset, lastNode)
			? `\n${joined}`
			: joined;
	};
	if (escaped !== undefined && contentColumn > 0) {
		const kept: PendingComment[] = [];
		for (const part of pending) {
			if (part.offset >= 0 && lineCol(text, part.offset).column < contentColumn) {
				escaped.push({ text: part.text, offset: part.offset });
			} else {
				kept.push(part);
			}
		}
		return withLeadingBlank(kept);
	}
	return withLeadingBlank(pending);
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
	if (!(keyNode instanceof YamlScalar)) return false;
	if (typeof keyNode.value === "string" && keyNode.value.includes("\n")) return false;
	return keyNode.style !== "block-literal" && keyNode.style !== "block-folded";
}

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
	// Peek past comments to the first node WITHOUT consuming anything: a node
	// on a LATER line than our `:` that is immediately followed by its own
	// value-sep is the next pair's KEY, not this pair's value — the pending
	// pair's value is empty/null (`key:\nother: 1` composed `other` as
	// the value of `key` and then paired the orphaned `:` with an empty key).
	// Same-line nodes stay consumed so `a: b: c: d` keeps its original,
	// error-flagged pairing (ZCZ6). Mirrors consumeValueNodeForNullKey (S3PD).
	// Returning null consumes nothing, so any comments re-enter the main loop
	// and attribute to the surrounding pairs as usual.
	let peek = startIdx;
	while (peek < items.length && items[peek]?.kind === "comment") peek++;
	const candidate = peek < items.length ? items[peek] : undefined;
	if (
		candidate?.kind === "node" &&
		candidate.node !== undefined &&
		isNextKey(text, sepOffset, candidate.node, items[peek + 1])
	) {
		return null;
	}
	let i = startIdx;
	const sameLineComments: string[] = [];
	const leadingComments: string[] = [];
	// Index of the first OWN-LINE comment after the `:` — the rewind point when
	// it turns out no value node follows.
	let firstOwnLineIdx = -1;
	while (i < items.length) {
		const item = items[i];
		if (!item) break;
		if (item.kind === "comment") {
			const cText = item.comment ?? "";
			if (item.offset !== undefined && sameLineSpan(text, sepOffset, item.offset)) {
				sameLineComments.push(cText);
			} else {
				if (firstOwnLineIdx < 0) firstOwnLineIdx = i;
				else if (item.offset !== undefined && hasBlankLineAbove(text, item.offset)) leadingComments.push("");
				leadingComments.push(cText);
			}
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
			if (leadingComments.length > 0 && item.node !== undefined && hasBlankLineAbove(text, item.node.offset)) {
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
 * Like consumeValueNode but for implicit null-key entries (`: value`).
 * If the next non-comment node is immediately followed by a value-sep
 * AND is on a different line from the null key's `:`, it's actually a
 * KEY for the next pair, not our value — return null so the null key
 * gets a null value. When on the same line (e.g. `a: b: c: d`), consume
 * normally to preserve the original pairing (which may produce duplicate
 * keys that get rejected).
 */
function consumeValueNodeForNullKey(
	items: SemanticItem[],
	startIdx: number,
	text: string,
	valueSepOffset: number,
): { node: YamlNode | null; nextIdx: number } | null {
	let i = startIdx;
	// Index of the first OWN-LINE comment after the `:` — the rewind point when
	// no value node follows (mirrors consumeValueNode, and matters here
	// for the empty-key document `:\n# c\n`).
	let firstOwnLineIdx = -1;
	while (i < items.length) {
		const item = items[i];
		if (!item) break;
		if (item.kind === "comment") {
			if (firstOwnLineIdx < 0 && item.offset !== undefined && !sameLineSpan(text, valueSepOffset, item.offset)) {
				firstOwnLineIdx = i;
			}
			i++;
			continue;
		}
		if (item.kind === "node") {
			// The key of the next pair, not our value.
			if (item.node !== undefined && isNextKey(text, valueSepOffset, item.node, items[i + 1])) break;
			return { node: item.node ?? null, nextIdx: i + 1 };
		}
		break;
	}
	// No value node followed: leave the own-line comments to the caller's own
	// attribution rather than consuming them into nothing.
	if (firstOwnLineIdx >= 0) return { node: null, nextIdx: firstOwnLineIdx };
	return i > startIdx ? { node: null, nextIdx: i } : null;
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
			const raw = text.slice(key.offset, key.offset + key.length).trim();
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
	for (const pair of pairs) {
		const key = pair.key;
		// Quoted scalars and flow collections (C2SP) hold the line breaks of their
		// source; an explicit key may span several lines (M5DY).
		if (key._tag === "YamlAlias" || !MULTILINE_STYLES.has(key.style)) continue;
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
	if (context === "block") return;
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
 * QB6E: continuation lines of a multi-line quoted scalar in value position
 * must be indented past the parent key column.
 */
function validateQuotedScalarContinuationIndent(scalar: CstNode, state: ComposerState, parentKeyColumn: number): void {
	if (parentKeyColumn < 0) return;
	const text = state.text;
	const start = scalar.offset;
	const end = scalar.offset + scalar.length;
	let i = start;
	let inLineStart = false;
	let lineStart = -1;
	while (i < end && i < text.length) {
		const ch = text[i];
		if (ch === "\n") {
			inLineStart = true;
			lineStart = i + 1;
			i++;
			continue;
		}
		if (inLineStart) {
			if (ch === " " || ch === "\t" || ch === "\r") {
				i++;
				continue;
			}
			const col = i - lineStart;
			if (col <= parentKeyColumn) {
				state.errors.push({
					code: "InvalidIndentation",
					message: "Multi-line quoted scalar continuation must be indented past the parent block",
					offset: i,
					length: 1,
				});
				return;
			}
			inLineStart = false;
		}
		i++;
	}
}

/**
 * An implicit key has its `:` on its line, and what stands below a `:` is a
 * value only when it is deeper than the keys, or a list at their column.
 */
function validateEntryLayout(all: readonly SemanticItem[], state: ComposerState): void {
	const { text } = state;
	const items = all.filter((item) => item.kind !== "comment");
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
		if (sep === undefined) {
			i--;
			continue;
		}
		const value = items[i + 1]?.node;
		if (value === undefined || isNextKey(text, sep, value, items[i + 2])) continue;
		i++;
		if (value.length === 0 || sameLine(text, sep, value.offset) || isBlockSeq(value)) continue;
		const column =
			implicitKey === undefined ? lineCol(text, sep).column : openingColumn(text, implicitKey.offset, implicitKey);
		if (openingColumn(text, value.offset, value) > column) continue;
		state.errors.push({
			code: "InvalidIndentation",
			message: "A value on a line of its own must be indented deeper than its key",
			offset: value.offset,
			length: value.length,
		});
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
 * Returns true when the upcoming "-" indicator is preceded (after only
 * whitespace/newlines) by either an empty block-seq placeholder or a
 * `?`-only block-map. The parser uses both shapes to mark "explicit key
 * with a sequence as the key" (KK5P fixture).
 */
function precededByExplicitKeyMarker(children: readonly CstNode[], idx: number): boolean {
	for (let j = idx - 1; j >= 0; j--) {
		const c = children[j];
		if (!c) continue;
		if (c.type === "whitespace" || c.type === "newline" || c.type === "comment") continue;
		if (c.type === "block-seq" && c.length === 0) return true;
		if (c.type === "block-map" && c.source.startsWith("?") && isBlank(c.source.slice(1))) return true;
		return false;
	}
	return false;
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

/** The offset where the node at `offset` opens: its own, or that of the first property before it on its line. */
function openingOffset(text: string, offset: number, properties: NodeMeta): number {
	let start = offset;
	for (const range of [properties.tagRange, properties.anchorRange]) {
		if (range !== undefined && range.offset < start && sameLine(text, range.offset, offset)) start = range.offset;
	}
	return start;
}

function openingColumn(text: string, offset: number, properties: NodeMeta): number {
	return lineCol(text, openingOffset(text, offset, properties)).column;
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
	const seqIndent = lineIndentColumn(state.text, cst.offset);
	const dashColumn = lineCol(state.text, cst.offset).column;
	validateOpeningLine(cst.offset, state);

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
		const blankAbove =
			cOff >= 0 && hasBlankLineAbove(state.text, cOff) && !blankAboveIsKeepChompContent(state.text, cOff, lastItemNode);
		if (blankAbove && pending.length === 0 && lastItemEnd >= 0) {
			pendingSpace = true;
		}
		pending.push({ text: cText, offset: cOff, blankAbove: blankAbove && pending.length > 0 });
	};
	const items = {
		get length(): number {
			return rawItems.length;
		},
		push(node: YamlNode): void {
			let commentBefore = joinPending(pending);
			if (node.length > 0 && hasBlankLineAbove(state.text, node.offset)) {
				if (commentBefore !== undefined) {
					commentBefore = `${commentBefore}\n`;
				} else if (
					!pendingSpace &&
					lastItemEnd >= 0 &&
					!blankAboveIsKeepChompContent(state.text, node.offset, lastItemNode)
				) {
					pendingSpace = true;
				}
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

	for (let ci = 0; ci < children.length; ci++) {
		const child = children[ci];
		if (!child) continue;
		if (child.type === "newline") {
			properties.lineBreak();
			continue;
		}
		if (child.type === "comment") {
			const cText = rawCommentText(child.source);
			if (rawItems.length > 0 && !isOwnLineAt(state.text, child.offset)) {
				const prev = rawItems[rawItems.length - 1];
				if (prev) rawItems[rawItems.length - 1] = withCommentFields(prev, { comment: cText });
			} else {
				acceptOwnLineComment(cText, child.offset);
			}
			continue;
		}
		if (SEQ_ENTRY_CONTENT.has(child.type) && lineCol(state.text, child.offset).column <= dashColumn) {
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
					items.push(makeEmptyScalar(properties.take(), child.offset, state));
				}
				sawEntry = true;
				validateNoTabBeforeCollection(child, children, ci, state);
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
				} = collectMultilinePlainScalar(children, ci, undefined, state.text);
				if (partsCount > 1) {
					// Span the whole folded scalar, as in the value position above.
					const scalar = makePlainScalar(merged, child.offset, endOffset - child.offset, state, properties.take());
					sawEntry = false;
					items.push(scalar);
					ci = mergeEnd - 1;
					continue;
				}
			}
			if (child.type === "flow-scalar") validateQuotedScalarContinuationIndent(child, state, dashColumn);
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
	// Flush trailing entry with no content as null
	if (sawEntry && !properties.waiting) {
		items.push(
			new YamlScalar({
				value: null,
				style: "plain" as ScalarStyle,
				offset: cst.offset + cst.length,
				length: 0,
			}),
		);
	}
	// Flush trailing pending tag/anchor as empty scalar (e.g., - !!str)
	if (properties.waiting) {
		items.push(makeEmptyScalar(properties.take(), cst.offset + cst.length, state));
	}

	// Own-line comments after the last item: terminal comments at (or beyond)
	// the sequence's indent become its trailing comment; shallower ones
	// escape to the outer scope (reference parity). A blank line between the
	// last item and the terminal run embeds as a LEADING empty line —
	// mirroring buildPairs.
	const withLeadingBlank = (parts: ReadonlyArray<PendingSeqComment>): string | undefined => {
		const joined = joinPending(parts);
		const first = parts[0];
		return joined !== undefined &&
			first !== undefined &&
			lastItemEnd >= 0 &&
			first.offset >= 0 &&
			hasBlankLineAbove(state.text, first.offset) &&
			!blankAboveIsKeepChompContent(state.text, first.offset, lastItemNode)
			? `\n${joined}`
			: joined;
	};
	let seqTrailing: string | undefined;
	if (pending.length > 0) {
		if (seqIndent > 0) {
			const kept: PendingSeqComment[] = [];
			for (const part of pending) {
				if (part.offset >= 0 && lineCol(state.text, part.offset).column < seqIndent) {
					state.escapedComments.push({ text: part.text, offset: part.offset });
				} else {
					kept.push(part);
				}
			}
			seqTrailing = withLeadingBlank(kept);
		} else {
			seqTrailing = withLeadingBlank(pending);
		}
	}
	const seqComment =
		meta?.comment !== undefined
			? seqTrailing !== undefined
				? `${meta.comment}\n${seqTrailing}`
				: meta.comment
			: seqTrailing;
	const seqEnd = trimDisownedTrailingComments(state.text, cst.offset, cst.offset + cst.length, state.escapedComments);
	const seq = new YamlSeq({
		items: rawItems,
		style: "block" as CollectionStyle,
		offset: cst.offset,
		length: seqEnd - cst.offset,
		...propertyProps(meta),
		...(seqComment !== undefined ? { comment: seqComment } : {}),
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

	const mapComment =
		meta?.comment !== undefined
			? trailingComment !== undefined
				? `${meta.comment}\n${trailingComment}`
				: meta.comment
			: trailingComment;
	const map = new YamlMap({
		items: pairs,
		style: "block" as CollectionStyle,
		offset,
		length: end - offset,
		...propertyProps(meta),
		...(mapComment !== undefined ? { comment: mapComment } : {}),
	});

	if (meta?.anchor) registerAnchor(map, meta.anchor, state, offset);
	return map;
}
