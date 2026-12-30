// The mutually-recursive YAML AST: YamlScalar, YamlMap, YamlSeq, YamlPair,
// YamlAlias and the YamlNode union, co-located in one module to break the
// import cycle inherent in the recursive node types.
//
// Nodes deliberately carry no parent pointers (circular references would
// break structural equality, serialization and Schema encode/decode). Child
// relationships are expressed via `items`/`key`/`value`, and the recursive
// types are handled with `Schema.suspend`.

import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { Path, Segment } from "./edit.js";
import { Range } from "./edit.js";

/**
 * YAML scalar presentation styles.
 *
 * @public
 */
export const ScalarStyle = Schema.Literals([
	"plain",
	"single-quoted",
	"double-quoted",
	"block-literal",
	"block-folded",
]);

/**
 * The union of all scalar style string literals.
 *
 * @public
 */
export type ScalarStyle = typeof ScalarStyle.Type;

/**
 * YAML collection presentation styles.
 *
 * @public
 */
export const CollectionStyle = Schema.Literals(["block", "flow"]);

/**
 * The union of all collection style string literals.
 *
 * @public
 */
export type CollectionStyle = typeof CollectionStyle.Type;

/**
 * Quote characters available to the stringifier's plain-scalar fallback: the
 * style a `plain`-styled scalar is rendered in when it turns out to require
 * quoting. Referenced by the `quoteStyle` field of `Yaml.StringifyOptions`;
 * unlike `ScalarStyle` it is a stringify-option vocabulary, never a property
 * of a composed node.
 *
 * @public
 */
export const QuoteStyle = Schema.Literals(["single", "double"]);

/**
 * The union of all fallback quote style string literals.
 *
 * @public
 */
export type QuoteStyle = typeof QuoteStyle.Type;

/**
 * Foreign resolution dialects the stringifier's plain-scalar fallback can
 * defend against: setting the `quoteCompat` field of `Yaml.StringifyOptions`
 * to `"yaml-1.1"` additionally quotes every plain scalar a YAML 1.1 parser
 * (js-yaml, PyYAML, libyaml, and the `yaml` npm package's YAML 1.1 schema,
 * whose lenient resolvers set the outer bound) would implicitly resolve to a
 * non-string —
 * `yes`/`no`/`on`/`off` booleans, ISO 8601 and space-separated timestamps,
 * sexagesimal `1:30`, underscored `1_000` and base-2/8/16 numbers. Like
 * `QuoteStyle` it is a stringify-option vocabulary, never a property of a
 * composed node.
 *
 * @public
 */
export const QuoteCompat = Schema.Literals(["yaml-1.1"]);

/**
 * The union of all quote-compat dialect string literals.
 *
 * @public
 */
export type QuoteCompat = typeof QuoteCompat.Type;

/**
 * Block-scalar chomping indicators (`-` strip, default clip, `+` keep).
 * Referenced by the {@link YamlNode.YamlScalar} `chomp` field schema.
 *
 * @public
 */
export const ScalarChomp = Schema.Literals(["strip", "clip", "keep"]);

/**
 * The union of all block-scalar chomping indicator string literals.
 *
 * @public
 */
export type ScalarChomp = typeof ScalarChomp.Type;

/**
 * A YAML scalar AST node, representing a leaf value such as a string,
 * number, boolean, or null.
 *
 * - `value` — the resolved JavaScript value (null, boolean, number, bigint or
 *   string).
 * - `style` — the scalar presentation style in the source document.
 * - `tag` — optional explicit YAML tag (e.g. `!!str`, `!!int`).
 * - `anchor` — optional anchor name for aliasing.
 * - `tagRange` — the source span of the tag token as written (`!!str`,
 *   `!local`, a verbatim `!<tag:example.com,2000:x>` whole), when the node
 *   came from source with a tag; absent on synthetic nodes.
 * - `anchorRange` — the source span of the anchor token as written (`&name`,
 *   including the `&`), when the node came from source with an anchor;
 *   absent on synthetic nodes.
 * - `commentBefore` — own-line comment text directly above the node
 *   (multiple consecutive comment lines join with `\n`).
 * - `comment` — trailing comment text on the node's line (strictly trailing;
 *   own-line comments live on `commentBefore`).
 * - `spaceBefore` — `true` when a blank line precedes the node (and its
 *   `commentBefore` block, when present) in the source.
 * - `chomp` — block-scalar chomping indicator, when the scalar is a block
 *   scalar.
 * - `blockIndent` — the EXPLICIT indentation-indicator digit from a block
 *   scalar's header (`|2`, `>1+`), when the source spelled one; absent when
 *   the header let the reader auto-detect the indent.
 * - `raw` — the raw source text, preserved when it differs from the resolved
 *   value in a way stringification needs to know about.
 * - `sourceMultiline` — `true` when the source span covers two or more lines;
 *   absent on synthetic nodes.
 * - `offset` / `length` — the node's span in the source. The span covers
 *   the scalar's content only, never its tag or anchor (those are
 *   `tagRange` / `anchorRange`). A scalar with properties but no content
 *   (`a: !!null`, `- &x`) is zero-length, positioned immediately after its
 *   last property token.
 *
 * @public
 */
