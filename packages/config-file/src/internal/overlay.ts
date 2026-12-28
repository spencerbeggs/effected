import * as Equal from "effect/Equal";
import type * as SchemaIssue from "effect/SchemaIssue";
import { MAX_MERGE_DEPTH, canMerge, deepMerge, isPlainObject, isRecordLike } from "./deepMerge.js";

/**
 * The pure engine behind `MergeStrategy.overlay`: merging raw documents,
 * tracing a path back to the document that supplied it, and splitting an
 * updated document back into one document per file.
 *
 * Every function takes the documents **highest precedence first**, the order
 * the resolver chain produces them in, and follows `deepMerge`'s rules exactly,
 * because the provenance it reports is a claim about what `deepMerge` did.
 *
 * @internal
 */

/**
 * Deep-merge raw documents, highest precedence first, folding from the lowest
 * upward exactly as `MergeStrategy.layeredMerge` folds decoded values.
 *
 * @internal
 */
export const mergeDocuments = (documents: ReadonlyArray<unknown>): unknown => {
	let merged: unknown = documents[documents.length - 1];
	for (let i = documents.length - 2; i >= 0; i--) {
		merged = deepMerge(merged, documents[i]);
	}
	return merged;
};

/** No file supplied the path: attributed to the highest-precedence document. */
const MISSING = { index: 0, missing: true } as const;

/**
 * Which document the merged value at `path` came from.
 *
 * @remarks
 * `index` indexes `documents`. `missing` is true when the path does not exist
 * in the merged document at all, a missing required key being the usual case;
 * such a path is attributed to the highest-precedence document, index 0,
 * because no file supplied it and the highest-precedence one is where a value
 * would take effect. An empty `documents` is `missing` too.
 *
 * It replays `deepMerge`'s decisions level by level, because the answer is a
 * claim about what the merge did:
 *
 * - **The run.** At each level the candidates are the documents whose value
 *   there merges field-wise: from the highest precedence down, every document
 *   that has the key, taken while its value is a plain object. The first
 *   non-plain value ends the run, because it and everything below it are
 *   overridden whole. At the root the run is the chain the fold merges
 *   (`canMerge` with the document above), so a top-level array or scalar in a
 *   middle file shadows every file below it too.
 * - **Atomic values.** A non-plain value (a scalar, an array, a date) is taken
 *   whole, so the whole subtree under it, array elements included, comes from
 *   that document.
 * - **Keys.** A level one document holds is taken whole, so any own key
 *   there belongs to that file. A level two or more documents merge reads own
 *   enumerable keys only, as `deepMerge` does. Neither drops a key:
 *   `__proto__`, `constructor` and `prototype` are traced like any other.
 * - **The depth cap.** Below `MAX_MERGE_DEPTH` the merge takes the highest
 *   document's value whole, and so does the trace.
 *
 * Keys are read with `Object.hasOwn` and `propertyIsEnumerable`, never `in`
 * or a prototype walk, so an untrusted key cannot resolve to an inherited
 * member. Iterative, so a path of any length cannot overflow the stack.
 *
 * @internal
 */
