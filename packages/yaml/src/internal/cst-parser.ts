// YAML 1.2 CST parser — transforms a token stream into a Concrete Syntax Tree.
//
// The CST preserves every character of the original input, including
// whitespace, comments, and structural indicators. No value interpretation
// occurs at this stage.

import type { CstNode, CstNodeType } from "./cst.js";
import { lexAll } from "./lexer.js";
import { normalizeLineBreaks } from "./line-breaks.js";
import type { YamlToken } from "./token.js";

// ---------------------------------------------------------------------------
// Internal parser state
// ---------------------------------------------------------------------------

interface ParserState {
	readonly tokens: ReadonlyArray<YamlToken>;
	readonly text: string;
	pos: number;
	/** Current collection-nesting depth — see {@link guardDepth}. */
	depth: number;
	/** Where the depth budget ran out and the parse stopped. */
	cutAt?: number;
}

/**
 * Hardening: cap CST nesting so hostile inputs cannot overflow the stack
 * while the tree is being BUILT. Set slightly above the composer's
 * MAX_NESTING_DEPTH (256) so the composer's own guard — which reports the
 * user-facing NestingDepthExceeded diagnostic — always fires first when the
 * capped tree is composed.
 */
const MAX_CST_DEPTH = 256 + 8;

/**
 * When the depth budget is exhausted, end the parse here: note the offset, skip
 * every token left and return an empty error node instead of recursing. The
 * document is refused whole, so nothing after this point is worth a node.
 * Returns null when within budget.
 */
function guardDepth(state: ParserState): CstNode | null {
	if (state.depth < MAX_CST_DEPTH) return null;
	const offset = peek(state)?.offset ?? state.text.length;
	state.cutAt = offset;
	state.pos = state.tokens.length;
	return { type: "error", source: "", offset, length: 0 };
}

function atEnd(state: ParserState): boolean {
	return state.pos >= state.tokens.length;
}

function peek(state: ParserState): YamlToken | undefined {
	return state.tokens[state.pos];
}