export class YamlScalar extends Schema.TaggedClass<YamlScalar>()("YamlScalar", {
	value: Schema.Unknown,
	tag: Schema.optionalKey(Schema.String),
	style: ScalarStyle,
	anchor: Schema.optionalKey(Schema.String),
	tagRange: Schema.optionalKey(Range),
	anchorRange: Schema.optionalKey(Range),
	commentBefore: Schema.optionalKey(Schema.String),
	comment: Schema.optionalKey(Schema.String),
	spaceBefore: Schema.optionalKey(Schema.Boolean),
	chomp: Schema.optionalKey(ScalarChomp),
	blockIndent: Schema.optionalKey(Schema.Number),
	raw: Schema.optionalKey(Schema.String),
	sourceMultiline: Schema.optionalKey(Schema.Boolean),
	offset: Schema.Number,
	length: Schema.Number,
}) {
	/**
	 * Navigate to a descendant by path: the names of mapping keys and the
	 * indices of sequence items. `Option.none()` when any segment cannot be
	 * resolved. Pure.
	 *
	 * A segment names the entry `YamlFormat.modify` edits at the same path. In a
	 * mapping it is the name `Yaml.parse` gives the key: `"90"` and the number
	 * `90` both find `90: 1` and `"90": 1`, and `""` finds an empty key and a
	 * `null` one. An alias has the name of the scalar it stands for, where the
	 * anchor is in this subtree, and a mapping or a sequence as a key has none.
	 * Where two keys have one name, the last one is found, as its value is the
	 * one that is read. In a sequence a segment is a non-negative integer, or
	 * its decimal digits as a string: `0` or `"0"`, not `"00"`.
	 *
	 * A key with nothing behind it (`a:`) has no node to find, so the result is
	 * none, though `YamlFormat.modify` writes a value there.
	 */
	find(path: Path): Option.Option<YamlNode> {
		return findByPath(this, path);
	}

	/**
	 * Find the deepest node whose span contains `offset` (half-open interval),
	 * or `Option.none()` when the offset falls outside this subtree. Pure.
	 */
	findAtOffset(offset: number): Option.Option<YamlNode> {
		return findDeepestAtOffset(this, offset);
	}

	/**
	 * Return the path from this node to the given descendant node (matched by
	 * reference identity), or `Option.none()` when it is not in this subtree
	 * or no path finds it: in a mapping or a sequence used as a key, or under
	 * a key that a later one of the same name hides. A key has the path of its
	 * entry, and every mapping segment is a string.
	 * The inverse of {@link YamlNode.YamlScalar.find}. Pure.
	 */
	pathOf(node: YamlNode): Option.Option<Path> {
		return pathToNode(this, node);
	}

	/**
	 * The scalar's text as written in the source, before resolution: an
	 * unquoted `0.10` reads `"0.10"` here while `value` is `0.1`.
	 *
	 * @remarks
	 * Returns `text.slice(offset, offset + length)`. `text` must be the same
	 * string the document was parsed from — the span's offsets are relative
	 * to it, and a different string yields an unrelated slice. The span is
	 * the scalar's content only: quotes are included for a quoted scalar
	 * (`'q'`, `"q"`), and a block scalar includes its `|` / `>` header line;
	 * a tag or anchor is never included (see `tagRange` / `anchorRange`). A
	 * zero-length span — a synthetic node, or a scalar with properties but
	 * no content such as `a: !!null` — returns `""`.
	 *
	 * @param text - The source the document was parsed from.
	 * @returns The scalar's source text.
	 */
	sourceText(text: string): string {
		return text.slice(this.offset, this.offset + this.length);
	}

	/**
	 * Reconstruct the plain JavaScript value of this subtree. Aliases resolve
	 * through `anchors`: the walk adds each anchor it meets, so an alias stands
	 * for the last node of that name before it, also where an alias of an outer
	 * node repeats it. Unresolvable aliases yield `null`. Pure and total.
	 *
	 * With no error channel, it cannot refuse a mapping or a sequence used as a
	 * key, and writes one as `""`. `Yaml.parse` fails on such a key: use it
	 * where the value must be complete.
	 */
	toValue(anchors?: Map<string, YamlNode>): unknown {
		return nodeToValue(this, anchors, newBudget());
	}
}

