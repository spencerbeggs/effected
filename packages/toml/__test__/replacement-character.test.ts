// U+FFFD on the write side. It is a legal scalar value a JS string may hold,
// but the scanner refuses every raw U+FFFD in its input (after a lossy UTF-8
// decode it is the only evidence of a malformed byte sequence). A raw U+FFFD
// written by stringify would therefore make the output unparseable, so every
// writer escapes it as `\uFFFD`, which reads back as the same character.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import * as Toml from "../src/Toml.js";
import * as TomlFormat from "../src/TomlFormat.js";

const FFFD = "\ufffd";

const roundTrip = (value: unknown): unknown => {
	const text = Toml.stringifyResult(value);
	assert.isTrue(Result.isSuccess(text));
	if (Result.isFailure(text)) return undefined;
	assert.notInclude(text.success, FFFD, "U+FFFD must not be written raw");
	const parsed = Toml.parseResult(text.success);
	assert.isTrue(Result.isSuccess(parsed), text.success);
	return Result.isSuccess(parsed) ? parsed.success : undefined;
};

describe("U+FFFD in written TOML", () => {
	it("a string value round-trips through stringify and parse", () => {
		assert.deepStrictEqual(roundTrip({ s: `a${FFFD}b` }), { s: `a${FFFD}b` });
	});

	it("is escaped as \\uFFFD", () => {
		assert.deepStrictEqual(Toml.stringifyResult({ s: FFFD }), Result.succeed('s = "\\uFFFD"\n'));
	});

	it("a key round-trips: top level, table header, array of tables and inline table", () => {
		assert.deepStrictEqual(roundTrip({ [`k${FFFD}`]: 1 }), { [`k${FFFD}`]: 1 });
		assert.deepStrictEqual(roundTrip({ [`t${FFFD}`]: { a: 1 } }), { [`t${FFFD}`]: { a: 1 } });
		assert.deepStrictEqual(roundTrip({ [`aot${FFFD}`]: [{ a: 1 }] }), { [`aot${FFFD}`]: [{ a: 1 }] });
		assert.deepStrictEqual(roundTrip({ x: [{ [`inl${FFFD}`]: FFFD }, 2] }), { x: [{ [`inl${FFFD}`]: FFFD }, 2] });
	});

	it.effect("modify inserting one as a value or a key reparses", () =>
		Effect.gen(function* () {
			const value = yield* TomlFormat.modifyToString("a = 1\n", ["a"], `x${FFFD}`);
			assert.deepStrictEqual(yield* Toml.parse(value), { a: `x${FFFD}` });
			const key = yield* TomlFormat.modifyToString("a = 1\n", [`k${FFFD}`], 2);
			assert.deepStrictEqual(yield* Toml.parse(key), { a: 1, [`k${FFFD}`]: 2 });
		}),
	);

	it.effect("insertTable with one in the path and an entry reparses", () =>
		Effect.gen(function* () {
			const text = yield* TomlFormat.insertTableToString("", [`t${FFFD}`], { [`k${FFFD}`]: FFFD });
			assert.deepStrictEqual(yield* Toml.parse(text), { [`t${FFFD}`]: { [`k${FFFD}`]: FFFD } });
		}),
	);
});
