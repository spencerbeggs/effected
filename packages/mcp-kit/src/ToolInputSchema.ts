import type * as JsonSchema from "effect/JsonSchema";
import * as Result from "effect/Result";
import { ToolFailure } from "./ToolFailure.js";

/**
 * The unknown keys found at one object level of a tool-call payload.
 *
 * @public
 */
export interface UnknownKeysLevel {
	/** Keys from the payload root to this object; empty at the root. Array positions are decimal strings. */
	readonly path: ReadonlyArray<string>;
	/** Keys the payload carries that this level does not accept, in payload order. */
	readonly unknown: ReadonlyArray<string>;
	/** Keys this level declares, in schema order. */
	readonly accepted: ReadonlyArray<string>;
	/**
	 * The `patternProperties` patterns this level also accepts keys by, in
	 * schema order. Present only when the level has at least one.
	 */
	readonly acceptedPatterns?: ReadonlyArray<string>;
}

/**
 * Options for {@link ToolInputSchema.formatUnknownKeys}.
 *
 * @public
 */
export interface FormatUnknownKeysOptions {
	/** The cap on each echoed key path, in UTF-16 code units. Defaults to `ToolFailure.ECHO_LIMIT`. */
	readonly echoLimit?: number | undefined;
}

interface Node {
	readonly [key: string]: unknown;
}

const MAX_DEPTH = 256;
const MAX_ECHOED = 20;
const DISCRIMINANTS = ["action", "kind", "_tag", "type"] as const;
const REF_PREFIX = "#/$defs/";

const isNode = (u: unknown): u is Node => typeof u === "object" && u !== null && !Array.isArray(u);

const resolveRef = (node: Node, root: Node, seen: ReadonlySet<string> = new Set()): Node => {
	const ref = node.$ref;
	if (typeof ref !== "string" || !ref.startsWith(REF_PREFIX) || seen.has(ref)) return node;
	const defs = root.$defs;
	// JSON Pointer (RFC 6901): core escapes `/` as `~1` and `~` as `~0` in a definition name.
	const name = ref.slice(REF_PREFIX.length).replaceAll("~1", "/").replaceAll("~0", "~");
	const target = isNode(defs) && Object.hasOwn(defs, name) ? defs[name] : undefined;
	if (!isNode(target)) return node;
	const { $ref: _ref, ...siblings } = node;
	return resolveRef({ ...target, ...siblings }, root, new Set([...seen, ref]));
};

const literalValues = (node: unknown): ReadonlyArray<unknown> | undefined => {
	if (!isNode(node)) return undefined;
	if (Array.isArray(node.enum)) return node.enum;
	return "const" in node ? [node.const] : undefined;
};

const discriminantOf = (members: ReadonlyArray<Node>): (typeof DISCRIMINANTS)[number] | undefined =>
	members.length === 0
		? undefined
		: DISCRIMINANTS.find((key) =>
				members.every((member) => isNode(member.properties) && literalValues(member.properties[key]) !== undefined),
			);

const selectMember = (members: ReadonlyArray<unknown>, value: Node, root: Node): Node | undefined => {
	const resolved = members.filter(isNode).map((member) => resolveRef(member, root));
	const key = discriminantOf(resolved);
	if (key !== undefined) {
		return resolved.find((member) => literalValues((member.properties as Node)[key])?.includes(value[key]) === true);
	}
	const objects = resolved.filter((member) => isNode(member.properties) || member.type === "object");
	return objects.length === 1 ? objects[0] : undefined;
};

const matchesPattern = (pattern: string, key: string): boolean =>
	Result.getOrUndefined(Result.try(() => new RegExp(pattern, "u").test(key))) === true;

