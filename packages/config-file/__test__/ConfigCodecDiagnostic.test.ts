// ConfigCodecError.diagnostic and the positioned message: a parse failure names
// where and why it failed, read from the format package's own diagnostics.

import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import * as LineIndex from "@effected/source/LineIndex";
import type { FileSystem } from "effect";
import { Effect, Layer, Option, Path, Schema } from "effect";
import { ConfigCodecError } from "../src/ConfigCodec.js";
import { ConfigFile } from "../src/ConfigFile.js";
import { EncryptedCodec, EncryptedCodecKey } from "../src/EncryptedCodec.js";
import { JsonCodec } from "../src/JsonCodec.js";
import { JsoncCodec } from "../src/JsoncCodec.js";
import { TomlCodec } from "../src/TomlCodec.js";
import { YamlCodec } from "../src/YamlCodec.js";

const platform = (files: Record<string, string>): Layer.Layer<FileSystem.FileSystem | Path.Path> =>
	Layer.mergeAll(MemoryFileSystem.layerWith(files), Path.layer);

const codecError = (fields: { readonly operation: "parse" | "stringify"; readonly cause: unknown }) =>
	ConfigCodecError.make({ codec: "custom", ...fields });

describe("ConfigCodecError.diagnostic", () => {
	it.effect("reads the first TOML diagnostic, its reason and its range", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(TomlCodec.parse("a = 1\nb = \n"));
			assert.deepStrictEqual(
				error.diagnostic,
				Option.some({
					code: "ExpectedValue",
					message: "expected a value",
					offset: 10,
					length: 1,
					line: 1,
					character: 4,
				}),
			);
			assert.strictEqual(error.message, "toml parse failed: ExpectedValue at 2:5");
		}),
	);

	it.effect("reads the first YAML diagnostic", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(YamlCodec.parse("a: [1\n"));
			const diagnostic = Option.getOrThrow(error.diagnostic);
			assert.strictEqual(diagnostic.code, "MalformedFlowCollection");
			assert.strictEqual(diagnostic.message, "Unclosed flow sequence (missing `]`)");
			assert.deepStrictEqual([diagnostic.offset, diagnostic.line, diagnostic.character], [3, 0, 3]);
			assert.strictEqual(error.message, "yaml parse failed: MalformedFlowCollection at 1:4");
		}),
	);

	it.effect("reads the first JSONC error, its code standing in for the message it lacks", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(JsoncCodec.parse('{"a": }'));
			assert.deepStrictEqual(
				error.diagnostic,
				Option.some({
					code: "ValueExpected",
					message: "ValueExpected",
					offset: 6,
					length: 1,
					line: 0,
					character: 6,
				}),
			);
			assert.strictEqual(error.message, "jsonc parse failed: ValueExpected at 1:7");
		}),
	);

	it.effect("has none for the JSON codec, whose engine reports no position", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(JsonCodec.parse("{ not json"));
			assert.isTrue(Option.isNone(error.diagnostic));
			assert.strictEqual(error.message, "json parse failed");
		}),
	);

	it("has none for a stringify failure, even one carrying diagnostics", () => {
		const cause = { diagnostics: [{ code: "X", message: "m", offset: 0, length: 0, line: 0, character: 0 }] };
		const error = codecError({ operation: "stringify", cause });
		assert.isTrue(Option.isNone(error.diagnostic));
		assert.strictEqual(error.message, "custom stringify failed");
		assert.isTrue(Option.isSome(codecError({ operation: "parse", cause }).diagnostic));
	});

	it("rejects an entry whose position is not a non-negative integer", () => {
		const base = { code: "X", message: "m", offset: 1, length: 1, line: 0, character: 1 };
		for (const [key, bad] of [
			["offset", -1],
			["length", 1.5],
			["line", Number.NaN],
			["character", "1"],
			["code", 7],
		] as const) {
			const error = codecError({ operation: "parse", cause: { diagnostics: [{ ...base, [key]: bad }] } });
			assert.isTrue(Option.isNone(error.diagnostic), key);
			assert.strictEqual(error.message, "custom parse failed", key);
		}
		assert.isTrue(Option.isSome(codecError({ operation: "parse", cause: { diagnostics: [base] } }).diagnostic));
	});

	it("has none for a cause that is not a record or carries no entry", () => {
		for (const cause of [undefined, null, "toml parse failed", { diagnostics: [] }, { errors: "x" }]) {
			assert.isTrue(Option.isNone(codecError({ operation: "parse", cause }).diagnostic), String(cause));
		}
	});

	it.effect("never quotes the diagnostic's own text, which can carry the input", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(TomlCodec.parse("token = hunter2secret\n"));
			assert.include(Option.getOrThrow(error.diagnostic).message, "hunter2secret");
			assert.notInclude(error.message, "hunter2secret");
			assert.strictEqual(error.message, "toml parse failed: InvalidValue at 1:9");
		}),
	);

	it.effect("is a range over the parsed text that LineIndex turns into an LSP range", () =>
		Effect.gen(function* () {
			const text = "a = 1\r\nb = \r\n";
			const error = yield* Effect.flip(TomlCodec.parse(text));
			const diagnostic = Option.getOrThrow(error.diagnostic);
			const index = LineIndex.make(text);
			const span = index.spanOf(diagnostic);
			assert.deepStrictEqual(span.start, { line: diagnostic.line, character: diagnostic.character });
			// the one character the parser reports sits on the "\r" of a "\r\n": the span clamps to zero width,
			// and the round trip through rangeOf says so
			assert.strictEqual(text[diagnostic.offset], "\r");
			assert.deepStrictEqual(index.rangeOf(span), { offset: diagnostic.offset, length: 0 });
		}),
	);

	it.effect("survives the pipeline attaching a path", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				ConfigFile.read("/repo/app.toml", { schema: Schema.Struct({ a: Schema.Number }), codec: TomlCodec }),
			);
			assert.instanceOf(error, ConfigCodecError);
			if (!(error instanceof ConfigCodecError)) return;
			assert.strictEqual(error.path, "/repo/app.toml");
			assert.strictEqual(Option.getOrThrow(error.diagnostic).code, "ExpectedValue");
			assert.strictEqual(error.message, "toml parse failed: ExpectedValue at 1:5");
		}).pipe(Effect.provide(platform({ "/repo/app.toml": "a = \n" }))),
	);

	it.effect("under an encrypted codec, is a position in the decrypted plaintext", () =>
		Effect.gen(function* () {
			const key = EncryptedCodecKey.fromPassphrase("pass", new Uint8Array(16));
			const codec = EncryptedCodec(TomlCodec, key);
			// a well-formed envelope over malformed TOML: build one by encrypting through a codec that passes text through
			const raw = EncryptedCodec(
				{ name: "raw", parse: Effect.succeed, stringify: (v) => Effect.succeed(String(v)) },
				key,
			);
			const bad = yield* raw.stringify("a = 1\nb = \n");
			const error = yield* Effect.flip(codec.parse(bad));
			assert.instanceOf(error, ConfigCodecError);
			if (!(error instanceof ConfigCodecError)) return;
			assert.deepStrictEqual(
				Option.map(error.diagnostic, (d) => [d.offset, d.line, d.character]),
				Option.some([10, 1, 4]),
			);
		}),
	);
});