/**
 * A YAML alias AST node, referencing a previously defined anchor by name
 * (without the leading `*`).
 *
 * Carries the same comment triple as every other node class — see
 * {@link YamlNode.YamlScalar} for the field semantics. An alias is a node like any
 * other and a comment can legally sit above or after one.
 *
 * @public
 */
export class YamlAlias extends Schema.TaggedClass<YamlAlias>()("YamlAlias", {
	name: Schema.String,
	offset: Schema.Number,
	length: Schema.Number,
	commentBefore: Schema.optionalKey(Schema.String),
	comment: Schema.optionalKey(Schema.String),
	spaceBefore: Schema.optionalKey(Schema.Boolean),
}) {
	/** See `YamlScalar.find`. Pure. */
	find(path: Path): Option.Option<YamlNode> {
		return findByPath(this, path);
	}

	/** See `YamlScalar.findAtOffset`. Pure. */
	findAtOffset(offset: number): Option.Option<YamlNode> {
		return findDeepestAtOffset(this, offset);
	}

	/** See `YamlScalar.pathOf`. Pure. */
	pathOf(node: YamlNode): Option.Option<Path> {
		return pathToNode(this, node);
	}

	/** See `YamlScalar.toValue`. Pure and total. */
	toValue(anchors?: Map<string, YamlNode>): unknown {
		return nodeToValue(this, anchors, newBudget());
	}
}

/**
 * The encoded (plain-object) form of a {@link YamlNode.YamlScalar} — the class fields
 * without the instance methods. Named so the recursive {@link YamlNode.(YamlNode:variable)}
 * codec can state its encoded side without a circular type annotation.
 *
 * @public
 */
export interface ScalarEncoded extends Schema.Codec.Encoded<typeof YamlScalar> {}

/**
 * The encoded (plain-object) form of a {@link YamlNode.YamlMap}. See
 * {@link YamlNode.ScalarEncoded} for why the encoded forms are named interfaces.
 *
 * @public
 */
export interface MapEncoded extends Schema.Codec.Encoded<typeof YamlMap> {}

/**
 * The encoded (plain-object) form of a {@link YamlNode.YamlSeq}. See
 * {@link YamlNode.ScalarEncoded} for why the encoded forms are named interfaces.
 *
 * @public
 */
export interface SeqEncoded extends Schema.Codec.Encoded<typeof YamlSeq> {}

/**
 * The encoded (plain-object) form of a {@link YamlNode.YamlAlias}. See
 * {@link YamlNode.ScalarEncoded} for why the encoded forms are named interfaces.
 *
 * @public
 */
export interface AliasEncoded extends Schema.Codec.Encoded<typeof YamlAlias> {}

/**
 * A discriminated-union schema covering all four YAML AST value node types:
 * {@link YamlNode.YamlScalar}, {@link YamlNode.YamlMap}, {@link YamlNode.YamlSeq} and {@link YamlNode.YamlAlias}.
 * Defined lazily via `Schema.suspend` to break the recursive reference chain
 * `YamlNode → YamlMap → YamlPair → YamlNode`.
 *
 * @remarks
 * Construct member nodes via their class's `.make(...)` (e.g.
 * `YamlScalar.make(...)`), never `new YamlScalar(...)` — the internal
 * composer's hot-path `new` construction is the one recorded exception, kept
 * internal to the engine for its allocation-sensitive walk.
 *
 * @public
 */
export const YamlNode: Schema.Codec<
	YamlScalar | YamlMap | YamlSeq | YamlAlias,
	ScalarEncoded | MapEncoded | SeqEncoded | AliasEncoded
