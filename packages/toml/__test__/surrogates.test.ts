// Lone surrogates on the write side. A JS string can hold an unpaired UTF-16
// surrogate; TOML text cannot (it is UTF-8, which encodes scalar values only),
// and a UTF-8 write would silently turn it into U+FFFD, so the written file no
// longer round-trips to the value. Every path that writes a string into TOML
// text refuses it with a typed `LoneSurrogate` diagnostic: value and key, at
// any depth, through stringify, the schema codec, modify and insertTable.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Result, Schema, Stream } from "effect";
import { Toml, TomlParseError, TomlStringifyError } from "../src/Toml.js";
import * as TomlDocument from "../src/TomlDocument.js";
import * as TomlFormat from "../src/TomlFormat.js";
import * as TomlVisitor from "../src/TomlVisitor.js";

const HIGH = "\ud83d";
const LOW = "\ude00";

const stringifyCode = (value: unknown): string | undefined => {
	const result = Toml.stringifyResult(value);
	return Result.isFailure(result) ? result.failure.diagnostic.code : undefined;
};

describe("lone surrogates", () => {
	describe("Toml.stringifyResult", () => {
		it("refuses a lone high or low surrogate in a string value", () => {
			assert.strictEqual(stringifyCode({ s: `a${HIGH}b` }), "LoneSurrogate");
			assert.strictEqual(stringifyCode({ s: `a${LOW}b` }), "LoneSurrogate");
			assert.strictEqual(stringifyCode({ s: HIGH }), "LoneSurrogate");
			assert.strictEqual(stringifyCode({ s: `${LOW}${HIGH}` }), "LoneSurrogate");
		});

		it("accepts a well-formed surrogate pair", () => {
			assert.deepStrictEqual(Toml.stringifyResult({ s: `${HIGH}${LOW}` }), Result.succeed(`s = "${HIGH}${LOW}"\n`));
		});

		it("refuses one in a key, at every place a key is written", () => {
			assert.strictEqual(stringifyCode({ [`k${HIGH}`]: 1 }), "LoneSurrogate");
			assert.strictEqual(stringifyCode({ [`t${LOW}`]: { a: 1 } }), "LoneSurrogate");
			assert.strictEqual(stringifyCode({ [`aot${HIGH}`]: [{ a: 1 }] }), "LoneSurrogate");
			assert.strictEqual(stringifyCode({ x: { [`inner${HIGH}`]: 1 } }), "LoneSurrogate");
			assert.strictEqual(stringifyCode({ x: [{ [`inl${HIGH}`]: 1 }, 2] }), "LoneSurrogate");
		});

		it("refuses one nested in arrays and inline tables", () => {
			assert.strictEqual(stringifyCode({ a: [1, [`x${HIGH}`]] }), "LoneSurrogate");
			assert.strictEqual(stringifyCode({ a: [{ b: `x${LOW}` }, 1] }), "LoneSurrogate");
			assert.strictEqual(stringifyCode({ t: { u: { v: `x${LOW}` } } }), "LoneSurrogate");
		});

		it("names where the string sits and which code unit is unpaired", () => {
			const result = Toml.stringifyResult({ server: { name: `ab${HIGH}` } });
			assert.isTrue(Result.isFailure(result));
			if (Result.isFailure(result)) {
				assert.instanceOf(result.failure, TomlStringifyError);
				assert.include(result.failure.message, "server.name");
				assert.include(result.failure.message, "U+D83D");
			}
		});

		it("a key holding one renders escaped in the message, never raw", () => {
			const result = Toml.stringifyResult({ [`k${HIGH}`]: 1 });
			assert.isTrue(Result.isFailure(result));
			if (Result.isFailure(result)) {
				assert.isTrue(result.failure.message.isWellFormed(), result.failure.message);
			}
		});
	});

	describe("the Effect and schema forms agree", () => {
		it.effect("Toml.stringify fails typed", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(Toml.stringify({ s: HIGH }));
				assert.strictEqual(error.diagnostic.code, "LoneSurrogate");
			}),
		);

		it.effect("the TomlFromString encode direction fails with a SchemaError", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(Schema.encodeEffect(Toml.TomlFromString)({ s: HIGH }));
				assert.strictEqual(error._tag, "SchemaError");
			}),
		);
	});

	describe("modify and insertTable", () => {
		it.effect("modify refuses a replacement value holding one", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(TomlFormat.modify("a = 1\n", ["a"], `x${HIGH}`));
				assert.instanceOf(error, TomlFormat.TomlModificationError);
				assert.strictEqual((error as TomlFormat.TomlModificationError).diagnostic.code, "LoneSurrogate");
			}),
		);

		it.effect("modify refuses an inserted key holding one", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(TomlFormat.modify("a = 1\n", [`k${LOW}`], 1));
				assert.strictEqual((error as TomlFormat.TomlModificationError).diagnostic.code, "LoneSurrogate");
			}),
		);

		it.effect("insertTable refuses an entry value, an entry key or a path segment holding one", () =>
			Effect.gen(function* () {
				for (const [path, entries] of [
					[["t"], { v: HIGH }],
					[["t"], { [`k${HIGH}`]: 1 }],
					[[`t${LOW}`], {}],
				] as const) {
					const error = yield* Effect.flip(TomlFormat.insertTable("", path, entries));
					assert.strictEqual((error as TomlFormat.TomlModificationError).diagnostic.code, "LoneSurrogate");
				}
			}),
		);
	});

	// The read side: TOML text holds scalar values only, so a source string
	// with an unpaired surrogate is refused with the same code the write side
	// uses, at the code unit's offset. No UTF-8 decode produces one, so it
	// only reaches the parser from a string built in memory.
	describe("parse", () => {
		const parseCode = (text: string): string | undefined => {
			const result = Toml.parseResult(text);
			return Result.isFailure(result) ? result.failure.diagnostics[0]?.code : undefined;
		};

		it("refuses a lone high or low surrogate in a string, a comment and a quoted key", () => {
			assert.strictEqual(parseCode(`s = "a${HIGH}b"\n`), "LoneSurrogate");
			assert.strictEqual(parseCode(`s = 'a${LOW}b'\n`), "LoneSurrogate");
			assert.strictEqual(parseCode(`s = """\n${HIGH}"""\n`), "LoneSurrogate");
			assert.strictEqual(parseCode(`# note ${LOW}\ns = 1\n`), "LoneSurrogate");
			assert.strictEqual(parseCode(`"k${HIGH}" = 1\n`), "LoneSurrogate");
			assert.strictEqual(parseCode(`s = "${LOW}${HIGH}"\n`), "LoneSurrogate");
		});

		it("accepts a well-formed surrogate pair, and it round-trips", () => {
			const text = `s = "${HIGH}${LOW}"\n`;
			assert.deepStrictEqual(Toml.parseResult(text), Result.succeed({ s: `${HIGH}${LOW}` }));
			assert.deepStrictEqual(Toml.stringifyResult({ s: `${HIGH}${LOW}` }), Result.succeed(text));
		});

		it("positions the diagnostic on the unpaired code unit, after a valid pair", () => {
			const result = Toml.parseResult(`a = "${HIGH}${LOW}"\nb = "x${HIGH}"\n`);
			assert.isTrue(Result.isFailure(result));
			if (Result.isFailure(result)) {
				const diagnostic = result.failure.diagnostics[0];
				assert.strictEqual(diagnostic?.code, "LoneSurrogate");
				assert.strictEqual(diagnostic?.offset, 15);
				assert.strictEqual(diagnostic?.length, 1);
				assert.strictEqual(diagnostic?.line, 1);
				assert.include(result.failure.message, "U+D83D");
			}
		});

		it("reports whichever of a lone surrogate and U+FFFD comes first", () => {
			assert.strictEqual(parseCode(`a = "${HIGH}"\nb = "\uFFFD"\n`), "LoneSurrogate");
			assert.strictEqual(parseCode(`a = "\uFFFD"\nb = "${HIGH}"\n`), "InvalidUtf8");
		});

		it.effect("every read entry point refuses it as a TomlParseError", () =>
			Effect.gen(function* () {
				const text = `s = "${HIGH}"\n`;
				const parsed = yield* Effect.flip(Toml.parse(text));
				assert.instanceOf(parsed, TomlParseError);
				const document = yield* Effect.flip(TomlDocument.parse(text));
				assert.strictEqual(document.diagnostics[0]?.code, "LoneSurrogate");
				const visited = yield* Effect.flip(Stream.runDrain(TomlVisitor.visit(text)));
				assert.strictEqual(visited.diagnostics[0]?.code, "LoneSurrogate");
				const decoded = yield* Effect.flip(Schema.decodeUnknownEffect(Toml.TomlFromString)(text));
				assert.strictEqual(decoded._tag, "SchemaError");
				const modified = yield* Effect.flip(TomlFormat.modify(text, ["s"], "ok"));
				assert.instanceOf(modified, TomlParseError);
				const insertion = yield* Effect.flip(TomlFormat.insertTable(text, ["t"], { k: 1 }));
				assert.instanceOf(insertion, TomlParseError);
			}),
		);

		it("format stays total: it returns no edits for a refused document", () => {
			assert.deepStrictEqual(TomlFormat.format(`s  =  "${HIGH}"\n`), []);
		});
	});
});
