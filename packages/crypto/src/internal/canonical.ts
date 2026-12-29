// The kit's sorted-key canonicaliser, in two rule sets over one walk: JSON
// text with object keys sorted by UTF-16 code units at every depth, array
// order kept, and undefined members dropped from objects.
//
// - The drift rules (`Fingerprint`) follow JSON.stringify where it is
//   faithful: a Date's toJSON is honoured and an undefined array element is
//   written null. Nesting is bounded only by the stack.
// - The strict rules (`StableJson`) take no object's toJSON, refuse an
//   undefined array element, and refuse nesting deeper than 256, so two
//   different values never share a text and the work is bounded.
//
// Either way any other object must be an array or a plain object, because
// another type's toJSON (an Effect data type's debug rendering, say) is no
// stable contract. Not RFC 8785 (that refuses undefined, where both callers
// treat absent and undefined members alike). Unspanned: the facades own any
// span.

import * as JsonPointer from "effect/JsonPointer";
import * as Result from "effect/Result";

/**
 * What the walk refused, and where: `path` is JSON-pointer-like (`""` is the root).
 *
 * @internal
 */
export class Refusal {
	constructor(
		readonly path: string,
		readonly detail: string,
	) {}
}

const pointer = (parent: string, key: string | number): string => `${parent}/${JsonPointer.escapeToken(String(key))}`;

/** The remedy every non-plain object refusal carries. */
const ENCODE_FIRST = "(encode it to plain JSON first)";

const describe = (value: unknown): string => {
	if (typeof value === "bigint") return "a bigint";
	if (value instanceof Date) return `a Date ${ENCODE_FIRST}`;
	if (typeof value === "function") return "a function";
	if (typeof value === "symbol") return "a symbol";
	if (value === undefined) return "undefined";
	if (typeof value === "number") return `the number ${String(value)}`;
	if (value instanceof Map) return `a Map ${ENCODE_FIRST}`;
	if (value instanceof Set) return `a Set ${ENCODE_FIRST}`;
	return `a non-plain object ${ENCODE_FIRST}`;
};

const isPlainObject = (value: object): boolean => {
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
};

/** One rule set of the walk. */
interface Rules {
	/** Apply a `Date`'s `toJSON`, as `JSON.stringify` does; otherwise a `Date` is refused like any non-plain object. */
	readonly dates: boolean;
	/** Write an undefined array element (or a hole) as `null`; otherwise refuse it. */
	readonly undefinedElementAsNull: boolean;
	/** The deepest a value may sit, counting the root as 0. */
	readonly maxDepth: number;
}

/**
 * The deepest a value may sit under the strict rules.
 *
 * @internal
 */
export const STRICT_MAX_DEPTH = 256;

/** `Fingerprint`'s rules: `JSON.stringify` wherever it is faithful. */
const DRIFT: Rules = { dates: true, undefinedElementAsNull: true, maxDepth: Number.POSITIVE_INFINITY };

/** `StableJson`'s rules: one text per value, and bounded work. */
const STRICT: Rules = { dates: false, undefinedElementAsNull: false, maxDepth: STRICT_MAX_DEPTH };

/** What the walk reports for a value nested past the bound, or past the stack. */
const TOO_DEEP = "a value nested too deeply";

/** A `Date`'s `toJSON` applied as `JSON.stringify` applies it; no other type's is trusted. */
const toJson = (value: unknown, key: string, path: string, rules: Rules): unknown => {
	if (rules.dates && value instanceof Date) {
		try {
			return value.toJSON(key);
		} catch {
			throw new Refusal(path, "a toJSON that throws");
		}
	}
	return value;
};

const emit = (
	raw: unknown,
	key: string,
	path: string,
	depth: number,
	stack: Set<object>,
	rules: Rules,
): string | undefined => {
	if (depth > rules.maxDepth) throw new Refusal(path, TOO_DEEP);
	const value = toJson(raw, key, path, rules);
	if (value === null) return "null";
	switch (typeof value) {
		case "boolean":
			return value ? "true" : "false";
		case "string":
			return JSON.stringify(value);
		case "number":
			if (!Number.isFinite(value)) throw new Refusal(path, describe(value));
			return JSON.stringify(value);
		case "undefined":
			return undefined;
		case "object":
			break;
		default:
			throw new Refusal(path, describe(value));
	}
	if (stack.has(value)) throw new Refusal(path, "a cycle");
	stack.add(value);
	try {
		if (Array.isArray(value)) {
			const items: Array<string> = [];
			for (let index = 0; index < value.length; index++) {
				const at = pointer(path, index);
				let element: unknown;
				try {
					element = value[index];
				} catch {
					throw new Refusal(at, "a getter that throws");
				}
				// An undefined element (or a hole) becomes null, as JSON.stringify writes it, under the drift rules.
				const text = emit(element, String(index), at, depth + 1, stack, rules);
				if (text === undefined && !rules.undefinedElementAsNull) throw new Refusal(at, "undefined");
				items.push(text ?? "null");
			}
			return `[${items.join(",")}]`;
		}
		if (!isPlainObject(value)) throw new Refusal(path, describe(value));
		const record = value as Record<string, unknown>;
		const members: Array<string> = [];
		for (const name of Object.keys(record).sort()) {
			const at = pointer(path, name);
			let member: unknown;
			try {
				member = record[name];
			} catch {
				throw new Refusal(at, "a getter that throws");
			}
			const text = emit(member, name, at, depth + 1, stack, rules);
			// An undefined member is dropped, so absent and undefined fingerprint alike.
			if (text !== undefined) members.push(`${JSON.stringify(name)}:${text}`);
		}
		return `{${members.join(",")}}`;
	} finally {
		stack.delete(value);
	}
};

/** V8 and JavaScriptCore report stack exhaustion as a `RangeError`, SpiderMonkey as an `InternalError`; each message names the call stack or the recursion. */
const isStackOverflow = (thrown: unknown): boolean =>
	(thrown instanceof RangeError || (thrown instanceof Error && thrown.name === "InternalError")) &&
	/call stack|too much recursion/i.test(thrown.message);

/** The canonical text of `value` under `rules`, or what was refused and where. */
const walk = (value: unknown, rules: Rules): Result.Result<string, Refusal> => {
	try {
		const text = emit(value, "", "", 0, new Set(), rules);
		return text === undefined ? Result.fail(new Refusal("", "undefined")) : Result.succeed(text);
	} catch (thrown) {
		if (thrown instanceof Refusal) return Result.fail(thrown);
		// A pathologically deep value overflows the stack; anything else (a
		// Proxy trap that throws, say, or another RangeError such as V8's
		// "Invalid string length") is not a property of the value's JSON form
		// and propagates as a defect.
		if (isStackOverflow(thrown)) return Result.fail(new Refusal("", TOO_DEEP));
		throw thrown;
	}
};

/**
 * The canonical JSON text of a value under `Fingerprint`'s drift rules, or what was refused.
 *
 * @internal
 */
export const driftText = (value: unknown): Result.Result<string, Refusal> => walk(value, DRIFT);

/**
 * The canonical JSON text of a value under `StableJson`'s strict rules, or what was refused.
 *
 * @internal
 */
export const strictText = (value: unknown): Result.Result<string, Refusal> => walk(value, STRICT);
