import { assert, describe, it } from "@effect/vitest";
import { Option, Result } from "effect";
import { Fingerprint, StableJson } from "../src/index.js";

const text = (value: unknown): string => {
	const result = StableJson.encodeResult(value);
	if (Result.isFailure(result)) throw new Error(result.failure.message);
	return result.success;
};

const refusal = (value: unknown) => {
	const result = StableJson.encodeResult(value);
	if (Result.isSuccess(result)) throw new Error(`expected a refusal, got ${result.success}`);
	assert.strictEqual(result.failure._tag, "StableJsonError");
	return result.failure;
};

/** `depth` arrays around a 0: the 0 sits at depth `depth`. */
const nested = (depth: number): unknown => {
	let value: unknown = 0;
	for (let i = 0; i < depth; i++) value = [value];
	return value;
};

describe("StableJson.encodeResult", () => {
	it("sorts object keys at every depth and writes no whitespace", () => {
		assert.strictEqual(
			text({ b: 1, a: { d: [1, { z: 0, y: "x" }], c: null } }),
			'{"a":{"c":null,"d":[1,{"y":"x","z":0}]},"b":1}',
		);
	});

	it("key order does not change the text, array order does", () => {
		assert.strictEqual(text({ a: 1, b: 2 }), text({ b: 2, a: 1 }));
		assert.notStrictEqual(text([1, 2]), text([2, 1]));
	});

	it("drops an undefined object member, as JSON.stringify does", () => {
		assert.strictEqual(text({ a: 1, b: undefined }), text({ a: 1 }));
	});

	it("reads a __proto__ own key as ordinary data", () => {
		assert.strictEqual(text(JSON.parse('{"__proto__":1,"a":2}')), '{"__proto__":1,"a":2}');
	});

	it("refuses every value JSON cannot carry faithfully", () => {
		for (const bad of [
			Number.NaN,
			Number.POSITIVE_INFINITY,
			1n,
			new Date(0),
			new Uint8Array(1),
			() => 0,
			Symbol("s"),
			undefined,
			[undefined],
			new Map(),
			Option.some(1),
		]) {
			refusal(bad);
		}
	});

	it("names where the refused value sits", () => {
		const error = refusal({ a: [1, { when: new Date(0) }] });
		assert.strictEqual(error.path, "/a/1/when");
		assert.match(error.detail, /^a Date/);
		assert.strictEqual(refusal({ list: [1, undefined] }).path, "/list/1");
	});

	it("refuses a cycle", () => {
		const cyclic: Record<string, unknown> = {};
		cyclic.self = cyclic;
		assert.strictEqual(refusal(cyclic).detail, "a cycle");
	});

	it("accepts nesting up to the cap and refuses one level past it", () => {
		assert.strictEqual(StableJson.MAX_DEPTH, 256);
		assert.isTrue(Result.isSuccess(StableJson.encodeResult(nested(StableJson.MAX_DEPTH))));
		assert.strictEqual(refusal(nested(StableJson.MAX_DEPTH + 1)).detail, "a value nested too deeply");
	});

	it("agrees with Fingerprint's text wherever both accept the value", () => {
		const value = { z: [1, "two", { b: true, a: null }], a: { "10": 1, "2": 2 }, m: undefined };
		assert.strictEqual(Result.getOrThrow(Fingerprint.canonicalizeResult(value)), text(value));
	});

	it("refuses what Fingerprint coerces, so no two values share a text", () => {
		assert.isTrue(Result.isSuccess(Fingerprint.canonicalizeResult([undefined])));
		assert.isTrue(Result.isSuccess(Fingerprint.canonicalizeResult(new Date(0))));
		refusal([undefined]);
		refusal(new Date(0));
	});
});