export const originOf = (
	documents: ReadonlyArray<unknown>,
	path: ReadonlyArray<PropertyKey>,
): { readonly index: number; readonly missing: boolean } => {
	if (documents.length === 0) return MISSING;
	// The root run: each document joins while the fold would merge it with the one above.
	let run: Array<number> = [0];
	for (let i = 1; i < documents.length && canMerge(documents[i], documents[i - 1]); i++) run.push(i);
	// A lone root that is not a plain object (a JSON array, a scalar) is atomic: it
	// supplied everything.
	if (run.length === 1 && !isPlainObject(documents[0])) return { index: 0, missing: false };
	let values: Array<unknown> = run.map((i) => documents[i]);
	for (let step = 0; step < path.length; step++) {
		const key = path[step];
		if (typeof key === "symbol") return MISSING;
		const name = String(key);
		const merging = run.length > 1;
		const having: Array<number> = [];
		for (let r = 0; r < run.length; r++) {
			if (hasKey(values[r] as object, name, merging)) having.push(r);
		}
		const top = having[0];
		if (top === undefined) return MISSING;
		// `deepMerge` recurses into a key only while its level is above the cap; at
		// the cap the highest document's value is taken whole.
		if (merging && step + 1 >= MAX_MERGE_DEPTH) return { index: run[top] as number, missing: false };
		const nextRun: Array<number> = [];
		const nextValues: Array<unknown> = [];
		for (const r of having) {
			const value = (values[r] as Record<string, unknown>)[name];
			if (!isPlainObject(value)) {
				// A leaf ends the trace: when it is the highest, it is the value. When a plain
				// object above it shadows it, it is irrelevant, and so is everything below it.
				if (nextRun.length === 0) return { index: run[r] as number, missing: false };
				break;
			}
			nextRun.push(run[r] as number);
			nextValues.push(value);
		}
		run = nextRun;
		values = nextValues;
	}
	return { index: run[0] ?? 0, missing: false };
};

/**
 * Whether the merged level holds `name`: at a level several documents merge,
 * an own enumerable key, the only kind `deepMerge` reads; at a level one
 * document holds whole, any own key.
 */
const hasKey = (value: object, name: string, merging: boolean): boolean =>
	merging ? Object.prototype.propertyIsEnumerable.call(value, name) : Object.hasOwn(value, name);

/**
 * The part of `decoded` that document `index` supplied, as fresh plain objects.
 *
 * @remarks
 * `sourcePath` names the raw path a decoded path came from, `undefined` for one no document has. A table recurses: one
 * whose source is this document is kept even when nothing is left in it, so an empty table the file wrote survives;
 * any other is kept only for the keys in it that are this document's. Every other value is atomic, and is kept when
 * its source is this document. The root may be a class instance, as it may for the merge. Recursion stops at the
 * merge's own depth cap, where a value is judged whole.
 *
 * @internal
 */
export const contributionOf = (
	documents: ReadonlyArray<unknown>,
	index: number,
	decoded: unknown,
	sourcePath: (path: ReadonlyArray<string>) => ReadonlyArray<string | number> | undefined,
): Record<string, unknown> => {
	const visit = (table: Record<string, unknown>, at: ReadonlyArray<string>): Record<string, unknown> => {
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(table)) {
			const value = table[key];
			const path = [...at, key];
			const source = sourcePath(path);
			const origin = source === undefined ? MISSING : originOf(documents, source);
			const own = !origin.missing && origin.index === index;
			if (!isPlainObject(value) || path.length >= MAX_MERGE_DEPTH) {
				if (own) define(out, key, value);
				continue;
			}
			const inner = visit(value, path);
			if (own || Object.keys(inner).length > 0) define(out, key, inner);
		}
		return out;
	};
	return isRecordLike(decoded) ? visit(decoded, []) : {};
};

/**
 * Every path a schema issue tree reports, in tree order: one per entry core's
 * formatters (`makeFormatterStandardSchemaV1`, `makeFormatterDefault`) emit,
 * in their order, so `origins[i]` pairs with the i-th formatted issue.
 *
 * @remarks
 * The walk mirrors core's `toDefaultIssues` node for node: `Pointer` nodes
 * accumulate the path; `Filter` and `Encoding` descend into the issue they
 * wrap (a struct-level check reporting several paths is a `Filter` over a
 * `Composite` of `Pointer`s, which core expands per path); `Composite` and
 * a non-empty `AnyOf` fan out; every other node, an empty `AnyOf` included,
 * contributes the path it sits at. A decode failure always yields at least
 * one path, the root `[]` when nothing narrower applies. Keep the two walks
 * in step: `__test__/ConfigValidationIssues.test.ts` zips them.
 *
 * @internal
 */