> = Schema.suspend(() => Schema.Union([YamlScalar, YamlMap, YamlSeq, YamlAlias]));

/**
 * The union of all YAML AST value node types.
 *
 * @public
 */
export type YamlNode = YamlScalar | YamlMap | YamlSeq | YamlAlias;

/**
 * A YAML key-value pair AST node, representing one entry within a mapping.
 * `value` is `null` when absent (e.g. `key:` with no value).
 *
 * Comments belong to the pair's `key` and `value` nodes, but for one place: an
 * own-line comment above the entry leads the `key`, and a trailing comment on
 * the entry's line follows the `value`. Two slots rather than one is what lets
 * `a: # kc` keep its comment where the author wrote it, on the key, instead of
 * relocating it onto the value's line.
 *
 * - `comment` — the comment on the line of the `:` of an entry written with a
 *   `?`, whatever kind of node its key is: `? [a]` with `: # c` below, and the
 *   value on the lines below that, or none. So is one behind the `:` of a key
 *   that needs a `?` to be written, such as a collection. An entry with a
 *   simple key is written `a: # c`, where the comment is the key's when it is
 *   read again.
 *
 * @public
 */
export class YamlPair extends Schema.TaggedClass<YamlPair>()("YamlPair", {
	key: Schema.suspend((): typeof YamlNode => YamlNode),
	value: Schema.NullOr(Schema.suspend((): typeof YamlNode => YamlNode)),
	comment: Schema.optionalKey(Schema.String),
}) {}

/**
 * A `commentAfter` of a collection is no field: its comments are `comment`,
 * `commentInside` and the `comment` of a pair. A decode ignores a key it does
 * not know, so this one is named here and refused, or the comment would be
 * lost without a word. The type hides it, for a reader of the field is to fail
 * to compile.
 */
const refusedFields: Record<never, never> = {
	commentAfter: Schema.optionalKey(
		Schema.Never.annotate({ message: "Use comment, commentInside or the comment of a pair" }),
	),
};

/**
 * A YAML mapping AST node, representing a collection of {@link YamlNode.YamlPair}
 * entries.
 *
 * - `style` — the presentation style: `"block"` or `"flow"`.
 * - `tag` / `anchor` — optional explicit tag and anchor name.
 * - `tagRange` / `anchorRange` — the source spans of the tag and anchor
 *   tokens as written (sigils included), when the mapping came from source
 *   with that property; absent on synthetic nodes. The mapping's own
 *   `offset` / `length` exclude them.
 * - `commentBefore` — own-line comment text directly above the mapping.
 * - `comment` — the comment behind the mapping: the own-line comment lines
 *   after the last entry of a block mapping (still at its item indent), or the
 *   comment behind the closing bracket of a flow mapping, on one line or
 *   several.
 * - `commentInside` — the comment lines inside the brackets of a flow
 *   mapping, after its last entry and before the closing bracket. An empty
 *   mapping is written `{}` with these lines behind it, ahead of `comment`,
 *   and one in block style writes them below its last entry.
 * - `spaceBefore` — `true` when a blank line precedes the mapping.
 * - `sourceMultiline` — `true` when the source span covers two or more lines;
 *   used by the canonical stringifier. Absent on synthetic nodes.
 *
 * A `commentAfter` on an encoded mapping is refused, and does not decode. Its
 * JSON Schema says so too: that property is there with a schema that no value
 * matches (`{ "not": {} }`).
 *
 * @public
 */
export class YamlMap extends Schema.TaggedClass<YamlMap>()("YamlMap", {
	...refusedFields,
	items: Schema.Array(Schema.suspend((): typeof YamlPair => YamlPair)),
	tag: Schema.optionalKey(Schema.String),
	anchor: Schema.optionalKey(Schema.String),
	tagRange: Schema.optionalKey(Range),
	anchorRange: Schema.optionalKey(Range),
	style: CollectionStyle,
	commentBefore: Schema.optionalKey(Schema.String),
	comment: Schema.optionalKey(Schema.String),
	commentInside: Schema.optionalKey(Schema.String),
	spaceBefore: Schema.optionalKey(Schema.Boolean),
	sourceMultiline: Schema.optionalKey(Schema.Boolean),
	offset: Schema.Number,
	length: Schema.Number,
}) {
	/** See `YamlScalar.find`. Pure. */
	find(path: Path): Option.Option<YamlNode> {
		return findByPath(this, path);
	}

	/** See `YamlScalar.findAtOffset`. Pure. */
	findAtOffset(offset: number): Option.Option<YamlNode> {
		return findDeepestAtOffset(this, offset);
	}

	/** See `YamlScalar.pathOf`. Pure. */
	pathOf(node: YamlNode): Option.Option<Path> {
		return pathToNode(this, node);
	}

	/** See `YamlScalar.toValue`. Pure and total. */
	toValue(anchors?: Map<string, YamlNode>): unknown {
		return nodeToValue(this, anchors, newBudget());
	}
}

