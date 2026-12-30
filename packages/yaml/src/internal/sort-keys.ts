// The entries of every mapping of a tree in the order of their keys, for the `sortKeys` option. The tree is sorted
// before it is written, so what the writer decides from the entry above or below another one holds for the new order.

import { withCommentAbove, withoutField } from "./composer/comments.js";
import { MAX_NESTING_DEPTH } from "./composer/state.js";
import type { YamlNode } from "./node.js";
import { YamlAlias, YamlMap, YamlPair, YamlScalar, YamlSeq } from "./node.js";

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
 * comment above the first entry of a block mapping at the root is the header
 * of the document, so it stays above whichever entry comes first. A mapping whose new order would put an alias above its
 * anchor, or change which anchor one stands for, keeps the order it has. So
 * does a tree nested deeper than the writer goes, which it refuses.
 */
export function sortedByKey(root: YamlNode): YamlNode {
	const all = referencesOf(root);
	if (all === undefined) return root;
	// The references in the order they are read again, which is the one `all` has, and in the order they are written.
	let read = 0;
	const written: Reference[] = [];

	const sorted = (node: YamlNode): YamlNode => {
		if (node instanceof YamlAlias || node.anchor !== undefined) written.push(all[read++] as Reference);
		if (node instanceof YamlSeq) {
			return new YamlSeq({ ...node, items: node.items.map((item) => sorted(item)) });
		}
		if (!(node instanceof YamlMap)) return node;
		const start = written.length;
		const entries = node.items.map(({ key, value }): Entry => {
			const from = written.length;
			const pair = new YamlPair({
				key: sorted(key),
				value: value === null ? null : sorted(value),
			});
			return { pair, references: written.slice(from) };
		});
		const ordered = [...entries].sort((a, b) => compare(sortKey(a.pair), sortKey(b.pair)));
		const references = ordered.flatMap((entry) => entry.references);
		if (!keepsReferences(references)) return new YamlMap({ ...node, items: entries.map(({ pair }) => pair) });
		for (const [i, reference] of references.entries()) written[start + i] = reference;
		return withItems(
			node,
			entries[0]?.pair,
			ordered.map(({ pair }) => pair),
			node === root,
		);
	};

	return sorted(root);
}

/** The references of the tree in the order of the text, or `undefined` when it is nested deeper than the writer goes. */
function referencesOf(root: YamlNode): ReadonlyArray<Reference> | undefined {
	const references: Reference[] = [];
	const current = new Map<string, Anchor>();
	const visit = (node: YamlNode, depth: number): boolean => {
		if (depth > MAX_NESTING_DEPTH) return false;
		if (node instanceof YamlAlias) {
			const { name } = node;
			const anchor = current.get(name);
			if (anchor !== undefined) anchor.uses++;
			references.push({ name, anchor, defines: false });
			return true;
		}
		if (node.anchor !== undefined) {
			const anchor: Anchor = { name: node.anchor, uses: 0 };
			current.set(anchor.name, anchor);
			references.push({ name: anchor.name, anchor, defines: true });
		}
		if (node instanceof YamlSeq) return node.items.every((item) => visit(item, depth + 1));
		if (!(node instanceof YamlMap)) return true;
		return node.items.every(({ key, value }) => visit(key, depth + 1) && (value === null || visit(value, depth + 1)));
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
 * mapping has no blank line above it, unless that one had. At the root of a
 * document the comment above it stays above whichever entry comes first.
 */
function withItems(map: YamlMap, before: YamlPair | undefined, items: ReadonlyArray<YamlPair>, root: boolean): YamlMap {
	const [first, ...others] = items;
	if (first === undefined || before === undefined || first === before) return new YamlMap({ ...map, items });
	let key = before.key.spaceBefore === true ? first.key : withoutField(first.key, "spaceBefore");
	const header = root && map.style !== "flow" ? before.key.commentBefore : undefined;
	if (header !== undefined) {
		key = withCommentAbove(key, header);
		others[others.indexOf(before)] = withKey(before, withoutField(before.key, "commentBefore"));
	}
	return new YamlMap({ ...map, items: [withKey(first, key), ...others] });
}

const withKey = (pair: YamlPair, key: YamlNode): YamlPair => new YamlPair({ key, value: pair.value });

/**
 * What an entry is ordered by: the string its key is on an object, which is
 * empty for a null, so that two keys of one string stay as they are. A key
 * that is no scalar comes first.
 */
const sortKey = ({ key }: YamlPair): string => (key instanceof YamlScalar ? String(key.value ?? "") : "");

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
