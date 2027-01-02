import { assert, describe, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import * as CanonicalJson from "../src/CanonicalJson.js";

describe("CanonicalJson", () => {
	describe("serializeResult", () => {
		it("emits deterministic pretty-printed text with a trailing newline", () => {
			const value = { b: 1, a: [true, null, "x"], empty: {}, list: [] };
			const text = Result.getOrThrow(CanonicalJson.serializeResult(value));
			assert.strictEqual(
				text,
				'{\n\t"b": 1,\n\t"a": [\n\t\ttrue,\n\t\tnull,\n\t\t"x"\n\t],\n\t"empty": {},\n\t"list": []\n}\n',
			);
		});

		it("keeps object keys in insertion order, never sorted", () => {
			const text = Result.getOrThrow(CanonicalJson.serializeResult({ zebra: 1, alpha: 2 }));
			assert.isBelow(text.indexOf("zebra"), text.indexOf("alpha"));
		});

		it("equal inputs serialize to equal bytes", () => {
			const make = () => ({ a: [1, 2, { b: "c" }], d: null });
			assert.strictEqual(
				Result.getOrThrow(CanonicalJson.serializeResult(make())),
				Result.getOrThrow(CanonicalJson.serializeResult(make())),
			);
		});

		it("round-trips through JSON.parse", () => {
			const value = { a: [1, 2.5, -3], b: { c: "text\nwith\tescapes\u0000" } };
			const text = Result.getOrThrow(CanonicalJson.serializeResult(value));
			assert.deepStrictEqual(JSON.parse(text), value);
		});

		it("supports a space-count indent option", () => {
			const text = Result.getOrThrow(CanonicalJson.serializeResult({ a: 1 }, { indent: 2 }));
			assert.strictEqual(text, '{\n  "a": 1\n}\n');
		});

		it("indent 0 emits multi-line output with no leading indentation", () => {
			const text = Result.getOrThrow(CanonicalJson.serializeResult({ a: 1 }, { indent: 0 }));
			assert.strictEqual(text, '{\n"a": 1\n}\n');
		});

		it("honors indent counts above 10, diverging from JSON.stringify's clamp", () => {
			const text = Result.getOrThrow(CanonicalJson.serializeResult({ a: 1 }, { indent: 12 }));
			assert.strictEqual(text, `{\n${" ".repeat(12)}"a": 1\n}\n`);
			// The divergence pinned: JSON.stringify silently clamps to 10.
			assert.strictEqual(JSON.stringify({ a: 1 }, null, 12), `{\n${" ".repeat(10)}"a": 1\n}`);
		});

		it("throws on a negative indent — a wiring mistake, named, not a bare RangeError", () => {
			assert.throws(() => CanonicalJson.serializeResult({ a: 1 }, { indent: -1 }), /non-negative integer space count/);
		});

		it("throws on a fractional indent instead of silently flooring it", () => {
			assert.throws(() => CanonicalJson.serializeResult({ a: 1 }, { indent: 2.5 }), /non-negative integer space count/);
		});

		it("scalars serialize at the root", () => {
			assert.strictEqual(Result.getOrThrow(CanonicalJson.serializeResult("x")), '"x"\n');
			assert.strictEqual(Result.getOrThrow(CanonicalJson.serializeResult(0)), "0\n");
			assert.strictEqual(Result.getOrThrow(CanonicalJson.serializeResult(null)), "null\n");
		});

		it("fails typed on undefined members instead of silently dropping them", () => {
			const result = CanonicalJson.serializeResult({ keep: 1, drop: undefined });
			assert.isTrue(Result.isFailure(result));
			const error = (result as Result.Failure<string, CanonicalJson.NonJsonValueError>).failure;
			assert.instanceOf(error, CanonicalJson.NonJsonValueError);
			assert.strictEqual(error.path, "/drop");
		});

		it("fails typed on NaN instead of rewriting to null", () => {
			const result = CanonicalJson.serializeResult({ value: Number.NaN });
			assert.isTrue(Result.isFailure(result));
			const error = (result as Result.Failure<string, CanonicalJson.NonJsonValueError>).failure;
			assert.instanceOf(error, CanonicalJson.NonJsonValueError);
			assert.strictEqual(error.path, "/value");
		});

		it("fails typed on bigint, function and non-plain objects", () => {
			for (const value of [{ v: 1n }, { v: () => 1 }, { v: new Date(0) }]) {
				const result = CanonicalJson.serializeResult(value);
				assert.isTrue(Result.isFailure(result));
				assert.instanceOf(
					(result as Result.Failure<string, CanonicalJson.NonJsonValueError>).failure,
					CanonicalJson.NonJsonValueError,
				);
			}
		});

		it("escapes JSON pointer segments in error paths", () => {
			const result = CanonicalJson.serializeResult({ "a/b": { "c~d": undefined } });
			const error = (result as Result.Failure<string, CanonicalJson.NonJsonValueError>).failure;
			assert.strictEqual(error.path, "/a~1b/c~0d");
		});

		it("fails typed on nesting past the cap (and on cycles)", () => {
			let deep: unknown = 1;
			for (let index = 0; index < 300; index++) {
				deep = [deep];
			}
			const nested = CanonicalJson.serializeResult(deep);
			assert.isTrue(Result.isFailure(nested));
			assert.instanceOf(
				(nested as Result.Failure<string, CanonicalJson.JsonDepthExceededError>).failure,
				CanonicalJson.JsonDepthExceededError,
			);

			const cyclic: Record<string, unknown> = {};
			cyclic.self = cyclic;
			const cycle = CanonicalJson.serializeResult(cyclic);
			assert.isTrue(Result.isFailure(cycle));
			assert.instanceOf(
				(cycle as Result.Failure<string, CanonicalJson.JsonDepthExceededError>).failure,
				CanonicalJson.JsonDepthExceededError,
			);
		});
	});

	describe("serialize", () => {
		it.effect("derives from the Result primitive behind a span", () =>
			Effect.gen(function* () {
				const text = yield* CanonicalJson.serialize({ a: 1 });
				assert.strictEqual(text, '{\n\t"a": 1\n}\n');
				const error = yield* Effect.flip(CanonicalJson.serialize({ v: undefined }));
				assert.strictEqual(error._tag, "NonJsonValueError");
			}),
		);
	});

	describe("equals", () => {
		it("ignores object key order and compares arrays positionally", () => {
			assert.isTrue(CanonicalJson.equals({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }));
			assert.isFalse(CanonicalJson.equals({ a: [1, 2] }, { a: [2, 1] }));
		});

		it("is strict about types, extra keys and NaN", () => {
			assert.isFalse(CanonicalJson.equals({ a: 1 }, { a: "1" }));
			assert.isFalse(CanonicalJson.equals({ a: 1 }, { a: 1, b: undefined }));
			assert.isFalse(CanonicalJson.equals(null, {}));
			assert.isFalse(CanonicalJson.equals(Number.NaN, Number.NaN));
			assert.isTrue(CanonicalJson.equals("x", "x"));
		});

		it("rejects non-plain objects like the serializer: two distinct Dates are not equal", () => {
			assert.isFalse(CanonicalJson.equals(new Date(1), new Date(2)));
		});

		it("the same non-plain object instance is equal to itself by reference", () => {
			const date = new Date(1);
			assert.isTrue(CanonicalJson.equals(date, date));
		});

		it("a null-prototype record equals a plain record with the same members", () => {
			const nullProto = Object.assign(Object.create(null), { a: 1, b: 2 });
			assert.isTrue(CanonicalJson.equals(nullProto, { a: 1, b: 2 }));
		});

		it("equality is content, not bytes: reordered keys serialize differently yet compare equal", () => {
			const left = { title: "T", properties: { a: { type: "string" } } };
			const right = { properties: { a: { type: "string" } }, title: "T" };
			assert.isTrue(CanonicalJson.equals(left, right));
			assert.strictEqual(
				Result.getOrThrow(CanonicalJson.serializeResult(left)) ===
					Result.getOrThrow(CanonicalJson.serializeResult(right)),
				false,
				"serialization keeps insertion order — equality is content, not bytes",
			);
		});

		it("does not overflow on a cyclic value; reports unequal", () => {
			const a: Record<string, unknown> = {};
			a.self = a;
			const b: Record<string, unknown> = {};
			b.self = b;
			assert.isFalse(CanonicalJson.equals(a, b));
		});
	});
});