/**
 * A YAML sequence AST node, representing an ordered list of
 * {@link YamlNode.(YamlNode:type)} values.
 *
 * - `style` — the presentation style: `"block"` or `"flow"`.
 * - `tag` / `anchor` — optional explicit tag and anchor name.
 * - `tagRange` / `anchorRange` — the source spans of the tag and anchor
 *   tokens as written (sigils included), when the sequence came from source
 *   with that property; absent on synthetic nodes. The sequence's own
 *   `offset` / `length` exclude them.
 * - `commentBefore` — own-line comment text directly above the sequence.
 * - `comment` — the comment behind the sequence: the own-line comment lines
 *   after the last item of a block sequence (still at its item indent), or the
 *   comment behind the closing bracket of a flow sequence, on one line or
 *   several.
 * - `commentInside` — the comment lines inside the brackets of a flow
 *   sequence, after its last item and before the closing bracket. An empty
 *   sequence is written `[]` with these lines behind it, ahead of `comment`,
 *   and one in block style writes them below its last item.
 * - `spaceBefore` — `true` when a blank line precedes the sequence.
 *
 * A `commentAfter` on an encoded sequence is refused, and does not decode. Its
 * JSON Schema says so too: that property is there with a schema that no value
 * matches (`{ "not": {} }`).
 *
 * @public
 */
export class YamlSeq extends Schema.TaggedClass<YamlSeq>()("YamlSeq", {
	...refusedFields,
	items: Schema.Array(Schema.suspend((): typeof YamlNode => YamlNode)),
	tag: Schema.optionalKey(Schema.String),
	anchor: Schema.optionalKey(Schema.String),
	tagRange: Schema.optionalKey(Range),
	anchorRange: Schema.optionalKey(Range),
	style: CollectionStyle,
	commentBefore: Schema.optionalKey(Schema.String),
	comment: Schema.optionalKey(Schema.String),
	commentInside: Schema.optionalKey(Schema.String),
	spaceBefore: Schema.optionalKey(Schema.Boolean),
	sourceMultiline: Schema.optionalKey(Schema.Boolean),
	offset: Schema.Number,
	length: Schema.Number,
}) {
	/** See `YamlScalar.find`. Pure. */
	find(path: Path): Option.Option<YamlNode> {
		return findByPath(this, path);
	}

	/** See `YamlScalar.findAtOffset`. Pure. */
	findAtOffset(offset: number): Option.Option<YamlNode> {
		return findDeepestAtOffset(this, offset);
	}

	/** See `YamlScalar.pathOf`. Pure. */
	pathOf(node: YamlNode): Option.Option<Path> {
		return pathToNode(this, node);
	}

	/** See `YamlScalar.toValue`. Pure and total. */
	toValue(anchors?: Map<string, YamlNode>): unknown {
		return nodeToValue(this, anchors, newBudget());
	}
}

// ── Shared method implementations ───────────────────────────────────────────
// Module-level so the four union classes share one body each. Declared after
// the classes; function declarations hoist.

/** The name a key has on the object its mapping is read as, `undefined` for a collection. */
export type KeyName = (key: YamlNode) => string | undefined;

/**
 * How a segment of a path finds the keys of the tree at `root`: by the names
 * `Yaml.parse` gives them.
 */
export function keyNameIn(root: YamlNode): KeyName {
	let targets: ReadonlyMap<YamlAlias, YamlNode> | undefined;
	return (key) => {
		if (key instanceof YamlAlias) targets ??= aliasTargets(root);
		const node = key instanceof YamlAlias ? targets?.get(key) : key;
		return node instanceof YamlScalar ? propertyName(node.value) : undefined;
	};
}

