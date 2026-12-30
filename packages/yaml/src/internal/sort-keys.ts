// The entries of every mapping of a tree in the order of their keys, for the `sortKeys` option. The tree is sorted
// before it is written, so what the writer decides from the entry above or below another one holds for the new order.

import { withCommentAbove, withoutField } from "./composer/comments.js";
import { MAX_NESTING_DEPTH } from "./composer/state.js";
import type { YamlNode } from "./node.js";
import { YamlAlias, YamlMap, YamlPair, YamlScalar, YamlSeq } from "./node.js";

/** An anchor, or an alias of one, in the order of the text. */
interface Reference {
	readonly name: string;
	readonly defines: boolean;
}

/** An entry of a mapping, and where the references inside it start and end. */
interface Entry {
	readonly pair: YamlPair;
	readonly from: number;
	readonly to: number;
}

/**
 * `root` with the entries of every mapping in the order of their keys. The
 * comment above the first entry of a block mapping at the root is the header
 * of the document, so it stays above whichever entry comes first. A mapping
 * whose new order would put an alias above its anchor, or change which anchor
 * one stands for, keeps the order it has. So does a tree nested deeper than
 * the writer goes, which it refuses.
 */
export function sortedByKey(root: YamlNode): YamlNode {
	const references: Reference[] = [];
	let tooDeep = false;

	const sorted = (node: YamlNode, depth: number): YamlNode => {
		tooDeep ||= depth > MAX_NESTING_DEPTH;
		if (tooDeep) return node;
		if (node instanceof YamlAlias) {
			references.push({ name: node.name, defines: false });
			return node;
		}
		if (node.anchor !== undefined) references.push({ name: node.anchor, defines: true });
		if (node instanceof YamlSeq) {
			return new YamlSeq({ ...node, items: node.items.map((item) => sorted(item, depth + 1)) });
		}
		if (!(node instanceof YamlMap)) return node;
		const entries = node.items.map(({ key, value }): Entry => {
			const from = references.length;
			const pair = new YamlPair({
				key: sorted(key, depth + 1),
				value: value === null ? null : sorted(value, depth + 1),
			});
			return { pair, from, to: references.length };
		});
		const ordered = [...entries].sort((a, b) => compare(sortKey(a.pair), sortKey(b.pair)));
		const items = (keepsReferences(ordered, references) ? ordered : entries).map(({ pair }) => pair);
		const [first, ...others] = items;
		const before = entries[0]?.pair;
		if (first === undefined || before === undefined || first === before) return new YamlMap({ ...node, items });
		// A blank line above an entry divides it from the one above, and the first has none.
		let key = before.key.spaceBefore === true ? first.key : withoutField(first.key, "spaceBefore");
		const header = depth === 0 && node.style !== "flow" ? before.key.commentBefore : undefined;
		if (header !== undefined) {
			key = withCommentAbove(key, header);
			others[others.indexOf(before)] = withKey(before, withoutField(before.key, "commentBefore"));
		}
		return new YamlMap({ ...node, items: [withKey(first, key), ...others] });
	};

	const result = sorted(root, 0);
	return tooDeep ? root : result;
}

const withKey = (pair: YamlPair, key: YamlNode): YamlPair => new YamlPair({ key, value: pair.value });

/** What an entry is ordered by. A key that is no scalar comes first. */
const sortKey = ({ key }: YamlPair): string => (key instanceof YamlScalar ? String(key.value) : "");

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Whether every alias stands for the same anchor in the new order: of two
 * references to one name in two entries, at least one of them an anchor, the
 * first stays first.
 */
function keepsReferences(ordered: ReadonlyArray<Entry>, references: ReadonlyArray<Reference>): boolean {
	const last = new Map<string, { anchor: number; any: number }>();
	for (const { from, to } of ordered) {
		for (let at = from; at < to; at++) {
			const { name, defines } = references[at] as Reference;
			const seen = last.get(name) ?? { anchor: -1, any: -1 };
			// `from` rises with the order the entries had. References of one entry keep theirs.
			if ((defines ? seen.any : seen.anchor) > at) return false;
			last.set(name, { anchor: defines ? at : seen.anchor, any: Math.max(seen.any, at) });
		}
	}
	return true;
}