const collect = (payload: unknown, root: Node): ReadonlyArray<UnknownKeysLevel> => {
	const out: Array<UnknownKeysLevel> = [];
	const walk = (value: unknown, raw: unknown, path: ReadonlyArray<string>, depth: number): void => {
		if (depth > MAX_DEPTH || !isNode(raw)) return;
		const node = resolveRef(raw, root);
		const parts = [
			node,
			...(Array.isArray(node.allOf) ? node.allOf.filter(isNode).map((m) => resolveRef(m, root)) : []),
		];
		const members = Array.isArray(node.oneOf) ? node.oneOf : Array.isArray(node.anyOf) ? node.anyOf : undefined;
		const additional = parts.map((part) => part.additionalProperties).find(isNode);
		const isClosed = parts.some((part) => part.additionalProperties === false);

		if (Array.isArray(value)) {
			const prefix = Array.isArray(node.prefixItems) ? node.prefixItems : [];
			if (prefix.length === 0 && !isNode(node.items) && members !== undefined) {
				const arrays = members
					.filter(isNode)
					.map((member) => resolveRef(member, root))
					.filter((member) => member.type === "array");
				if (arrays.length === 1) walk(value, arrays[0], path, depth + 1);
				return;
			}
			for (const [index, item] of value.entries()) {
				walk(item, index < prefix.length ? prefix[index] : node.items, [...path, String(index)], depth + 1);
			}
			return;
		}

		if (!isNode(value)) return;
		const declared = parts.filter((part) => isNode(part.properties));
		if (declared.length === 0 && members !== undefined) {
			const member = selectMember(members, value, root);
			if (member !== undefined) walk(value, member, path, depth + 1);
			return;
		}

		// A null-prototype merge, so a declared property named `__proto__` stays an own key.
		const properties: Record<string, unknown> = Object.create(null);
		for (const part of declared) {
			for (const [key, schema] of Object.entries(part.properties as Node)) properties[key] = schema;
		}
		const patterns = parts.flatMap((part) =>
			isNode(part.patternProperties) ? Object.entries(part.patternProperties) : [],
		);
		const accepted = Object.keys(properties);
		const extra: Array<string> = [];
		const patterned: Array<readonly [string, unknown]> = [];
		for (const key of Object.keys(value)) {
			if (Object.hasOwn(properties, key)) continue;
			const match = patterns.find(([pattern]) => matchesPattern(pattern, key));
			if (match === undefined) extra.push(key);
			else patterned.push([key, match[1]]);
		}
		if (extra.length > 0 && isClosed) {
			const acceptedPatterns = patterns.map(([pattern]) => pattern);
			out.push({ path, unknown: extra, accepted, ...(acceptedPatterns.length > 0 ? { acceptedPatterns } : {}) });
		}
		for (const key of accepted) {
			if (Object.hasOwn(value, key)) walk(value[key], properties[key], [...path, key], depth + 1);
		}
		for (const [key, schema] of patterned) walk(value[key], schema, [...path, key], depth + 1);
		if (additional !== undefined) {
			for (const key of extra) walk(value[key], additional, [...path, key], depth + 1);
		}
	};
	walk(payload, root, [], 0);
	return out;
};

/**
 * Pure walkers over a tool's served JSON Schema: every unknown key at every
 * depth, a message naming them all, and an object-rooted form of a union.
 *
 * @remarks
 * For a `Tool.make` tool, core's strict decode already names every unknown
 * key, with every missing or invalid field, in one response. Core never
 * validates a `Tool.dynamic` tool's raw JSON Schema, so these walkers are
 * for that case: a handler runs them against the schema it registered.
 * They run over the schema as served, so what they accept matches what the
 * tool advertises:
 *
 * - Only `additionalProperties: false` closes a node, as in JSON Schema; core
 *   emits it on every object node of a strict tool and `true` otherwise.
 * - `allOf` members' properties merge; `oneOf`/`anyOf` members are chosen by an
 *   `action`, `kind`, `_tag` or `type` literal (tried in that order), or by
 *   being the only object member. A payload whose discriminant matches no
 *   member, or is missing, is skipped and left for decoding.
 * - `items`, `prefixItems`, `$ref` into `$defs` (JSON Pointer escapes
 *   honoured), and `patternProperties` are followed; a key matched by a
 *   pattern is accepted and walked with the first matching pattern's schema.
 *   Effect serves a pattern-keyed `Schema.Record` with `patternProperties`
 *   only when the key pattern's RegExp has the `u` flag; without it the
 *   record is served open, and every key is accepted.
 * - The payload is untrusted: the walk stops descending at depth 256 rather
 *   than overflowing the stack, so a deeper unknown key goes unreported and
 *   is left for decoding. Every hop counts toward that cap: each property or
 *   array position, and also each union member selection, which adds a hop
 *   without adding a path segment.
 *
 * @public
 */