/** Where the entry `segment` names stands in `map`, or -1. Of two keys with one name, the value of the last one is read. */
export const entryIndex = (map: YamlMap, segment: Segment, nameOf: KeyName): number =>
	map.items.findLastIndex(({ key }) => nameOf(key) === String(segment));

/** The index `segment` gives in a sequence: a non-negative integer, or a string of its decimal digits. */
export function sequenceIndex(segment: Segment): number | undefined {
	const index = typeof segment === "number" ? segment : /^(?:0|[1-9][0-9]*)$/.test(segment) ? Number(segment) : -1;
	return Number.isInteger(index) && index >= 0 ? index : undefined;
}

function findByPath(root: YamlNode, path: Path): Option.Option<YamlNode> {
	const nameOf = keyNameIn(root);
	let current: YamlNode | null | undefined = root;
	for (const segment of path) {
		if (current instanceof YamlMap) {
			current = current.items[entryIndex(current, segment, nameOf)]?.value;
		} else if (current instanceof YamlSeq) {
			const index = sequenceIndex(segment);
			current = index === undefined ? undefined : current.items[index];
		} else {
			return Option.none();
		}
	}
	return Option.fromNullishOr(current);
}

/**
 * Half-open interval test `[offset, offset + length)` so a cursor positioned
 * immediately after a node is NOT considered inside it.
 */
function containsOffset(node: YamlNode, offset: number): boolean {
	return offset >= node.offset && offset < node.offset + node.length;
}

function findDeepestAtOffset(node: YamlNode, offset: number): Option.Option<YamlNode> {
	if (!containsOffset(node, offset)) {
		return Option.none();
	}

	if (node instanceof YamlMap) {
		for (const pair of node.items) {
			const keyResult = findDeepestAtOffset(pair.key, offset);
			if (Option.isSome(keyResult)) return keyResult;
			if (pair.value !== null) {
				const valResult = findDeepestAtOffset(pair.value, offset);
				if (Option.isSome(valResult)) return valResult;
			}
		}
	}

	if (node instanceof YamlSeq) {
		for (const item of node.items) {
			const itemResult = findDeepestAtOffset(item, offset);
			if (Option.isSome(itemResult)) return itemResult;
		}
	}

	// This node contains the offset but no child does — this is the deepest
	return Option.some(node);
}

function pathToNode(root: YamlNode, target: YamlNode): Option.Option<Path> {
	const path: Array<Segment> = [];
	return descendToNode(root, target, path, keyNameIn(root)) ? Option.some(path) : Option.none();
}

/**
 * Depth-first identity search accumulating the segments `find` takes. What
 * `find` cannot reach is passed over: an entry whose key is a collection, and
 * one with the name of a later entry.
 */
function descendToNode(node: YamlNode, target: YamlNode, path: Array<Segment>, nameOf: KeyName): boolean {
	if (node === target) {
		return true;
	}

	if (node instanceof YamlMap) {
		const entries = new Map<string, YamlPair>();
		for (const pair of node.items) {
			const name = nameOf(pair.key);
			if (name !== undefined) entries.set(name, pair);
		}
		for (const [name, { key, value }] of entries) {
			path.push(name);
			if (key === target || (value !== null && descendToNode(value, target, path, nameOf))) return true;
			path.pop();
		}
	}

	if (node instanceof YamlSeq) {
		for (let i = 0; i < node.items.length; i++) {
			path.push(i);
			if (descendToNode(node.items[i] as YamlNode, target, path, nameOf)) return true;
			path.pop();
		}
	}

	return false;
}

/** Set a mapping key as an own data property — `__proto__` included. */
function setOwnProperty(obj: Record<string, unknown>, key: string, value: unknown): void {
	if (key === "__proto__") {
		// Own data property, not a prototype mutation — matches JSON.parse
		// semantics and the jsonc precedent.
		Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
	} else {
		obj[key] = value;
	}
}

/**
 * Thrown by the value-extraction walk when alias expansion materializes more
 * output nodes than the budget allows — the YAML "billion laughs" guard. A
 * chain of aliases each referencing the previous (`a2: [*a1×10]`, `a3:
 * [*a2×10]`, …) multiplies output size exponentially while the alias-*token*
 * count stays small, so the composer's per-token `maxAliasCount` limit does
 * not catch it; only bounding the expanded node count does.
 *
 * Not re-exported from `YamlNode.ts` — the value parse
 * catches it and materializes a fatal `AliasCountExceeded` `YamlParseError`
 * (or, for `Yaml.equals`, treats the input as malformed).
 */