export const issuePaths = (issue: SchemaIssue.Issue): Array<ReadonlyArray<PropertyKey>> => {
	const out: Array<ReadonlyArray<PropertyKey>> = [];
	// An explicit stack, not recursion: an issue tree is as deep as the document.
	const stack: Array<readonly [SchemaIssue.Issue, ReadonlyArray<PropertyKey>]> = [[issue, []]];
	while (stack.length > 0) {
		const [node, at] = stack.pop() as readonly [SchemaIssue.Issue, ReadonlyArray<PropertyKey>];
		switch (node._tag) {
			case "Encoding":
			case "Filter":
				stack.push([node.issue, at]);
				break;
			case "Pointer":
				stack.push([node.issue, [...at, ...node.path]]);
				break;
			case "Composite":
				// Reversed so the stack pops them in tree order.
				for (let i = node.issues.length - 1; i >= 0; i--) stack.push([node.issues[i] as SchemaIssue.Issue, at]);
				break;
			case "AnyOf":
				if (node.issues.length === 0) out.push(at);
				for (let i = node.issues.length - 1; i >= 0; i--) stack.push([node.issues[i] as SchemaIssue.Issue, at]);
				break;
			default:
				out.push(at);
		}
	}
	return out;
};

/** Marks a key a document does not have. Never escapes this module. */
const ABSENT: unique symbol = Symbol("absent");
type Slot = unknown | typeof ABSENT;

/** Create an own data property, never invoking an inherited setter. */
const define = (target: Record<string, unknown>, key: string, value: unknown): void => {
	Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
};

/** A shallow own-key copy on the same prototype, so the split never mutates its input. */
const copy = (value: Record<string, unknown>): Record<string, unknown> => {
	const result: Record<string, unknown> = Object.create(Object.getPrototypeOf(value));
	for (const key of Object.keys(value)) define(result, key, value[key]);
	return result;
};

/**
 * Split `next`, the whole document a write wants in effect, into one document
 * per file, so that merging the results gives back `next` and each value
 * lands in the file it came from.
 *
 * @remarks
 * The rules, applied level by level:
 *
 * - **A changed or unchanged leaf goes to the file that supplied it**: the
 *   highest-precedence file that has the key, the one {@link originOf} names.
 *   Lower files keep the values it shadows.
 * - **A new key goes to a file that has its parent table**, chosen by
 *   `newKeys`: `"highest"` (the default) takes the highest-precedence one,
 *   `"lowest"` the lowest. The files that "have the parent table" are the run
 *   merging field-wise at that level: at the root every file; below it, every
 *   file holding a table at the parent path, from the highest down until a
 *   file holds a non-table value there (that value and everything under it
 *   are shadowed, so a file below it cannot receive the key). A table only
 *   one file declares therefore takes its new keys in that file under either
 *   setting, and a brand-new top-level key (or a whole new table) lands in
 *   the highest-precedence file under `"highest"` and the lowest under
 *   `"lowest"`. A leaf that becomes a table counts its own file as having
 *   the table.
 * - **A removed key is removed from every file that merges at that level**,
 *   because leaving it in a lower file would bring it back on the next load.
 * - **A leaf that becomes a table** (a plain object where the highest file
 *   had a scalar) is rebuilt in that file key by key, so a lower file's table
 *   at the same key cannot merge back into it.
 * - **`__proto__`, `constructor` and `prototype`** are split like any key,
 *   because the merge keeps them as own data properties at every level; every
 *   write goes through `define`, so none reaches an inherited setter.
 *
 * Files are returned in input order. A file the split did not touch is the
 * same reference it came in as, which is how the caller knows not to write it;
 * a leaf whose new value is structurally equal to the file's counts as
 * untouched.
 * Recursion stops at the merge's own depth cap.
 *
 * @internal
 */
export const splitDocument = (
	documents: ReadonlyArray<unknown>,
	next: unknown,
	newKeys: "highest" | "lowest" = "highest",
): ReadonlyArray<unknown> => {
	// The root is atomic unless every document and the target are objects: the
	// highest-precedence file then takes the whole value, as the merge would.
	if (!isPlainObject(next) || !documents.every(isPlainObject)) {
		return [next, ...documents.slice(1)];
	}
	return splitLevel(documents as ReadonlyArray<Record<string, unknown>>, next, newKeys === "lowest", 1);
};

