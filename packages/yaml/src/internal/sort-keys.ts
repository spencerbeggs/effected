// The entries of every mapping of a tree in the order of their keys, for the `sortKeys` option. The tree is sorted
// before it is written, so what the writer decides from the entry above or below another one holds for the new order.

import { joinComments, withCommentAbove, withoutField } from "./composer/comments.js";
import { MAX_NESTING_DEPTH } from "./composer/state.js";
import type { YamlNode } from "./node.js";
import { YamlAlias, YamlMap, YamlPair, YamlScalar, YamlSeq, propertyName } from "./node.js";

/** An anchor of the tree, and how many aliases stand for it. */
interface Anchor {
	readonly name: string;
	uses: number;
}

/** An anchor, or an alias with the anchor it stands for: the last one of its name above it. */
interface Reference {
	readonly name: string;
	readonly anchor: Anchor | undefined;
	readonly defines: boolean;
}

/** An entry of a mapping, and the references inside it. */
interface Entry {
	readonly pair: YamlPair;
	readonly references: ReadonlyArray<Reference>;
}

/**
 * `root` with the entries of every mapping in the order of their keys. The
 * header of a mapping stays at its top, and every other comment moves with the
 * entry below it: see {@link splitHeader}. `above` is the comment above the
 * bracket of a flow collection at the root, which its first entry holds; all of
 * it is the header. A mapping whose new order would put an alias above its
 * anchor, or change which anchor one stands for, keeps the order it has. So
 * does a mapping `sorts` refuses, and a tree nested deeper than the writer
 * goes, which it refuses.
 */
export function sortedByKey(root: YamlNode, above?: string, sorts?: (map: YamlMap) => boolean): YamlNode {
	const all = referencesOf(root);
	if (all === undefined) return root;
	// The references in the order they are read again, which is the one `all` has, and in the order they are written.
	let read = 0;
	const written: Reference[] = [];

	// Whether a comment above `node` stands above its first entry too: at the root, and below the line of a key.
	const sorted = (node: YamlNode, headed: boolean): YamlNode => {
		if (node instanceof YamlAlias || node.anchor !== undefined) written.push(all[read++] as Reference);
		if (node instanceof YamlSeq) {
			return new YamlSeq({ ...node, items: node.items.map((item) => sorted(item, false)) });
		}
		if (!(node instanceof YamlMap)) return node;
		const start = written.length;
		const entries = node.items.map((entry): Entry => {
			const { key, value } = entry;
			const from = written.length;
			const sortedKey = sorted(key, false);
			const pair = new YamlPair({ ...entry, key: sortedKey, value: value === null ? null : sorted(value, true) });
			return { pair, references: written.slice(from) };
		});
		const ordered = [...entries].sort((a, b) => compare(sortKey(a.pair), sortKey(b.pair)));
		const references = ordered.flatMap((entry) => entry.references);
		if (sorts?.(node) === false || !keepsReferences(references))
			return new YamlMap({ ...node, items: entries.map(({ pair }) => pair) });
		for (const [i, reference] of references.entries()) written[start + i] = reference;
		return withItems(
			node,
			entries[0]?.pair,
			ordered.map(({ pair }) => pair),
			headed,
			node === root ? above : undefined,
		);
	};

	return sorted(root, true);
}

/**
 * The references of the tree in the order of the text, or `undefined` for one
 * that is not to be sorted: nested deeper than the writer goes, or with an
 * alias inside the collection it names, which may read at one place alone.
 */
function referencesOf(root: YamlNode): ReadonlyArray<Reference> | undefined {
	const references: Reference[] = [];
	const current = new Map<string, Anchor>();
	const open = new Set<Anchor>();
	const visit = (node: YamlNode, depth: number): boolean => {
		if (depth > MAX_NESTING_DEPTH) return false;
		if (node instanceof YamlAlias) {
			const { name } = node;
			const anchor = current.get(name);
			if (anchor !== undefined) anchor.uses++;
			references.push({ name, anchor, defines: false });
			return anchor === undefined || !open.has(anchor);
		}
		const anchor: Anchor | undefined = node.anchor === undefined ? undefined : { name: node.anchor, uses: 0 };
		if (anchor !== undefined) {
			current.set(anchor.name, anchor);
			references.push({ name: anchor.name, anchor, defines: true });
			open.add(anchor);
		}
		const sortable =
			node instanceof YamlScalar ||
			(node instanceof YamlSeq
				? node.items.every((item) => visit(item, depth + 1))
				: node.items.every(({ key, value }) => visit(key, depth + 1) && (value === null || visit(value, depth + 1))));
		if (anchor !== undefined) open.delete(anchor);
		return sortable;
	};
	return visit(root, 0) ? references : undefined;
}