export class AliasExpansionBudgetExceeded extends Error {
	constructor(message: string) {
		super(message);
		this.name = "AliasExpansionBudgetExceeded";
	}
}

/**
 * Multiplier converting a `maxAliasCount` budget into a cap on the number of
 * output nodes materialized *through alias expansion*. Deliberately generous:
 * alias-free content never ticks the counter (see {@link nodeToValue}), so a
 * large but benign document — or a single alias referencing a large alias-free
 * block — stays far under the cap, while an exponential alias chain accumulates
 * across the shared budget and trips it long before the heap is exhausted.
 */
const ALIAS_EXPANSION_FACTOR = 10_000;

/**
 * How deep a value may nest through aliases. A document nests 256 levels at
 * most, but each alias can add as many again, and the walk recurses per level.
 * The call stack overflows from about 5,000.
 */
const MAX_EXPANSION_DEPTH = 1024;

/** The output-node cap for a given `maxAliasCount`. */
export function aliasExpansionLimit(maxAliasCount: number): number {
	return (maxAliasCount + 1) * ALIAS_EXPANSION_FACTOR;
}

/** Default cap for a direct `toValue()` call, matching the default `maxAliasCount` of 100. */
const DEFAULT_ALIAS_EXPANSION_LIMIT = aliasExpansionLimit(100);

/** Mutable counter carried through one value-extraction walk. */
interface ExpansionBudget {
	count: number;
	readonly limit: number;
	/** The nodes the aliases being expanded stand for. One met again holds itself, and has no end. */
	readonly expanding: Set<YamlNode>;
	/** The anchored nodes met so far. An expansion meets them again, and gives no name its node anew. */
	readonly registered: Set<YamlNode>;
	/** What each alias met so far stands for: the last node of its name where the alias stands, not where it is expanded. */
	readonly targets: Map<YamlAlias, YamlNode | undefined>;
	/**
	 * Collects the mappings and sequences found in key position, which a plain
	 * value cannot hold. Absent for a direct `toValue()` call, which has no
	 * error channel and writes such a key as `""`.
	 */
	readonly collectionKeys?: Array<YamlNode>;
}

/** A fresh budget: the default limit serves a direct `toValue()` call. */
function newBudget(limit = DEFAULT_ALIAS_EXPANSION_LIMIT, collectionKeys?: Array<YamlNode>): ExpansionBudget {
	return {
		count: 0,
		limit,
		expanding: new Set(),
		registered: new Set(),
		targets: new Map(),
		...(collectionKeys === undefined ? {} : { collectionKeys }),
	};
}

/**
 * Value extraction with an explicit alias-expansion budget derived from
 * `maxAliasCount`. The `Yaml` module drives this so a `maxAliasCount` from parse
 * options bounds the "billion laughs" expansion; throws
 * {@link AliasExpansionBudgetExceeded} when the cap is exceeded. Every
 * mapping or sequence used as a key, or alias of one, is pushed onto
 * `collectionKeys`: the returned value has lost it, so a caller with an entry
 * there must fail. Not re-exported from `YamlNode.ts`.
 */
export function nodeToJsValue(
	node: YamlNode | null,
	anchors: Map<string, YamlNode>,
	maxAliasCount: number,
	collectionKeys: Array<YamlNode>,
): unknown {
	return nodeToValue(node, anchors, newBudget(aliasExpansionLimit(maxAliasCount), collectionKeys));
}

const isCollection = (node: YamlNode | null | undefined): node is YamlMap | YamlSeq =>
	node instanceof YamlMap || node instanceof YamlSeq;

/**
 * Give the node's anchor to later aliases, so an alias resolves to the last
 * anchor of its name before it and not to the last one of the document.
 */
function registerAnchor(node: YamlNode, anchors: Map<string, YamlNode> | undefined, budget: ExpansionBudget): void {
	if (anchors === undefined || node instanceof YamlAlias || node.anchor === undefined) return;
	if (budget.expanding.size > 0 && budget.registered.has(node)) return;
	budget.registered.add(node);
	anchors.set(node.anchor, node);
}

