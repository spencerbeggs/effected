// Classifies the difference between two emitted schema documents by what
// the difference MEANS, not by how the bytes read: a change confined to
// documentation keywords is transparently replaceable for consumers, while
// a change to any assertion keyword alters the validation contract and is
// the signal to cut a new schema version.
//
// Pure — no IO. `SchemaFile` consumes it to answer what changed alongside
// whether it wrote.

import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { CanonicalJson } from "./CanonicalJson.js";
import { MAX_NESTING_DEPTH } from "./internal/limits.js";
import { KeywordFamilies } from "./KeywordFamilies.js";

/**
 * What differs between two schema documents:
 *
 * - `"none"` — the documents are equal in content (key ORDER is not a
 *   difference; array order is).
 * - `"annotations"` — only documentation keywords differ (see
 *   {@link @effected/schemastore#DocumentDiff.isAnnotationKeyword | DocumentDiff.isAnnotationKeyword}). The validation contract is
 *   identical, so the new document replaces the old transparently for
 *   every consumer — republish without cutting a version.
 * - `"contract"` — at least one assertion keyword differs, so a document
 *   valid against one is not necessarily valid against the other. Under
 *   {@link SchemaVersioning}, this is the change that warrants a new
 *   version rather than an in-place replacement.
 *
 * @public
 */
export type SchemaChange = "none" | "annotations" | "contract";

// Documentation-only keywords: prose and editor affordances a consumer
// reads but no validator asserts on.
//
// `default`, `examples`, `readOnly` and `writeOnly` are annotations in the
// Draft-07 vocabulary's own taxonomy but are DELIBERATELY excluded — form
// generators and clients act on them, so a change there is not
// transparently replaceable. The asymmetry is intentional: misreporting a
// contract change as `"annotations"` ships a silent breaking change, while
// misreporting the reverse only costs an unnecessary version bump. When in
// doubt this set stays small.
const DOCUMENTATION_KEYWORDS = new Set(["title", "description", "$comment"]);

// Keywords whose value is a MAP of property name → schema.
const SCHEMA_MAP_KEYWORDS = new Set(["properties", "patternProperties", "$defs", "definitions"]);

// Keywords whose value is an ARRAY of schemas.
const SCHEMA_ARRAY_KEYWORDS = new Set(["allOf", "anyOf", "oneOf"]);

// Keywords whose value is a single schema.
const SCHEMA_KEYWORDS = new Set([
	"additionalItems",
	"additionalProperties",
	"propertyNames",
	"contains",
	"if",
	"then",
	"else",
	"not",
]);

const isAnnotationKey = (key: string): boolean => DOCUMENTATION_KEYWORDS.has(key) || KeywordFamilies.isDeclared(key);

type ChangeKind = "annotation" | "contract";
type ChangeEdit = "added" | "removed" | "changed";

// The one walk behind `classify` and `changes`, so the two cannot disagree:
// each difference is reported to the sink with the path segments of the
// location it sits at (a mutable stack, joined only by a sink that keeps the
// entry), the keyword it sits under, its kind and its edit. A sink answering
// `true` stops the walk. Every node is visited at most once and the stack is
// pushed and popped in place, so the walk is linear in the documents' size.
type Sink = (path: ReadonlyArray<string>, keyword: string, kind: ChangeKind, edit: ChangeEdit) => boolean;

const editOf = (inBefore: boolean): ChangeEdit => (inBefore ? "removed" : "added");

// Compares two nodes standing at a SCHEMA position. Only here is a key read
// as a keyword — inside `properties`, `enum`, `const` and friends the same
// text is data, and the descent below never treats it otherwise. `keyword` is
// the keyword this schema sits under, named when the node itself differs.
const walkSchema = (
	a: unknown,
	b: unknown,
	depth: number,
	path: Array<string>,
	keyword: string,
	sink: Sink,
): boolean => {
	if (a === b) {
		return false;
	}
	if (depth >= MAX_NESTING_DEPTH || !Predicate.isObject(a) || !Predicate.isObject(b)) {
		// Past the cap the walk stops distinguishing: a difference of any kind
		// below here reads as a contract change (the safe direction). Draft-07
		// boolean schemas and any non-object leaf compare whole too.
		return CanonicalJson.equals(a, b) ? false : sink(path, keyword, "contract", "changed");
	}
	const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
	for (const key of keys) {
		path.push(key);
		const stop = walkKeyword(a, b, key, depth, path, sink);
		path.pop();
		if (stop) {
			return true;
		}
	}
	return false;
};

