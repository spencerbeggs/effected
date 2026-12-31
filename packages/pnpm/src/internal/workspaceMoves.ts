// Maps that moved between two states of a pnpm-workspace.yaml, carried over as
// the nodes they are: a comment lives on the node it belongs to, so a moved
// node keeps its own where a value written afresh has none.

import * as ByteOrderMark from "@effected/source/ByteOrderMark";
import type * as Yaml from "@effected/yaml/Yaml";
import * as YamlDocument from "@effected/yaml/YamlDocument";
import * as YamlNode from "@effected/yaml/YamlNode";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";

type Mapping = Record<string, unknown>;
type Same = (a: unknown, b: unknown) => boolean;

const isMapping = (v: unknown): v is Mapping => Predicate.isObject(v) && !Array.isArray(v);
const own = (value: unknown, key: string): unknown =>
	isMapping(value) && Object.hasOwn(value, key) ? value[key] : undefined;

const keyOf = (pair: YamlNode.YamlPair): string | undefined =>
	pair.key instanceof YamlNode.YamlScalar ? String(pair.key.value) : undefined;
const scalarKey = (key: string): YamlNode.YamlScalar =>
	YamlNode.YamlScalar.make({ value: key, style: "plain", offset: 0, length: 0 });
/** `pair`'s key as `key`, its comments kept and `above` put before them. */
const renamed = (pair: YamlNode.YamlPair, key: string, above?: string): YamlNode.YamlScalar => {
	if (!(pair.key instanceof YamlNode.YamlScalar)) return scalarKey(key);
	const comments = [above, pair.key.commentBefore].filter((text) => text !== undefined);
	return YamlNode.YamlScalar.make({
		...pair.key,
		value: key,
		...(comments.length === 0 ? {} : { commentBefore: comments.join("\n") }),
	});
};
const withItems = (node: YamlNode.YamlMap, items: ReadonlyArray<YamlNode.YamlPair>): YamlNode.YamlMap =>
	YamlNode.YamlMap.make({ ...node, items });
/** `node` with `items` and without the comment above it. */
const uncommented = (node: YamlNode.YamlMap, items: ReadonlyArray<YamlNode.YamlPair>): YamlNode.YamlMap => {
	const { commentBefore: _left, ...fields } = node;
	return YamlNode.YamlMap.make({ ...fields, items });
};
const mapOf = (pair: YamlNode.YamlPair, style: YamlNode.YamlMap["style"]): YamlNode.YamlMap =>
	YamlNode.YamlMap.make({ items: [pair], style, offset: 0, length: 0 });

/** How many of `prev`'s keys `next` holds as the same kind of value: a package named `rules` is not the section `rules`. */
const sharedKeys = (prev: Mapping, next: Mapping): number =>
	Object.entries(prev).filter(([key, value]) => Object.hasOwn(next, key) && isMapping(value) === isMapping(next[key]))
		.length;

/** The key of `next` that `prev`'s entries went under, when more of them are there than stayed. */
const nestedUnder = (prev: Mapping, next: Mapping): string | undefined => {
	let most = sharedKeys(prev, next);
	let under: string | undefined;
	for (const [key, value] of Object.entries(next)) {
		const shared = isMapping(value) ? sharedKeys(prev, value) : 0;
		if (shared > most) {
			most = shared;
			under = key;
		}
	}
	return under;
};

/** `node` with every map whose entries went under a new key put there: `overrides` to `overrides.rules`. */
const nest = (node: YamlNode.YamlMap, prev: Mapping, next: Mapping): YamlNode.YamlMap => {
	let changed = false;
	const items = node.items.map((pair) => {
		const key = keyOf(pair);
		if (key === undefined || !(pair.value instanceof YamlNode.YamlMap)) return pair;
		const before = own(prev, key);
		const after = own(next, key);
		if (!isMapping(before) || !isMapping(after)) return pair;
		const under = nestedUnder(before, after);
		const inner = nest(pair.value, before, under === undefined ? after : (after[under] as Mapping));
		if (under === undefined && inner === pair.value) return pair;
		changed = true;
		return YamlNode.YamlPair.make({
			...pair,
			// A flow map goes under its new key as it is; the section around it is a block wherever one can be.
			value:
				under === undefined
					? inner
					: mapOf(YamlNode.YamlPair.make({ key: scalarKey(under), value: inner }), node.style),
		});
	});
	return changed ? withItems(node, items) : node;
};