/**
 * Whether every alias of the document stands for the anchor it stood for when
 * the entries of a mapping hold `references` in this order. An alias below the
 * mapping stands for the last anchor of its name inside it.
 */
function keepsReferences(references: ReadonlyArray<Reference>): boolean {
	const inside = new Map<Anchor, number>();
	for (const { anchor, defines } of references) if (defines && anchor !== undefined) inside.set(anchor, 0);
	const last = new Map<string, Anchor>();
	for (const { name, anchor, defines } of references) {
		if (defines && anchor !== undefined) last.set(name, anchor);
		else {
			const above = last.get(name);
			// With none of its name above it inside the mapping, it stands for one above the mapping.
			if (above === undefined ? anchor !== undefined && inside.has(anchor) : above !== anchor) return false;
			if (above !== undefined) inside.set(above, (inside.get(above) ?? 0) + 1);
		}
	}
	for (const [anchor, uses] of inside) if (anchor.uses > uses && last.get(anchor.name) !== anchor) return false;
	return true;
}

/**
 * `map` with `items`, of which `before` was the first. The first entry of a
 * mapping has no blank line above it, unless that one had. Where the mapping is
 * `headed`, its header moves on to the entry that is first now.
 */
function withItems(
	map: YamlMap,
	before: YamlPair | undefined,
	items: ReadonlyArray<YamlPair>,
	headed: boolean,
	above: string | undefined,
): YamlMap {
	const [first, ...others] = items;
	if (first === undefined || before === undefined || first === before) return new YamlMap({ ...map, items });
	const key = before.key.spaceBefore === true ? first.key : withoutField(first.key, "spaceBefore");
	if (!headed) return new YamlMap({ ...map, items: [withKey(first, key), ...others] });

	// The comments above the first entry: those of the mapping, below a `---` or a key, and those of the entry.
	const { commentBefore: ofMap } = map;
	const { commentBefore: ofEntry } = before.key;
	const comment = ofMap === undefined || ofEntry === undefined ? (ofMap ?? ofEntry) : joinComments(ofMap, ofEntry);
	if (comment === undefined) return new YamlMap({ ...map, items: [withKey(first, key), ...others] });
	const { header, own } = map.style === "flow" ? splitAbove(ofMap, ofEntry, above) : splitHeader(comment);

	const bare = withoutField(before.key, "commentBefore");
	others[others.indexOf(before)] = withKey(before, own === undefined ? bare : withCommentAbove(bare, own));
	const onMap = ofMap !== undefined;
	const written = header === undefined || onMap ? key : withCommentAbove(key, header);
	const { commentBefore: _, ...fields } = map;
	return new YamlMap({
		...fields,
		...(onMap && header !== undefined ? { commentBefore: header } : {}),
		items: [withKey(first, written), ...others],
	});
}

/** The comment above the first entry of a mapping, divided into the header and what belongs to the entry. */
interface TopComment {
	readonly header: string | undefined;
	readonly own: string | undefined;
}

/**
 * The header of a mapping is the block of comments at its top that a blank
 * line divides from what is below it, and that blank line. Any comment behind
 * it, and the whole of one with no blank line, belongs to the entry below.
 */
function splitHeader(comment: string): TopComment {
	const blank = comment.search(/(?<=.)\n(?:\n|$)/);
	if (blank < 0) return { header: undefined, own: comment };
	const own = comment.slice(blank).replace(/^\n+/, "");
	return { header: `${comment.slice(0, blank)}\n`, own: own === "" ? undefined : own };
}

/** The same above a flow collection, where the header is what stands above the bracket. */
function splitAbove(ofMap: string | undefined, ofEntry: string | undefined, above: string | undefined): TopComment {
	if (ofMap !== undefined || above === undefined || ofEntry === undefined) return { header: ofMap, own: ofEntry };
	if (ofEntry === above) return { header: above, own: undefined };
	return ofEntry.startsWith(`${above}\n`)
		? { header: above, own: ofEntry.slice(above.length + 1) }
		: { header: undefined, own: ofEntry };
}

const withKey = (pair: YamlPair, key: YamlNode): YamlPair => new YamlPair({ ...pair, key });

/**
 * What an entry is ordered by: the string its key is on an object, which is
 * empty for a null, so that two keys of one string stay as they are. A key
 * that is no scalar comes first.
 */
const sortKey = ({ key }: YamlPair): string => (key instanceof YamlScalar ? propertyName(key.value) : "");

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