export class ToolInputSchema {
	private constructor() {}

	/** Every level of `payload` that carries a key `schema` does not accept. */
	static readonly unknownKeys = (payload: unknown, schema: JsonSchema.JsonSchema): ReadonlyArray<UnknownKeysLevel> =>
		collect(payload, schema);

	/**
	 * `Unrecognized parameter(s): a, b.c. Accepted params: x, y.` per level,
	 * followed by `Accepted keys matching: ^x-.` when the level also accepts
	 * keys by pattern. A level that accepts keys only by pattern names its
	 * patterns alone, never `Accepted params: (none).` Each echoed key and
	 * pattern is truncated, and at most 20 keys, 20 patterns and 20 levels are
	 * named; a trailing `(and N more levels).` counts the levels left out.
	 */
	static readonly formatUnknownKeys = (
		levels: ReadonlyArray<UnknownKeysLevel>,
		options: FormatUnknownKeysOptions = {},
	): string => {
		const limit = options.echoLimit ?? ToolFailure.ECHO_LIMIT;
		const sentences = levels.slice(0, MAX_ECHOED).map((level) => {
			const shown = level.unknown
				.slice(0, MAX_ECHOED)
				.map((key) => ToolFailure.truncate([...level.path, key].join("."), limit));
			const more = level.unknown.length > MAX_ECHOED ? ` (and ${level.unknown.length - MAX_ECHOED} more)` : "";
			const patterns = (level.acceptedPatterns ?? [])
				.slice(0, MAX_ECHOED)
				.map((pattern) => ToolFailure.truncate(pattern, limit));
			const params =
				level.accepted.length > 0
					? ` Accepted params: ${level.accepted.join(", ")}.`
					: patterns.length === 0
						? " Accepted params: (none)."
						: "";
			const matching = patterns.length > 0 ? ` Accepted keys matching: ${patterns.join(", ")}.` : "";
			return `Unrecognized parameter(s): ${shown.join(", ")}${more}.${params}${matching}`;
		});
		const hidden = levels.length > MAX_ECHOED ? ` (and ${levels.length - MAX_ECHOED} more levels).` : "";
		return `${sentences.join(" ")}${hidden}`;
	};

	/**
	 * `schema` with a root `$ref` inlined and a top-level union of objects
	 * sharing an `action`, `kind`, `_tag` or `type` literal rewritten to an
	 * object root carrying `type: "object"`, `oneOf` and `"x-discriminator"` —
	 * MCP requires an object root, and core dies at boot on a union root.
	 * Returned as the same value when nothing changes.
	 */
	static readonly objectRooted = (schema: JsonSchema.JsonSchema): JsonSchema.JsonSchema => {
		const root = resolveRef(schema, schema);
		const members = Array.isArray(root.anyOf) ? root.anyOf : Array.isArray(root.oneOf) ? root.oneOf : undefined;
		if (root.type === undefined && members !== undefined) {
			const resolved = members.filter(isNode).map((member) => resolveRef(member, schema));
			const key = resolved.length === members.length ? discriminantOf(resolved) : undefined;
			if (key !== undefined) {
				const { anyOf: _anyOf, oneOf: _oneOf, ...rest } = root;
				return { type: "object", ...rest, oneOf: resolved, "x-discriminator": key };
			}
		}
		return root;
	};
}