/** A section's place: a top-level key, or a key one level inside it. */
type Place = readonly [string] | readonly [string, string];

/** Every non-empty map or list at a {@link Place} of `from` that `without` has nothing at, outermost first. */
const sectionsOnlyIn = (from: Mapping, without: Mapping): Array<readonly [Place, unknown]> => {
	const isSection = (v: unknown): boolean =>
		Array.isArray(v) ? v.length > 0 : isMapping(v) && Object.keys(v).length > 0;
	const outer: Array<readonly [Place, unknown]> = [];
	const inner: Array<readonly [Place, unknown]> = [];
	for (const [key, value] of Object.entries(from)) {
		if (isSection(value) && !Object.hasOwn(without, key)) outer.push([[key], value]);
		if (!isMapping(value)) continue;
		for (const [sub, held] of Object.entries(value)) {
			if (isSection(held) && own(without[key], sub) === undefined) inner.push([[key, sub], held]);
		}
	}
	return [...outer, ...inner];
};

/**
 * How much of `gone` is in `fresh`, or `0` when it is another map or list: a map is the same one when most of its
 * entries are there unchanged, a list when at least half of its items are. What was added does not matter.
 */
const likeness = (gone: unknown, fresh: unknown, same: Same): number => {
	let kept: number;
	let enough: boolean;
	if (Array.isArray(gone)) {
		if (!Array.isArray(fresh)) return 0;
		kept = gone.filter((item) => fresh.some((other) => same(item, other))).length;
		enough = kept > 0 && kept * 2 >= gone.length;
	} else {
		if (!isMapping(gone) || !isMapping(fresh)) return 0;
		const entries = Object.entries(gone);
		kept = entries.filter(([key, value]) => Object.hasOwn(fresh, key) && same(value, fresh[key])).length;
		enough = kept * 2 > entries.length;
	}
	// Of two that hold as much, the one holding nothing else is the better match.
	return enough ? kept + (same(gone, fresh) ? 0.5 : 0) : 0;
};

/** Take the pair at `from` out of `root` and put it at `to`; a setting left empty gives its place to the new one. */
const relocate = (root: YamlNode.YamlMap, from: Place, to: Place, next: Mapping): YamlNode.YamlMap => {
	const at = root.items.findIndex((pair) => keyOf(pair) === from[0]);
	const top = root.items[at];
	if (top === undefined) return root;
	const section = from.length === 2 && top.value instanceof YamlNode.YamlMap ? top.value : undefined;
	const pair = from.length === 1 ? top : section?.items.find((p) => keyOf(p) === from[1]);
	if (pair === undefined || pair.value === null) return root;

	// The comment above a map's first entry is the map's own; it belongs to the entry that leaves.
	const first = section !== undefined && section.items[0] === pair;
	const above = first ? section.commentBefore : undefined;
	const rest = section?.items.filter((p) => p !== pair) ?? [];
	const vacated = rest.length === 0 && !Object.hasOwn(next, from[0]);
	const left = vacated
		? []
		: section === undefined
			? [top]
			: [
					YamlNode.YamlPair.make({
						...top,
						value: first ? uncommented(section, rest) : withItems(section, rest),
					}),
				];

	const existing = root.items.find((p) => keyOf(p) === to[0]);
	if (existing !== undefined) {
		// The setting is there already, so only a key inside it can be new.
		if (to.length !== 2 || !(existing.value instanceof YamlNode.YamlMap)) return root;
		if (existing === top) {
			// A key renamed inside its own section stays where it is, under the comment it had.
			const items = existing.value.items.map((p) =>
				p === pair ? YamlNode.YamlPair.make({ ...pair, key: renamed(pair, to[1]) }) : p,
			);
			const renamedIn = YamlNode.YamlPair.make({ ...top, value: withItems(existing.value, items) });
			return withItems(root, root.items.toSpliced(at, 1, renamedIn));
		}
		const gone =
			vacated && section !== undefined && top.key instanceof YamlNode.YamlScalar ? top.key.commentBefore : undefined;
		const comments = [gone, above].filter((text) => text !== undefined);
		const key = renamed(pair, to[1], comments.length === 0 ? undefined : comments.join("\n"));
		const items = [...existing.value.items, YamlNode.YamlPair.make({ ...pair, key })];
		const grown = YamlNode.YamlPair.make({ ...existing, value: withItems(existing.value, items) });
		return withItems(
			root,
			root.items.flatMap((p) => (p === top ? left : p === existing ? [grown] : [p])),
		);
	}

	// A vacated setting hands its place, and the comments on its key, to the one that replaces it.
	const key = to.length === 1 && section !== undefined && !vacated ? renamed(pair, to[0], above) : undefined;
	const outerKey = key ?? (vacated ? renamed(top, to[0]) : scalarKey(to[0]));
	const innerKey = (name: string) => (section === undefined ? scalarKey(name) : renamed(pair, name, above));
	const value =
		to.length === 1 ? pair.value : mapOf(YamlNode.YamlPair.make({ ...pair, key: innerKey(to[1]) }), root.style);
	// The comment on the line of the `:` goes with the key it stands behind.
	const { comment } = key !== undefined ? pair : vacated ? top : {};
	const moved = YamlNode.YamlPair.make({ key: outerKey, value, ...(comment === undefined ? {} : { comment }) });
	return withItems(root, root.items.toSpliced(at, 1, ...left, moved));
};