function advance(state: ParserState): YamlToken | undefined {
	const token = state.tokens[state.pos];
	state.pos++;
	return token;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Check if the current token is a trivia token (whitespace, newline, comment). */
function isTrivia(token: YamlToken): boolean {
	return token.kind === "whitespace" || token.kind === "newline" || token.kind === "comment";
}

/** Check if the current token starts a new document boundary. */
function isDocumentBoundary(token: YamlToken): boolean {
	return token.kind === "document-start" || token.kind === "document-end";
}

/** Build a CstNode from collected children, computing source from the text. */
function makeContainerNode(type: CstNodeType, children: CstNode[], text: string): CstNode {
	if (children.length === 0) {
		return { type, source: "", offset: 0, length: 0, children };
	}
	const first = children[0];
	const last = children[children.length - 1];
	const offset = first.offset;
	const end = last.offset + last.length;
	const source = text.slice(offset, end);
	return { type, source, offset, length: end - offset, children };
}

/**
 * Create a leaf CstNode from a token, using the raw source text.
 *
 * We slice from the original text rather than using `token.value` because
 * the lexer decodes certain tokens (e.g. quoted scalars have quotes stripped
 * and escape sequences resolved in `value`), but the CST must preserve
 * the raw source text exactly as written.
 */
function makeLeafNode(type: CstNodeType, token: YamlToken, text: string): CstNode {
	return {
		type,
		source: text.slice(token.offset, token.offset + token.length),
		offset: token.offset,
		length: token.length,
		...(token.continuation === undefined ? {} : { continuation: token.continuation }),
	};
}

// ---------------------------------------------------------------------------
// Recursive descent parser
// ---------------------------------------------------------------------------

/**
 * Append `added` to `nodes` one at a time. A run of trivia is as long as the text makes it, and a
 * spread puts every element on the stack as an argument, which a long run overflows.
 */
function appendAll(nodes: CstNode[], added: ReadonlyArray<CstNode>): void {
	for (const node of added) nodes.push(node);
}

/**
 * Consume trivia tokens (whitespace, newline, comment) and return them as CST nodes.
 */
function consumeTrivia(state: ParserState): CstNode[] {
	const nodes: CstNode[] = [];
	while (!atEnd(state)) {
		const token = peek(state);
		if (!token || !isTrivia(token)) break;
		advance(state);
		if (token.kind === "comment") {
			nodes.push(makeLeafNode("comment", token, state.text));
		} else if (token.kind === "newline") {
			nodes.push(makeLeafNode("newline", token, state.text));
		} else {
			nodes.push(makeLeafNode("whitespace", token, state.text));
		}
	}
	return nodes;
}

/**
 * Consume a single trivia-or-content token and return it as a CST node.
 * Used for tokens that don't form higher-level structures.
 */
function consumeLeafToken(state: ParserState): CstNode | undefined {
	const token = peek(state);
	if (!token) return undefined;
	advance(state);

	switch (token.kind) {
		case "whitespace":
			return makeLeafNode("whitespace", token, state.text);
		case "newline":
			return makeLeafNode("newline", token, state.text);
		case "comment":
			return makeLeafNode("comment", token, state.text);
		case "scalar":
			return makeLeafNode("flow-scalar", token, state.text);
		case "anchor":
			return makeLeafNode("anchor", token, state.text);
		case "alias":
			return makeLeafNode("alias", token, state.text);
		case "tag":
			return makeLeafNode("tag", token, state.text);
		case "directive":
			return makeLeafNode("directive", token, state.text);
		case "flow-separator":
			// Commas are structural punctuation; typed as "whitespace" since
			// CstNodeType has no dedicated delimiter type. The raw "," is
			// preserved in the node's source field.
			return makeLeafNode("whitespace", token, state.text);
		case "block-map-value":
		case "block-map-key":
		case "block-seq-entry":
			// Structural indicators (":", "?", "-") are typed as "whitespace"
			// when consumed as generic leaf tokens (e.g. inside flow contexts).
			return makeLeafNode("whitespace", token, state.text);
		case "document-start":
		case "document-end":
			// Document markers ("---", "...") consumed as leaf tokens.
			return makeLeafNode("whitespace", token, state.text);
		case "flow-map-start":
		case "flow-map-end":
		case "flow-seq-start":
		case "flow-seq-end":
			// Flow brackets consumed as leaf tokens outside their normal
			// parse path — treat as structural whitespace.
			return makeLeafNode("whitespace", token, state.text);
		case "block-map-start":
		case "block-seq-start":
			// Zero-width start markers from the lexer — skip gracefully.
			return makeLeafNode("whitespace", token, state.text);
		case "byte-order-mark":
			// BOM is structural metadata, not visible content. Mapping it to
			// "whitespace" is intentional — it keeps source fidelity without
			// needing a dedicated CstNodeType variant.
			return makeLeafNode("whitespace", token, state.text);
		case "error":
			return makeLeafNode("error", token, state.text);
		default:
			return makeLeafNode("error", token, state.text);
	}
}

/**
 * Parse a flow mapping (curly braces).
 */
function parseFlowMapping(state: ParserState): CstNode {
	const guarded = guardDepth(state);
	if (guarded !== null) return guarded;
	state.depth++;
	try {
		return parseFlowMappingInner(state);
	} finally {
		state.depth--;
	}
}

function parseFlowMappingInner(state: ParserState): CstNode {
	const children: CstNode[] = [];
	// Consume the opening { — typed as "whitespace" since brackets are
	// structural punctuation, not scalar content.
	const open = advance(state);
	if (open) {
		children.push(makeLeafNode("whitespace", open, state.text));
	}

	while (!atEnd(state)) {
		const token = peek(state);
		if (!token) break;

		if (token.kind === "flow-map-end") {
			const close = advance(state);
			if (close) {
				children.push(makeLeafNode("whitespace", close, state.text));
			}
			break;
		}

		if (token.kind === "flow-map-start") {
			children.push(parseFlowMapping(state));
		} else if (token.kind === "flow-seq-start") {
			children.push(parseFlowSequence(state));
		} else {
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
		}
	}

	return makeContainerNode("flow-map", children, state.text);
}

/**
 * Parse a flow sequence: [ ... ]
 */
function parseFlowSequence(state: ParserState): CstNode {
	const guarded = guardDepth(state);
	if (guarded !== null) return guarded;
	state.depth++;
	try {
		return parseFlowSequenceInner(state);
	} finally {
		state.depth--;
	}
}

function parseFlowSequenceInner(state: ParserState): CstNode {
	const children: CstNode[] = [];
	// Consume the opening [ — typed as "whitespace" since brackets are
	// structural punctuation, not scalar content.
	const open = advance(state);
	if (open) {
		children.push(makeLeafNode("whitespace", open, state.text));
	}

	while (!atEnd(state)) {
		const token = peek(state);
		if (!token) break;

		if (token.kind === "flow-seq-end") {
			const close = advance(state);
			if (close) {
				children.push(makeLeafNode("whitespace", close, state.text));
			}
			break;
		}

		if (token.kind === "flow-map-start") {
			children.push(parseFlowMapping(state));
		} else if (token.kind === "flow-seq-start") {
			children.push(parseFlowSequence(state));
		} else {
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
		}
	}

	return makeContainerNode("flow-seq", children, state.text);
}

/**
 * Parse a block scalar token. The lexer already handles the block scalar
 * content (literal `|` or folded `\>`), so we just need to wrap it.
 */
function parseBlockScalar(state: ParserState): CstNode {
	const token = advance(state);
	if (!token) {
		return { type: "block-scalar", source: "", offset: 0, length: 0 };
	}
	// The lexer gives us a "scalar" token whose raw span in the original text
	// covers the entire block scalar including the indicator.
	// We use token.offset and token.length to get the raw source.
	const source = state.text.slice(token.offset, token.offset + token.length);
	return {
		type: "block-scalar",
		source,
		offset: token.offset,
		length: token.length,
		...(token.contentIndent === undefined ? {} : { contentIndent: token.contentIndent }),
	};
}

/**
 * Check if the token at `index`, the current position by default, has a block scalar indicator in the original text.
 */
function isBlockScalarToken(state: ParserState, index = state.pos): boolean {
	const token = state.tokens[index];
	if (token?.kind !== "scalar" || token.continuation) return false;
	const ch = state.text[token.offset];
	return ch === "|" || ch === ">";
}

/**
 * Check if the last non-trivia child in a CST node list is a value separator
 * (`:`) with no subsequent value content. This indicates the next block
 * structure should be consumed as the mapping value, not ejected as a sibling.
 */
function lastNonTriviaIsValueSep(children: readonly CstNode[]): boolean {
	for (let i = children.length - 1; i >= 0; i--) {
		const c = children[i];
		if (!c) continue;
		if (c.type === "whitespace" && c.source === ":") return true;
		if (c.type === "newline" || c.type === "comment") continue;
		if (c.type === "whitespace") continue;
		// Anchors and tags are metadata that attach to the next value —
		// they don't count as value content for the purpose of this check.
		if (c.type === "anchor" || c.type === "tag") continue;
		return false;
	}
	return false;
}

/**
 * Find the column of the first block-seq-entry in the token stream,
 * skipping the zero-width block-seq-start marker and any trivia.
 * Falls back to `fallback` if no entry is found.
 */
function findFirstSeqEntryColumn(state: ParserState, fallback: number): number {
	for (let i = state.pos; i < state.tokens.length; i++) {
		const t = state.tokens[i];
		if (!t) break;
		if (t.kind === "block-seq-start") continue;
		if (isTrivia(t)) continue;
		if (t.kind === "block-seq-entry") return t.column;
		break;
	}
	return fallback;
}

/**
 * Whether the token at the cursor opens its line: nothing but indentation and
 * zero-width scope markers precede it there. The `:` of an explicit entry
 * does; the separator of an implicit key does not.
 */
function opensLine(state: ParserState): boolean {
	for (let i = state.pos - 1; i >= 0; i--) {
		const t = state.tokens[i];
		if (!t || t.kind === "newline") return true;
		if (t.kind === "whitespace" || t.kind === "block-map-start" || t.kind === "block-seq-start") continue;
		// The token of a block scalar holds the line break behind its last line.
		const last = state.text[t.offset + t.length - 1];
		return last === "\n" || last === "\r";
	}
	return true;
}

/**
 * After a `?`, or the `:` that opens an explicit entry's value line, consume
 * the inline whitespace and then a compact collection when one opens on the
 * same line (`? - a`, `? a: b`, `? ? a`, `: ? b`; YAML 1.2.2 8.2.1, 8.2.2). The
 * collection is a node of its own, indented at the column of its first token,
 * so its later entries and the enclosing entry's `:` are told apart by column
 * alone.
 *
 * Anything else is left at the cursor for the caller.
 */
function parseCompactCollection(state: ParserState, indent: number): CstNode[] {
	const nodes: CstNode[] = [];
	while (peek(state)?.kind === "whitespace") {
		const space = consumeLeafToken(state);
		if (space) nodes.push(space);
	}
	// The lexer's scope marker carries the line's indentation, not the entry's.
	const marked = peek(state)?.kind === "block-seq-start";
	const first = marked ? state.tokens[state.pos + 1] : peek(state);
	if (first === undefined || first.column <= indent) return nodes;
	if (first.kind === "block-seq-entry") {
		nodes.push(parseBlockSequence(state, first.column));
		return nodes;
	}
	const opens =
		first.kind === "block-map-key" ||
		first.kind === "block-map-value" ||
		((first.kind === "scalar" ||
			first.kind === "anchor" ||
			first.kind === "tag" ||
			first.kind === "alias" ||
			first.kind === "flow-map-start" ||
			first.kind === "flow-seq-start") &&
			!isBlockScalarToken(state) &&
			hasImplicitMapAhead(state, indent));
	if (opens) nodes.push(parseBlockMapping(state, first.column, true));
	return nodes;
}

function isFlowStart(token: YamlToken): boolean {
	return token.kind === "flow-map-start" || token.kind === "flow-seq-start";
}

/** Whether `parseCompactCollection` found a collection, and not whitespace alone. */
function endsInCollection(nodes: ReadonlyArray<CstNode>): boolean {
	const last = nodes.at(-1)?.type;
	return last === "block-map" || last === "block-seq";
}

/**
 * Parse a block mapping at the given indentation level.
 *
 * `compact` marks a mapping that opens behind an indicator on its line. The
 * lexer's scope marker for that line carries the LINE's indentation, not the
 * mapping's column, so on that line the marker decides nothing.
 */
function parseBlockMapping(state: ParserState, indent: number, compact = false): CstNode {
	const guarded = guardDepth(state);
	if (guarded !== null) return guarded;
	state.depth++;
	try {
		return parseBlockMappingInner(state, indent, compact);
	} finally {
		state.depth--;
	}
}

function parseBlockMappingInner(state: ParserState, indent: number, compact: boolean): CstNode {
	const children: CstNode[] = [];
	let sawExplicitKey = false;
	const firstLine = peek(state)?.line;

	// Consume the block-map-start token
	const startToken = peek(state);
	if (startToken?.kind === "block-map-start") {
		advance(state);
	}

	while (!atEnd(state)) {
		const token = peek(state);
		if (!token) break;

		// Stop conditions
		if (isDocumentBoundary(token)) break;

		// If we hit a block-seq-start at same or lower indent, stop — UNLESS
		// the last non-trivia child was a ":" value separator with no value,
		// meaning this sequence is the value of the previous mapping entry.
		// For explicit key mappings, the sequence after ":" is already
		// consumed by parseBlockValue, so this check only applies to
		// sequences appearing on a subsequent line after ":" (not same-line).
		// Also don't stop when we're in the middle of consuming an explicit
		// key (`?` seen, no `:` yet) and the seq IS the explicit key (KK5P,
		// M5DY: `? - a`). The lexer emits block-seq-start at lineIndent
		// which can be <= the mapping indent in this case.
		if (token.kind === "block-seq-start" && token.column <= indent && children.length > 0) {
			if (!lastNonTriviaIsValueSep(children) && !sawExplicitKey) break;
			// A sequence may sit at its key's column, never left of it.
			if (findFirstSeqEntryColumn(state, token.column) < indent) break;
		}

		// Trivia
		if (isTrivia(token)) {
			appendAll(children, consumeTrivia(state));
			continue;
		}

		// Block map key indicator (?)
		if (token.kind === "block-map-key") {
			// A `?` at a shallower column than this mapping belongs to an
			// ancestor mapping's next explicit entry — stop so the parent
			// consumes it. Without this, a nested map swallows the sibling
			// `? key` and mis-nests subsequent entries.
			if (token.column < indent && children.length > 0) break;
			sawExplicitKey = true;
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			appendAll(children, parseCompactCollection(state, token.column));
			continue;
		}

		// Block map value indicator (:)
		if (token.kind === "block-map-value") {
			// A `:` at a shallower column belongs to an ancestor mapping
			// (e.g. the explicit-value indicator of the parent's next entry).
			if (token.column < indent && children.length > 0) break;
			const isExplicitValue = sawExplicitKey && opensLine(state);
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			if (isExplicitValue) {
				const compactValue = parseCompactCollection(state, token.column);
				appendAll(children, compactValue);
				if (endsInCollection(compactValue)) {
					sawExplicitKey = false;
					continue;
				}
			}
			// After ":", consume the value. Pass explicitKey context so
			// parseBlockValue knows whether inline sequences are valid.
			appendAll(children, parseBlockValue(state, indent, isExplicitValue));
			sawExplicitKey = false;
			continue;
		}

		// Scalar (key), anchor, tag, alias
		if (token.kind === "scalar" || token.kind === "anchor" || token.kind === "alias" || token.kind === "tag") {
			// If this content token is at a lower indent than this mapping, it
			// belongs to a parent scope.
			if (token.column < indent && children.length > 0) break;
			// Check if this is a block scalar
			if (isBlockScalarToken(state)) {
				children.push(parseBlockScalar(state));
				continue;
			}
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			continue;
		}

		// Nested block structures
		if (token.kind === "block-map-start") {
			if (compact && token.line === firstLine) {
				advance(state);
			} else if (token.column > indent) {
				children.push(parseBlockMapping(state, token.column));
			} else if (token.column === indent) {
				// Same-indent: lexer re-emitted scope marker; consume and continue
				advance(state);
			} else {
				break;
			}
			continue;
		}

		if (token.kind === "block-seq-start") {
			// When `?` introduces an explicit key followed by a block-seq on
			// the same line (`? - a`), the lexer emits block-seq-start at
			// lineIndent but the actual entries are at a deeper column. Use
			// the entry column in that case so parseBlockSequence's indent
			// comparisons match (KK5P, M5DY, M2N8 explicit-? compact-key
			// form). For implicit-key value position (`key: - a`), keep
			// token.column to preserve invalid-input rejection (5U3A).
			const seqIndent = sawExplicitKey ? findFirstSeqEntryColumn(state, token.column) : token.column;
			children.push(parseBlockSequence(state, seqIndent));
			continue;
		}

		if (token.kind === "block-seq-entry") {
			// Compact block sequence as mapping value: when a seq entry appears
			// at the same indent as the mapping and the last non-trivia was a
			// value separator ":", this sequence is the value of the current key.
			// Build a synthetic block-seq container for these entries.
			if (token.column === indent && lastNonTriviaIsValueSep(children)) {
				const seqChildren: CstNode[] = [];
				while (!atEnd(state)) {
					const seqToken = peek(state);
					if (!seqToken) break;
					if (seqToken.kind === "block-seq-entry" && seqToken.column === indent) {
						appendAll(seqChildren, consumeTrivia(state));
						const entry = consumeLeafToken(state);
						if (entry) seqChildren.push(entry);
						// Consume content after the entry dash
						appendAll(seqChildren, parseSequenceEntryContent(state, indent));
					} else if (isTrivia(seqToken)) {
						appendAll(seqChildren, consumeTrivia(state));
					} else {
						break;
					}
				}
				if (seqChildren.length > 0) {
					children.push(makeContainerNode("block-seq", seqChildren, state.text));
				}
				continue;
			}
			// This entry belongs to a parent sequence, stop
			if (token.column <= indent) break;
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			continue;
		}

		// Flow structures. One left of this mapping is the key of a parent's entry.
		if (isFlowStart(token) && token.column < indent && children.length > 0) break;
		if (token.kind === "flow-map-start") {
			children.push(parseFlowMapping(state));
			continue;
		}
		if (token.kind === "flow-seq-start") {
			children.push(parseFlowSequence(state));
			continue;
		}

		// Anything else: consume as leaf
		const leaf = consumeLeafToken(state);
		if (leaf) children.push(leaf);
	}

	return makeContainerNode("block-map", children, state.text);
}

/**
 * Parse the value part after a ":" in a block mapping.
 */
function parseBlockValue(state: ParserState, parentIndent: number, explicitKey = false): CstNode[] {
	const nodes: CstNode[] = [];

	while (!atEnd(state)) {
		const token = peek(state);
		if (!token) break;

		// Consume inline whitespace ONLY — never via consumeTrivia, which
		// would greedily swallow a trailing comment AND the newline after it,
		// blowing past the line boundary. The loop would then keep consuming
		// the next line's tokens as value content with no column check, so a
		// dedented sibling key after `value # comment` was absorbed into the
		// nested mapping (trailing comment on the last key of a
		// nested block mapping swallowed the following dedent). Comments and
		// newlines end the value line via the branches below.
		if (token.kind === "whitespace") {
			advance(state);
			nodes.push(makeLeafNode("whitespace", token, state.text));
			continue;
		}

		// Newline: peek ahead for nested structure
		if (token.kind === "newline") {
			break;
		}

		// Comment after value
		if (token.kind === "comment") {
			break;
		}

		// Inline flow structures
		if (token.kind === "flow-map-start") {
			nodes.push(parseFlowMapping(state));
			break;
		}
		if (token.kind === "flow-seq-start") {
			nodes.push(parseFlowSequence(state));
			break;
		}

		// Block scalar
		if (isBlockScalarToken(state)) {
			nodes.push(parseBlockScalar(state));
			break;
		}

		// Block sequence starting on the same line as ":" in an explicit
		// mapping (e.g., "? key\n: - one"). Inline sequences after implicit
		// keys (e.g., "key: - a") are invalid per YAML 1.2 §8.2.1 and are
		// left as leaf tokens for the composer to reject.
		if (explicitKey && (token.kind === "block-seq-start" || token.kind === "block-seq-entry")) {
			// The lexer's block-seq-start column may not match the entry
			// column (it uses lineIndent from the ":" indicator). Find the
			// actual entry column to use as the sequence indent.
			const seqIndent = findFirstSeqEntryColumn(state, token.column);
			nodes.push(parseBlockSequence(state, seqIndent));
			break;
		}

		// Compact mapping starting on the same line as ":" in an explicit
		// mapping (YAML 1.2 §8.2.2: l-block-map-explicit-value admits
		// s-l+block-indented, which includes ns-l-compact-mapping). E.g.
		// `? key\n: dependencies:\n    x: 1` — the whole compact mapping is
		// the value. For implicit keys (`key: a: 1`) this stays invalid and
		// the tokens are left for the composer to reject (ZCZC preserved).
		if (
			explicitKey &&
			token.kind === "scalar" &&
			!isBlockScalarToken(state) &&
			hasImplicitMapAhead(state, parentIndent)
		) {
			nodes.push(parseImplicitBlockMapping(state, parentIndent));
			break;
		}

		// Scalar, anchor, alias, tag
		if (token.kind === "scalar" || token.kind === "anchor" || token.kind === "alias" || token.kind === "tag") {
			const leaf = consumeLeafToken(state);
			if (leaf) nodes.push(leaf);
			continue;
		}

		break;
	}

	return nodes;
}

/**
 * Parse a block sequence at the given indentation level.
 */
function parseBlockSequence(state: ParserState, indent: number): CstNode {
	const guarded = guardDepth(state);
	if (guarded !== null) return guarded;
	state.depth++;
	try {
		return parseBlockSequenceInner(state, indent);
	} finally {
		state.depth--;
	}
}

function parseBlockSequenceInner(state: ParserState, indent: number): CstNode {
	const children: CstNode[] = [];

	// Consume the block-seq-start token
	const startToken = peek(state);
	if (startToken?.kind === "block-seq-start") {
		advance(state);
	}

	while (!atEnd(state)) {
		const token = peek(state);
		if (!token) break;

		// Stop conditions
		if (isDocumentBoundary(token)) break;

		// Trivia
		if (isTrivia(token)) {
			appendAll(children, consumeTrivia(state));
			continue;
		}

		// Sequence entry
		if (token.kind === "block-seq-entry") {
			if (token.column < indent) break;
			if (token.column > indent) break;
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			// Parse the entry content
			appendAll(children, parseSequenceEntryContent(state, indent));
			continue;
		}

		// If we hit a map/seq start at higher indent, it's entry content
		if (token.kind === "block-map-start" && token.column > indent) {
			children.push(parseBlockMapping(state, token.column));
			continue;
		}

		if (token.kind === "block-seq-start") {
			if (token.column > indent) {
				children.push(parseBlockSequence(state, token.column));
			} else {
				// Same-indent block-seq-start: the lexer re-emitted a scope
				// marker after returning from deeper nesting. Consume and continue.
				advance(state);
			}
			continue;
		}

		// Otherwise, stop — this belongs to parent
		break;
	}

	return makeContainerNode("block-seq", children, state.text);
}

/**
 * Look ahead (without consuming) to see if a block-map-value token exists
 * before the next newline / document boundary / sequence entry at this indent.
 */
function hasImplicitMapAhead(state: ParserState, seqIndent: number): boolean {
	let flowDepth = 0;
	for (let i = state.pos; i < state.tokens.length; i++) {
		const t = state.tokens[i];
		if (!t) break;
		// Track flow depth so we don't mistake a ":" inside { } or [ ] for a
		// block mapping value indicator.
		if (t.kind === "flow-map-start" || t.kind === "flow-seq-start") {
			flowDepth++;
			continue;
		}
		if (t.kind === "flow-map-end" || t.kind === "flow-seq-end") {
			flowDepth--;
			continue;
		}
		if (flowDepth > 0) continue;
		if (t.kind === "newline") return false;
		// A block scalar is no key, and its token holds the line break that would end the search.
		if (isBlockScalarToken(state, i)) return false;
		if (isDocumentBoundary(t)) return false;
		if (t.kind === "block-seq-entry" && t.column <= seqIndent) return false;
		if (t.kind === "block-map-value") return true;
	}
	return false;
}

/**
 * Parse the content of a sequence entry (after the `-`).
 */
function parseSequenceEntryContent(state: ParserState, seqIndent: number): CstNode[] {
	const nodes: CstNode[] = [];

	// If the immediate next non-trivia token is a nested seq entry (deeper
	// indent), parse it as a nested sequence first. This prevents the implicit
	// mapping check from absorbing nested "- key: value" patterns that belong
	// inside the nested sequence.
	const nextToken = findNextNonTrivia(state);
	if (nextToken && nextToken.kind === "block-seq-entry" && nextToken.column > seqIndent) {
		// Fall through to the main loop which handles nested seq entries
	} else if (nextToken?.kind === "block-map-key" && nextToken.column > seqIndent) {
		// `- ? a`: fall through, the main loop opens the compact mapping
	} else if (hasImplicitMapAhead(state, seqIndent)) {
		// Check if this entry contains an implicit mapping (scalar followed by ":")
		// Wrap everything up to the next entry / doc boundary into a block-map
		nodes.push(parseImplicitBlockMapping(state, seqIndent));
		return nodes;
	}

	while (!atEnd(state)) {
		const token = peek(state);
		if (!token) break;

		// Stop at document boundary
		if (isDocumentBoundary(token)) break;

		// Stop at next sequence entry at same indent
		if (token.kind === "block-seq-entry" && token.column <= seqIndent) break;

		// Nested sequence entry (deeper indent) without a prior block-seq-start:
		// synthesise a nested sequence parse at this indent level.
		if (token.kind === "block-seq-entry" && token.column > seqIndent) {
			nodes.push(parseBlockSequence(state, token.column));
			continue;
		}

		// Trivia
		if (isTrivia(token)) {
			appendAll(nodes, consumeTrivia(state));
			continue;
		}

		// Block structures
		if (token.kind === "block-map-start") {
			// At or below the sequence indent it opens a line of an enclosing mapping.
			if (token.column <= seqIndent) break;
			nodes.push(parseBlockMapping(state, token.column));
			continue;
		}

		if (token.kind === "block-seq-start") {
			// A block-seq-start at or below the current sequence indent is a
			// re-emitted scope marker for a sibling entry — let the parent
			// sequence handler consume it.
			if (token.column <= seqIndent) break;
			nodes.push(parseBlockSequence(state, token.column));
			continue;
		}

		// Flow structures. One not deeper than the dash opens a line of a parent.
		if (isFlowStart(token) && token.column <= seqIndent) break;
		if (token.kind === "flow-map-start") {
			nodes.push(parseFlowMapping(state));
			continue;
		}
		if (token.kind === "flow-seq-start") {
			nodes.push(parseFlowSequence(state));
			continue;
		}

		// Block scalar
		if (isBlockScalarToken(state)) {
			nodes.push(parseBlockScalar(state));
			continue;
		}

		// An explicit key opens a compact mapping at its own column
		if (token.kind === "block-map-key" && token.column > seqIndent) {
			nodes.push(parseBlockMapping(state, token.column, true));
			continue;
		}

		// Scalar, value indicator, anchor, alias, tag
		if (
			token.kind === "scalar" ||
			token.kind === "block-map-value" ||
			token.kind === "block-map-key" ||
			token.kind === "anchor" ||
			token.kind === "alias" ||
			token.kind === "tag"
		) {
			// If a content token appears at or below the sequence indent, it
			// belongs to a parent scope (e.g. a sibling key in the parent mapping).
			if (token.column <= seqIndent) break;
			const leaf = consumeLeafToken(state);
			if (leaf) nodes.push(leaf);
			continue;
		}

		break;
	}

	return nodes;
}

/**
 * Parse an implicit block mapping (no block-map-start token from the lexer).
 * This occurs inside sequence entries like `- a: 1`.
 */
function parseImplicitBlockMapping(state: ParserState, seqIndent: number): CstNode {
	const guarded = guardDepth(state);
	if (guarded !== null) return guarded;
	state.depth++;
	try {
		return parseImplicitBlockMappingInner(state, seqIndent);
	} finally {
		state.depth--;
	}
}

function parseImplicitBlockMappingInner(state: ParserState, seqIndent: number): CstNode {
	const children: CstNode[] = [];
	// Track the indent of the first key in this implicit mapping so we can
	// distinguish "same-level block-map-start" (continuation) from "deeper"
	// (nested sub-mapping).
	let entryIndent = -1;
	let sawExplicitKey = false;

	while (!atEnd(state)) {
		const token = peek(state);
		if (!token) break;

		// Stop at document boundary
		if (isDocumentBoundary(token)) break;

		// Stop at next sequence entry at same or lower indent
		if (token.kind === "block-seq-entry" && token.column <= seqIndent) break;

		// Between the parent's column and that of the first key no line of this mapping can open.
		if (
			token.column > seqIndent &&
			token.column < entryIndent &&
			!isTrivia(token) &&
			token.length > 0 &&
			opensLine(state)
		) {
			advance(state);
			children.push(makeLeafNode("error", token, state.text));
			continue;
		}

		// Stop at an explicit-key indicator (`?`) at or below the parent
		// indent — it introduces the parent mapping's next entry.
		if (token.kind === "block-map-key") {
			if (token.column <= seqIndent) break;
			sawExplicitKey = true;
			if (entryIndent < 0) entryIndent = token.column;
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			appendAll(children, parseCompactCollection(state, token.column));
			continue;
		}

		// Trivia
		if (isTrivia(token)) {
			appendAll(children, consumeTrivia(state));
			continue;
		}

		// Block map value indicator (:)
		if (token.kind === "block-map-value") {
			// A `:` at or below the parent indent terminates this compact
			// mapping — it is the parent's next value indicator (e.g. the
			// `:` of a following explicit entry), not one of our pairs.
			if (token.column <= seqIndent && children.length > 0) break;
			if (entryIndent < 0) entryIndent = token.column;
			const isExplicitValue = sawExplicitKey && opensLine(state);
			sawExplicitKey = false;
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			if (isExplicitValue) {
				const compactValue = parseCompactCollection(state, token.column);
				appendAll(children, compactValue);
				if (endsInCollection(compactValue)) continue;
			}
			// After ":", consume the value
			appendAll(children, parseBlockValue(state, seqIndent, isExplicitValue));
			continue;
		}

		// Scalar (key), anchor, tag, alias
		if (token.kind === "scalar" || token.kind === "anchor" || token.kind === "alias" || token.kind === "tag") {
			if (isBlockScalarToken(state)) {
				children.push(parseBlockScalar(state));
				continue;
			}
			// If this content token is at or below the parent sequence indent
			// AND we already have entries, it belongs to a parent scope.
			if (entryIndent >= 0 && token.column <= seqIndent) break;
			// Track the indent of the first key
			if (entryIndent < 0) {
				entryIndent = token.column;
			}
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			continue;
		}

		// Block-map-start at the same indent as our entries is just the lexer
		// re-emitting a scope marker — consume it and keep going.
		if (token.kind === "block-map-start") {
			if (entryIndent >= 0 && token.column <= entryIndent) {
				// Same-level or shallower: just skip the zero-width marker
				advance(state);
				continue;
			}
			// Deeper indent: nested sub-mapping
			children.push(parseBlockMapping(state, token.column));
			continue;
		}
		if (token.kind === "block-seq-start") {
			// Stop if the block-seq-start is at the parent sequence indent —
			// it belongs to the parent, not this implicit mapping's value.
			if (token.column <= seqIndent && children.length > 0) break;
			children.push(parseBlockSequence(state, token.column));
			continue;
		}
		// The value of a later key, at the column of the keys. The lexer opened
		// that column for the first such sequence and marks none after it.
		if (
			token.kind === "block-seq-entry" &&
			token.column === entryIndent &&
			opensLine(state) &&
			lastNonTriviaIsValueSep(children)
		) {
			children.push(parseBlockSequence(state, token.column));
			continue;
		}

		// Flow structures
		if (isFlowStart(token) && entryIndent >= 0 && token.column <= seqIndent) break;
		if (token.kind === "flow-map-start") {
			if (entryIndent < 0) entryIndent = token.column;
			children.push(parseFlowMapping(state));
			continue;
		}
		if (token.kind === "flow-seq-start") {
			if (entryIndent < 0) entryIndent = token.column;
			children.push(parseFlowSequence(state));
			continue;
		}

		// Anything else
		const leaf = consumeLeafToken(state);
		if (leaf) children.push(leaf);
	}

	return makeContainerNode("block-map", children, state.text);
}

/**
 * Parse a single document from the token stream.
 */
function parseDocument(state: ParserState): CstNode {
	const children: CstNode[] = [];

	// Consume leading directives
	while (!atEnd(state)) {
		const token = peek(state);
		if (!token) break;

		// A byte order mark belongs to the document it opens (YAML 1.2 §9.1.1):
		// ending the prefix at it would read an empty document before a `---`.
		if (token.kind === "directive" || token.kind === "byte-order-mark") {
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			continue;
		}

		if (isTrivia(token) && token.kind !== "comment") {
			// Consume trivia before document-start
			appendAll(children, consumeTrivia(state));
			continue;
		}

		if (token.kind === "comment") {
			// Before document-start, comments can be directives-adjacent
			const nextNonTrivia = findNextNonTrivia(state);
			if (nextNonTrivia?.kind === "directive" || nextNonTrivia?.kind === "document-start") {
				appendAll(children, consumeTrivia(state));
				continue;
			}
			break;
		}

		break;
	}

	// Consume document-start marker if present
	if (!atEnd(state)) {
		const token = peek(state);
		if (token?.kind === "document-start") {
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
		}
	}

	// Parse document content
	while (!atEnd(state)) {
		const token = peek(state);
		if (!token) break;

		// Stop at next document boundary
		if (token.kind === "document-start") break;
		if (token.kind === "document-end") {
			const leaf = consumeLeafToken(state);
			if (leaf) children.push(leaf);
			// Consume trailing trivia after document-end
			while (!atEnd(state)) {
				const t = peek(state);
				if (!t) break;
				if (t.kind === "newline" || t.kind === "whitespace" || t.kind === "comment") {
					appendAll(children, consumeTrivia(state));
				} else {
					break;
				}
			}
			break;
		}

		// Trivia
		if (isTrivia(token)) {
			appendAll(children, consumeTrivia(state));
			continue;
		}

		// Block structures
		if (token.kind === "block-map-start") {
			children.push(parseBlockMapping(state, token.column));
			continue;
		}

		if (token.kind === "block-seq-start") {
			children.push(parseBlockSequence(state, token.column));
			continue;
		}

		// Flow structures
		if (token.kind === "flow-map-start") {
			children.push(parseFlowMapping(state));
			continue;
		}
		if (token.kind === "flow-seq-start") {
			children.push(parseFlowSequence(state));
			continue;
		}

		// Block scalar
		if (isBlockScalarToken(state)) {
			children.push(parseBlockScalar(state));
			continue;
		}

		// Any other token
		const leaf = consumeLeafToken(state);
		if (leaf) children.push(leaf);
	}

	return makeContainerNode("document", children, state.text);
}

/**
 * Find the next token that is neither trivia nor a byte order mark, without consuming.
 */
function findNextNonTrivia(state: ParserState): YamlToken | undefined {
	for (let i = state.pos; i < state.tokens.length; i++) {
		const t = state.tokens[i];
		if (t && !isTrivia(t) && t.kind !== "byte-order-mark") return t;
	}
	return undefined;
}

/** The CST documents of a text. */
interface CstStream {
	readonly documents: ReadonlyArray<CstNode>;
	/** Set when the last document nests past the budget: where the parse stopped inside it. */
	readonly cutAt?: number;
}

/**
 * Parse all documents from the token stream.
 */
function parseDocuments(tokens: ReadonlyArray<YamlToken>, text: string): CstStream {
	const state: ParserState = { tokens, text, pos: 0, depth: 0 };
	const documents: CstNode[] = [];

	if (atEnd(state)) {
		// Empty input — return a single empty document
		return { documents: [{ type: "document", source: "", offset: 0, length: 0, children: [] }] };
	}

	while (!atEnd(state)) {
		const before = state.pos;
		const doc = parseDocument(state);

		// Skip bare document-end markers that don't contain any content.
		// A document is content-free if it only contains trivia (whitespace,
		// newline, comment) and document-end nodes. Per YAML spec, a standalone
		// `...` without preceding content does not produce a document.
		const hasDocStart = doc.children?.some((c) => c.type === "whitespace" && c.source === "---");
		// A closer with no opener is a "whitespace" node, and content to refuse.
		const hasContent = doc.children?.some(
			(c) =>
				(c.type !== "whitespace" || c.source === "]" || c.source === "}") &&
				c.type !== "newline" &&
				c.type !== "comment",
		);
		if (hasDocStart || hasContent || documents.length === 0) {
			documents.push(doc);
		}

		// Safety: if no progress was made, force-advance to avoid infinite loop
		if (state.pos === before && !atEnd(state)) {
			state.pos++;
		}
	}

	return state.cutAt === undefined ? { documents } : { documents, cutAt: state.cutAt };
}

// ---------------------------------------------------------------------------
// Engine API
// ---------------------------------------------------------------------------

/**
 * Parse YAML source text and collect all CST document nodes into an array.
 *
 * Each CST node preserves every character of the original input, including
 * whitespace, comments, and structural indicators. No value interpretation
 * occurs at this stage — `true` is still the string `"true"`.
 */
export function parseCSTAll(source: string): ReadonlyArray<CstNode> {
	return parseCSTStream(source).documents;
}

/**
 * {@link parseCSTAll}, with the offset the parse stopped at when a document
 * nests past the depth budget. That document is the last one, and incomplete.
 */
export function parseCSTStream(source: string): CstStream {
	const text = normalizeLineBreaks(source);
	return parseDocuments(lexAll(text), text);
}