const MAX_SPLIT_DEPTH = 1024;

/**
 * Whether a file's value at a key already is the value the split would write.
 * Structural, not by reference: `next` comes from `Schema.encode`, which builds
 * a fresh array for every array field, so an untouched array is never the
 * file's own reference, and a reference compare rewrote a file whose keys did
 * not change. `Equal.equals` compares arrays, plain objects (own keys only) and
 * the TOML codec's `Schema.Class` date values by value; the YAML and JSON
 * codecs decode dates as strings. A primitive compares with `Object.is`, so
 * `0` and `-0` (which TOML writes differently) are a change.
 */
const sameLeaf = (current: Slot, value: Slot): boolean =>
	typeof current === "object" && current !== null && typeof value === "object" && value !== null
		? Equal.equals(current, value)
		: Object.is(current, value);

/**
 * One level of {@link splitDocument}: `levels` are the documents merging
 * field-wise here (highest first, every one a plain object), `next` the plain
 * object this level must merge to.
 */
const splitLevel = (
	levels: ReadonlyArray<Record<string, unknown>>,
	next: Record<string, unknown>,
	lowest: boolean,
	depth: number,
): Array<Record<string, unknown>> => {
	// Where a key no file at this level has goes: `levels` is exactly the run of files
	// that have the parent table, so its first or last member.
	const fresh = lowest ? levels.length - 1 : 0;
	const out: Array<Record<string, unknown> | undefined> = levels.map(() => undefined);
	const write = (i: number, key: string, value: Slot): void => {
		const level = levels[i] as Record<string, unknown>;
		const current: Slot = Object.hasOwn(level, key) ? level[key] : ABSENT;
		if (sameLeaf(current, value)) return;
		let target = out[i];
		if (target === undefined) {
			target = copy(level);
			out[i] = target;
		}
		if (value === ABSENT) delete target[key];
		else define(target, key, value);
	};

	const keys = new Set<string>(Object.keys(next));
	for (const level of levels) for (const key of Object.keys(level)) keys.add(key);

	for (const key of keys) {
		if (!Object.hasOwn(next, key)) {
			for (let i = 0; i < levels.length; i++) write(i, key, ABSENT);
			continue;
		}
		const value = next[key];
		const having: Array<number> = [];
		for (let i = 0; i < levels.length; i++) if (Object.hasOwn(levels[i] as object, key)) having.push(i);
		const owner = having[0] ?? fresh;
		if (!isPlainObject(value) || depth >= MAX_SPLIT_DEPTH) {
			// A leaf: the highest file that has the key owns it, and overrides every
			// lower one whole, so the lower ones keep what they had.
			write(owner, key, value);
			continue;
		}
		// A table. The documents merging below this key are the run of plain objects
		// from the highest one down; a highest non-plain value is a leaf turning into a
		// table, rebuilt from empty so a lower table cannot merge back into it.
		const run: Array<number> = [];
		const runLevels: Array<Record<string, unknown>> = [];
		for (const i of having) {
			const held = (levels[i] as Record<string, unknown>)[key];
			if (isPlainObject(held)) {
				run.push(i);
				runLevels.push(held);
			} else if (run.length === 0) {
				run.push(i);
				runLevels.push({});
			} else {
				break;
			}
		}
		if (run.length === 0) {
			// No file has the key: the whole table is new, placed like any new key.
			write(owner, key, value);
			continue;
		}
		const split = splitLevel(runLevels, value, lowest, depth + 1);
		for (let r = 0; r < run.length; r++) {
			const i = run[r] as number;
			const result = split[r] as Record<string, unknown>;
			// An untouched level keeps its reference, so `write` sees no change.
			if (result !== runLevels[r] || !isPlainObject((levels[i] as Record<string, unknown>)[key])) {
				write(i, key, result);
			}
		}
	}
	return levels.map((level, i) => out[i] ?? level);
};