/** `root` with each map or list that left one setting for another put there: `catalogs.default` to `catalog.entries`. */
const carry = (root: YamlNode.YamlMap, prev: Mapping, next: Mapping, same: Same): YamlNode.YamlMap => {
	const fresh = sectionsOnlyIn(next, prev);
	let out = root;
	const done: Array<Place> = [];
	for (const [from, value] of fresh.length === 0 ? [] : sectionsOnlyIn(prev, next)) {
		if (done.some((place) => place[0] === from[0] && (place.length === 1 || place[1] === from[1]))) continue;
		let most = 0;
		let best = -1;
		fresh.forEach(([, candidate], i) => {
			const score = likeness(value, candidate, same);
			if (score > most) {
				most = score;
				best = i;
			}
		});
		const to = fresh[best]?.[0];
		if (to === undefined) continue;
		const moved = relocate(out, from, to, next);
		if (moved === out) continue;
		out = moved;
		done.push(from);
		// Nothing else may land on, inside or around what this one filled.
		for (let i = fresh.length - 1; i >= 0; i--) {
			const place = (fresh[i] as readonly [Place, unknown])[0];
			if (place[0] === to[0] && (place.length === 1 || to.length === 1 || place[1] === to[1])) fresh.splice(i, 1);
		}
	}
	return out;
};

/**
 * `source` with the maps and lists that `next` holds elsewhere moved there,
 * comments included; `undefined` when nothing moved or the text has no
 * mapping to edit. The rest of the way from here to `next` is an ordinary
 * edit, and the caller checks that the result reads back as `next`.
 */
export const carryMoves = (
	source: string,
	prev: Mapping,
	next: Mapping,
	style: Yaml.StringifyOptions,
	same: Same,
): string | undefined => {
	const parsed = YamlDocument.parseResult(source);
	if (Result.isFailure(parsed)) return undefined;
	const document = parsed.success;
	const root = document.contents;
	if (!(root instanceof YamlNode.YamlMap) || document.directives.length > 0) return undefined;
	const nested = nest(root, prev, next);
	// What nesting filled is no longer a place something else could have gone.
	const value = nested === root ? prev : nested.toValue();
	const contents = isMapping(value) ? carry(nested, value, next, same) : nested;
	if (contents === root) return undefined;
	const text = YamlDocument.YamlDocument.make({ ...document, contents }).stringifyResult(style);
	if (Result.isFailure(text)) return undefined;
	return ByteOrderMark.restore(text.success, { bom: ByteOrderMark.detect(source) });
};