const walkKeyword = (
	a: Record<string, unknown>,
	b: Record<string, unknown>,
	key: string,
	depth: number,
	path: Array<string>,
	sink: Sink,
): boolean => {
	const inBefore = Object.hasOwn(a, key);
	if (!inBefore || !Object.hasOwn(b, key)) {
		// A keyword added or removed outright: annotation keywords stay
		// transparent, everything else changes the contract.
		return sink(path, key, isAnnotationKey(key) ? "annotation" : "contract", editOf(inBefore));
	}
	const left = a[key];
	const right = b[key];
	if (isAnnotationKey(key)) {
		return CanonicalJson.equals(left, right) ? false : sink(path, key, "annotation", "changed");
	}
	if (SCHEMA_MAP_KEYWORDS.has(key)) {
		return walkSchemaMap(left, right, depth + 1, path, key, sink);
	}
	if (SCHEMA_ARRAY_KEYWORDS.has(key)) {
		return walkSchemaArray(left, right, depth + 1, path, key, sink);
	}
	if (SCHEMA_KEYWORDS.has(key)) {
		return walkSchema(left, right, depth + 1, path, key, sink);
	}
	if (key === "items") {
		return Array.isArray(left) || Array.isArray(right)
			? walkSchemaArray(left, right, depth + 1, path, key, sink)
			: walkSchema(left, right, depth + 1, path, key, sink);
	}
	if (key === "dependencies") {
		return walkDependencies(left, right, depth + 1, path, sink);
	}
	// Data-position keywords (`type`, `enum`, `const`, `required`, `default`,
	// `examples`, `$ref`, `$id`, ...) and any unknown key: compared as opaque
	// values, never descended into.
	return CanonicalJson.equals(left, right) ? false : sink(path, key, "contract", "changed");
};

const walkSchemaMap = (
	a: unknown,
	b: unknown,
	depth: number,
	path: Array<string>,
	keyword: string,
	sink: Sink,
): boolean => {
	if (!Predicate.isObject(a) || !Predicate.isObject(b)) {
		return CanonicalJson.equals(a, b) ? false : sink(path, keyword, "contract", "changed");
	}
	const names = new Set([...Object.keys(a), ...Object.keys(b)]);
	for (const name of names) {
		path.push(name);
		const inBefore = Object.hasOwn(a, name);
		// A property appearing or disappearing is a contract change, whatever
		// the subschema says.
		const stop =
			inBefore && Object.hasOwn(b, name)
				? walkSchema(a[name], b[name], depth + 1, path, keyword, sink)
				: sink(path, keyword, "contract", editOf(inBefore));
		path.pop();
		if (stop) {
			return true;
		}
	}
	return false;
};

const walkSchemaArray = (
	a: unknown,
	b: unknown,
	depth: number,
	path: Array<string>,
	keyword: string,
	sink: Sink,
): boolean => {
	if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
		return sink(path, keyword, "contract", "changed");
	}
	for (const [index, element] of a.entries()) {
		path.push(String(index));
		const stop = walkSchema(element, b[index], depth + 1, path, keyword, sink);
		path.pop();
		if (stop) {
			return true;
		}
	}
	return false;
};

// Draft-07 `dependencies` values are either a schema or an array of
// property names; the array form is data.
const walkDependencies = (a: unknown, b: unknown, depth: number, path: Array<string>, sink: Sink): boolean => {
	if (!Predicate.isObject(a) || !Predicate.isObject(b)) {
		return CanonicalJson.equals(a, b) ? false : sink(path, "dependencies", "contract", "changed");
	}
	const names = new Set([...Object.keys(a), ...Object.keys(b)]);
	for (const name of names) {
		path.push(name);
		const inBefore = Object.hasOwn(a, name);
		const left = a[name];
		const right = b[name];
		const stop = !(inBefore && Object.hasOwn(b, name))
			? sink(path, "dependencies", "contract", editOf(inBefore))
			: Array.isArray(left) || Array.isArray(right)
				? CanonicalJson.equals(left, right)
					? false
					: sink(path, "dependencies", "contract", "changed")
				: walkSchema(left, right, depth + 1, path, "dependencies", sink);
		path.pop();
		if (stop) {
			return true;
		}
	}
	return false;
};

