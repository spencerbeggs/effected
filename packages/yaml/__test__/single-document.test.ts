// A function that reads one document fails on a stream of several, with an
// error at the second document that names the functions that read them all.
// Reading the first and dropping the rest would lose data without a word.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Result, Schema } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlLint from "../src/YamlLint.js";

const failureOf = (result: Result.Result<unknown, Yaml.YamlParseError>): Yaml.YamlParseError =>
	Result.isFailure(result) ? result.failure : assert.fail("a stream of several documents must fail");

const streams: ReadonlyArray<readonly [text: string, line: number]> = [
	["a: 1\n---\nb: 2\n", 1],
	["---\na: 1\n---\nb: 2\n---\nc: 3\n", 2],
	["a: 1\n...\nb: 2\n", 2],
	["a: 1\n---\n", 1],
	["---\n---\n", 1],
	["a: 1\r\n---\r\nb: 2\r\n", 1],
	["%YAML 1.2\n---\na: 1\n...\n%YAML 1.2\n---\nb: 2\n", 4],
];

const singles: ReadonlyArray<string> = [
	"",
	"# only a comment\n",
	"a: 1\n",
	"---\na: 1\n",
	"---\na: 1\n...\n",
	"a: 1\n...\n# after the end\n\n",
	"%YAML 1.2\n---\na: 1\n",
	"a: |\n  x\n  ---\n  y\n",
	'a: "x\n  --- y"\n',
	"\uFEFFa: 1\n",
];

describe("reading one document from a stream of several", () => {
	it("Yaml.parseResult fails at the second document and names what reads them all", () => {
		for (const [text, line] of streams) {
			const error = failureOf(Yaml.parseResult(text));
			assert.deepStrictEqual(
				error.diagnostics.map((d) => [d.code, d.line, d.character]),
				[["MultiDocumentStream", line, 0]],
				JSON.stringify(text),
			);
			assert.include(error.message, "Yaml.parseAll, Yaml.parseAllResult or Yaml.schemaAllFromString");
			assert.isTrue(Result.isSuccess(Yaml.parseAllResult(text)));
		}
	});

	it("YamlDocument.parseResult fails the same way and names its own", () => {
		for (const [text, line] of streams) {
			const error = failureOf(YamlDocument.parseResult(text));
			assert.deepStrictEqual(
				error.diagnostics.map((d) => [d.code, d.line, d.character]),
				[["MultiDocumentStream", line, 0]],
				JSON.stringify(text),
			);
			assert.include(error.message, "YamlDocument.parseAll or YamlDocument.parseAllResult");
			assert.isTrue(Result.isSuccess(YamlDocument.parseAllResult(text)));
		}
	});

	it("the message counts the documents", () => {
		assert.include(failureOf(Yaml.parseResult("a: 1\n---\nb: 2\n---\nc: 3\n")).message, "found 3");
	});

	it("reports the first document's own errors ahead of it", () => {
		const codes = failureOf(Yaml.parseResult("a: *missing\n---\nb: 2\n")).diagnostics.map((d) => d.code);
		assert.deepStrictEqual(codes, ["UndefinedAlias", "MultiDocumentStream"]);
	});

	it.effect("the effects, the string codec and the schemas fail too", () =>
		Effect.gen(function* () {
			const text = "a: 1\n---\nb: 2\n";
			assert.strictEqual((yield* Effect.flip(Yaml.parse(text))).diagnostics[0]?.code, "MultiDocumentStream");
			assert.strictEqual((yield* Effect.flip(YamlDocument.parse(text))).diagnostics[0]?.code, "MultiDocumentStream");
			const target = Schema.Struct({ a: Schema.Number });
			for (const codec of [
				Yaml.FromString,
				Yaml.schemaFromString(target),
				YamlDocument.FromString,
				YamlDocument.schemaFromString(),
			]) {
				const error = yield* Effect.flip(Schema.decodeUnknownEffect(codec as Schema.Codec<unknown, string>)(text));
				assert.include(error.message, "parseAll");
			}
			assert.include((yield* Effect.flip(Yaml.bind(target).decode(text))).message, "Yaml.parseAll");
		}),
	);

	it("a stream is equal to nothing", () => {
		const text = "a: 1\n---\nb: 2\n";
		assert.isFalse(Yaml.equals(text, "a: 1\n"));
		assert.isFalse(Yaml.equals(text, text));
		assert.isFalse(Yaml.equalsValue(text, { a: 1 }));
	});

	it("one document reads as before", () => {
		for (const text of singles) {
			assert.isTrue(Result.isSuccess(Yaml.parseResult(text)), JSON.stringify(text));
			assert.isTrue(Result.isSuccess(YamlDocument.parseResult(text)), JSON.stringify(text));
		}
	});

	it("a byte order mark ahead of the document marker adds no document", () => {
		const marked = [
			"\uFEFF---\na: 1\n",
			"\uFEFF---\r\na: 1\r\n",
			"\uFEFF\n---\na: 1\n",
			"\uFEFF# c\n---\na: 1\n",
			"# c\n\uFEFF---\na: 1\n",
			"\uFEFF%YAML 1.2\n---\na: 1\n",
		];
		for (const text of marked) {
			const why = JSON.stringify(text);
			assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(text)), { a: 1 }, why);
			assert.deepStrictEqual(Result.getOrThrow(Yaml.parseAllResult(text)), [{ a: 1 }], why);
			assert.deepStrictEqual(Result.getOrThrow(YamlDocument.parseResult(text)).errors, [], why);
			const formatted = YamlFormat.formatToString(text);
			assert.deepStrictEqual(Result.getOrThrow(Yaml.parseAllResult(formatted)), [{ a: 1 }], JSON.stringify(formatted));
		}
		const stream = "\uFEFF---\na: 1\n...\n\uFEFF---\nb: 2\n";
		assert.deepStrictEqual(Result.getOrThrow(Yaml.parseAllResult(stream)), [{ a: 1 }, { b: 2 }]);
		assert.include(failureOf(Yaml.parseResult(stream)).message, "found 2");
	});

	it("the linter and the formatter still take a stream", () => {
		const text = "a:  1\n---\nb:  2\n";
		const found = YamlLint.lint(text, YamlLint.builtins, YamlLint.defaultConfig);
		assert.isFalse(found.some((d) => d.rule === "parse-validity"));
		assert.deepStrictEqual(
			found.filter((d) => d.rule === "colon-spacing").map((d) => d.line),
			[0, 2],
		);
		assert.strictEqual(YamlFormat.formatToString(text), "a: 1\n---\nb: 2\n");
	});
});