/** The node an alias stands for, the same one in every expansion that holds the alias. */
function aliasTarget(
	alias: YamlAlias,
	anchors: Map<string, YamlNode> | undefined,
	budget: ExpansionBudget,
): YamlNode | undefined {
	if (budget.expanding.size === 0 || !budget.targets.has(alias)) budget.targets.set(alias, anchors?.get(alias.name));
	return budget.targets.get(alias);
}

/**
 * The value of the node an alias stands for. Every node in it counts toward
 * the budget.
 */
function expandAlias(
	target: YamlNode,
	anchors: Map<string, YamlNode> | undefined,
	budget: ExpansionBudget,
	depth: number,
): unknown {
	if (budget.expanding.has(target)) {
		throw new AliasExpansionBudgetExceeded("An alias of a collection that holds the alias expands without end");
	}
	budget.expanding.add(target);
	const value = nodeToValue(target, anchors, budget, depth, true);
	budget.expanding.delete(target);
	return value;
}

/** The name of the object property a scalar key with `value` becomes: empty for a null. */
export const propertyName = (value: unknown): string => String(value ?? "");

/** The node each alias of a tree stands for: the last one with its anchor above it. */
export function aliasTargets(root: YamlNode): ReadonlyMap<YamlAlias, YamlNode> {
	const anchors = new Map<string, YamlNode>();
	const targets = new Map<YamlAlias, YamlNode>();
	const visit = (node: YamlNode): void => {
		if (node instanceof YamlAlias) {
			const target = anchors.get(node.name);
			if (target !== undefined) targets.set(node, target);
			return;
		}
		if (node.anchor !== undefined) anchors.set(node.anchor, node);
		if (node instanceof YamlSeq) for (const item of node.items) visit(item);
		if (node instanceof YamlMap) {
			for (const { key, value } of node.items) {
				visit(key);
				if (value !== null) visit(value);
			}
		}
	};
	visit(root);
	return targets;
}

function nodeToValue(
	node: YamlNode | null,
	anchors: Map<string, YamlNode> | undefined,
	budget: ExpansionBudget,
	depth = 0,
	counting = false,
): unknown {
	if (node === null) return null;
	// Count only nodes materialized *through* an alias expansion (counting=true).
	// Alias-free content never ticks the counter, so large but benign documents
	// are not falsely rejected; an exponential alias chain accumulates across the
	// shared budget and trips the cap before the heap is exhausted.
	if (counting) {
		budget.count++;
		if (budget.count > budget.limit) {
			throw new AliasExpansionBudgetExceeded(`Alias expansion exceeded budget of ${budget.limit} nodes`);
		}
		if (depth > MAX_EXPANSION_DEPTH) {
			throw new AliasExpansionBudgetExceeded(`Alias expansion nests deeper than ${MAX_EXPANSION_DEPTH} levels`);
		}
	}
	registerAnchor(node, anchors, budget);
	if (node instanceof YamlScalar) return node.value;
	if (node instanceof YamlMap) {
		const result: Record<string, unknown> = {};
		for (const pair of node.items) {
			// Expanding an alias (counting) repeats keys already found where the
			// anchored node stands: an alias among them stands for the same node.
			if (budget.collectionKeys !== undefined && !counting) {
				const target = pair.key instanceof YamlAlias ? aliasTarget(pair.key, anchors, budget) : pair.key;
				if (isCollection(target)) {
					budget.collectionKeys.push(pair.key);
					continue;
				}
			}
			let key: string;
			if (pair.key instanceof YamlScalar) {
				// Register key anchor before resolving value
				registerAnchor(pair.key, anchors, budget);
				key = propertyName(pair.key.value);
			} else if (pair.key instanceof YamlAlias) {
				const resolved = aliasTarget(pair.key, anchors, budget);
				key = resolved !== undefined ? propertyName(expandAlias(resolved, anchors, budget, depth + 1)) : "";
			} else {
				key = "";
			}
			setOwnProperty(result, key, nodeToValue(pair.value, anchors, budget, depth + 1, counting));
		}
		return result;
	}
	if (node instanceof YamlSeq) {
		const result: Array<unknown> = [];
		for (const item of node.items) result.push(nodeToValue(item, anchors, budget, depth + 1, counting));
		return result;
	}
	const resolved = aliasTarget(node, anchors, budget);
	return resolved !== undefined ? expandAlias(resolved, anchors, budget, depth) : null;
}