// An RFC 6901 JSON pointer over the path segments: `~` and `/` escaped.
const pointer = (path: ReadonlyArray<string>): string =>
	path.map((segment) => `/${segment.replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");

const DEFAULT_CHANGE_LIMIT = 50;

const decodeJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown));

/**
 * One keyword-level difference between two schema documents, as
 * {@link DocumentDiff.changes} reports it.
 *
 * @remarks
 * `path` is the RFC 6901 JSON pointer of the differing location: the keyword
 * itself (`/properties/branch/description`), a property added to or removed
 * from a schema map (`/properties/branch`, keyword `properties`), or a schema
 * position whose whole value changed (`/additionalProperties`, a Draft-07
 * boolean schema flipped). `keyword` is the keyword the difference sits under,
 * empty only when the two document roots are not both objects. `kind` is the
 * classification {@link DocumentDiff.classify} gives the same difference, so
 * `"annotation"` entries alone mean `"annotations"` and one `"contract"` entry
 * means `"contract"`.
 *
 * @public
 */
export class KeywordChange extends Schema.Class<KeywordChange>("KeywordChange")({
	/** The RFC 6901 JSON pointer of the differing location. */
	path: Schema.String,
	/** The keyword the difference sits under. */
	keyword: Schema.String,
	/** `"annotation"` for a documentation keyword, `"contract"` for anything a validator asserts. */
	kind: Schema.Literals(["annotation", "contract"]),
	/** `"added"` or `"removed"` when only one side has it, else `"changed"`. */
	change: Schema.Literals(["added", "removed", "changed"]),
	/** The declared non-standard family of `keyword`, present only for one. */
	family: Schema.optionalKey(KeywordFamilies.Family),
}) {}

/**
 * Every keyword-level difference between two schema documents, capped: the
 * first `limit` entries in walk order, and the `total` the walk found.
 *
 * @public
 */
export class KeywordChanges extends Schema.Class<KeywordChanges>("KeywordChanges")({
	/** The first differences in walk order, at most the requested limit. */
	entries: Schema.Array(KeywordChange),
	/** How many differences the walk found; larger than `entries.length` when the cap cut the list. */
	total: Schema.Number,
	/**
	 * Every kind of annotation edit the walk found, beyond the cap too, in the
	 * order `added`, `changed`, `removed`: what `DriftPolicy.decide` reads to
	 * apply a per-edit annotation rule.
	 */
	annotationEdits: Schema.Array(Schema.Literals(["added", "changed", "removed"])),
}) {}

/**
 * Classifies the difference between two emitted schema documents by
 * meaning: identical, documentation-only, or a change to the validation
 * contract.
 *
 * The walk is keyword-position aware in exactly the way {@link DocumentLint}'s
 * is — a property NAMED `description` inside `properties` is data, not an
 * annotation — and object key order is never a difference, so a document
 * reformatted (or key-sorted) by another tool still classifies as `"none"`.
 *
 * Total: hostile nesting past the package's depth cap stops the structural
 * walk and degrades to a whole-subtree comparison reported as `"contract"`
 * when unequal, never a throw.
 *
 * @example
 * ```ts
 * import { DocumentDiff } from "@effected/schemastore";
 *
 * const before = { type: "object", properties: { name: { type: "string", description: "A" } } };
 * const after = { type: "object", properties: { name: { type: "string", description: "B" } } };
 *
 * console.log(DocumentDiff.classify(before, after));
 * // => "annotations"  (republish transparently; no new version needed)
 *
 * console.log(DocumentDiff.classify(before, { ...before, required: ["name"] }));
 * // => "contract"     (documents valid before may be invalid now)
 * ```
 *
 * @public
 */
export class DocumentDiff {
	private constructor() {}

	/**
	 * Classify the difference between two emitted document values (the
	 * `toJson()` publication shape, or anything parsed from a written
	 * schema file). Both sides are plain JSON values, so this compares an
	 * on-disk document against a freshly built one without either being a
	 * {@link StoreDocument}.
	 */
	static classify(existing: unknown, next: unknown): SchemaChange {
		let change: SchemaChange = "none";
		walkSchema(existing, next, 0, [], "", (_path, _keyword, kind) => {
			// `"contract"` dominates `"annotations"`, so the first one settles it.
			change = kind === "contract" ? "contract" : "annotations";
			return kind === "contract";
		});
		return change;
	}

	/**
	 * Every keyword-level difference between two emitted document values, by
	 * the same walk {@link DocumentDiff.classify} runs, so each entry's `kind`
	 * is the classification of that difference.
	 *
	 * @remarks
	 * The list is capped at `options.limit` entries (default `50`) and
	 * `total` counts every difference, so a regenerated document cannot make
	 * a report unbounded; the walk is linear in the documents' size either
	 * way. Entries come in walk order: object keys in the order they first
	 * appear, the existing document's before the next one's. A `limit` that
	 * is not a non-negative integer throws `RangeError`: it is a caller's
	 * mistake, not input.
	 *
	 * @example
	 * ```ts
	 * import { DocumentDiff } from "@effected/schemastore";
	 *
	 * const before = { type: "object", properties: { name: { type: "string", title: "Name", examples: ["a"] } } };
	 * const after = { type: "object", properties: { name: { type: "string" } } };
	 *
	 * console.log(DocumentDiff.changes(before, after).entries.map((entry) => `${entry.change} ${entry.kind} ${entry.path}`));
	 * // => ["removed annotation /properties/name/title", "removed contract /properties/name/examples"]
	 * ```
	 */
	static changes(existing: unknown, next: unknown, options?: { readonly limit?: number }): KeywordChanges {
		const limit = options?.limit ?? DEFAULT_CHANGE_LIMIT;
		if (!Number.isInteger(limit) || limit < 0) {
			throw new RangeError(`DocumentDiff.changes: limit must be a non-negative integer, got ${limit}`);
		}
		const entries: Array<KeywordChange> = [];
		const edits = new Set<ChangeEdit>();
		let total = 0;
		walkSchema(existing, next, 0, [], "", (path, keyword, kind, change) => {
			total += 1;
			if (kind === "annotation") {
				edits.add(change);
			}
			if (entries.length < limit) {
				const family = KeywordFamilies.familyOf(keyword);
				entries.push(
					KeywordChange.make({
						path: pointer(path),
						keyword,
						kind,
						change,
						...(Option.isSome(family) ? { family: family.value } : {}),
					}),
				);
			}
			return false;
		});
		return KeywordChanges.make({
			entries,
			total,
			annotationEdits: (["added", "changed", "removed"] as const).filter((edit) => edits.has(edit)),
		});
	}

	/**
	 * {@link DocumentDiff.changes} over two documents' JSON text, or
	 * `Option.none()` when either does not parse: such a document classifies
	 * as `"contract"` with nothing structural to name.
	 */
	static changesOfText(
		existing: string,
		next: string,
		options?: { readonly limit?: number },
	): Option.Option<KeywordChanges> {
		const before = decodeJson(existing);
		const after = decodeJson(next);
		return Result.isSuccess(before) && Result.isSuccess(after)
			? Option.some(DocumentDiff.changes(before.success, after.success, options))
			: Option.none();
	}

	/**
	 * Whether a classification means "nothing changed" — `true` only for
	 * `"none"`.
	 *
	 * Exists so the clean case is not a string literal every consumer
	 * spells for itself. `"created"` is deliberately NOT clean: a file that
	 * did not exist is a change.
	 */
	static isClean(change: SchemaChange | "created"): boolean {
		return change === "none";
	}

	/**
	 * Whether `key`, standing at a schema position, is a documentation
	 * keyword: `title`, `description`, `$comment`, or any declared
	 * non-standard language-server family ({@link KeywordFamilies}).
	 *
	 * `default`, `examples`, `readOnly` and `writeOnly` are deliberately
	 * NOT documentation — consumers act on them.
	 */
	static isAnnotationKeyword(key: string): boolean {
		return isAnnotationKey(key);
	}
}
