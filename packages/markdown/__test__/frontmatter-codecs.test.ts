// Unit coverage for the three frontmatter codec modules (P3 Task 2).
//
// Each codec is a free-standing named export over its kit peer — never a
// namespace object (the config-file tree-shaking rule). The contract is
// field-identical across the three: check the capture's `format` marker
// first (mismatch fails typed, before any parsing), then decode through the
// peer's public parse surface, wrapping its typed failure structurally.
//
// Empty-capture behavior is pinned per engine, verified by probe: yaml's
// empty document is `null`, toml's is `{}`, and JSON has no empty-document
// value so the json codec fails typed on an empty capture.

import { assert, describe, it } from "@effect/vitest";
import * as Jsonc from "@effected/jsonc/Jsonc";
import * as Toml from "@effected/toml/Toml";
import * as Yaml from "@effected/yaml/Yaml";
import { Effect, Result } from "effect";
import * as JsonFrontmatter from "../src/JsonFrontmatter.js";
import * as Markdown from "../src/Markdown.js";
import * as MarkdownFrontmatter from "../src/MarkdownFrontmatter.js";
import * as MarkdownNode from "../src/MarkdownNode.js";
import * as TomlFrontmatter from "../src/TomlFrontmatter.js";
import * as YamlFrontmatter from "../src/YamlFrontmatter.js";

const withFrontmatter = Markdown.ParseOptions.make({ frontmatter: true });

/** A hand-built capture node; the position is synthetic and irrelevant here. */
const capture = (format: MarkdownNode.FrontmatterFormat, value: string): MarkdownNode.Frontmatter =>
	MarkdownNode.Frontmatter.make({
		format,
		value,
		position: MarkdownNode.Position.make({
			start: MarkdownNode.Point.make({ line: 1, column: 1, offset: 0 }),
			end: MarkdownNode.Point.make({ line: 1, column: 1, offset: 0 }),
		}),
	});

/** The head frontmatter node of a real capture-enabled parse. */
const parsedCapture = (source: string) =>
	Effect.map(Markdown.parse(source, withFrontmatter), (root) => {
		const head = root.children[0];
		assert.isDefined(head, "expected a head node");
		assert.strictEqual(head?.type, "frontmatter");
		if (head?.type !== "frontmatter") {
			throw new TypeError("unreachable: asserted the type above");
		}
		return head;
	});

describe("FrontmatterDecodeError.diagnostics", () => {
	const decodeFailure = (
		codec: MarkdownFrontmatter.Codec,
		value: string,
	): MarkdownFrontmatter.FrontmatterDecodeError => {
		const result = codec.decodeResult(capture(codec.format, value));
		if (Result.isSuccess(result) || result.failure._tag !== "FrontmatterDecodeError") {
			return assert.fail("expected a FrontmatterDecodeError");
		}
		return result.failure;
	};

	it("answers the engine's own diagnostics for yaml and toml", () => {
		const yaml = decodeFailure(YamlFrontmatter.YamlFrontmatter, "ok: 1\na: [1\n");
		assert.instanceOf(yaml.cause, Yaml.YamlParseError);
		assert.isAbove(yaml.diagnostics.length, 0);
		assert.deepStrictEqual(
			yaml.diagnostics,
			(yaml.cause as Yaml.YamlParseError).diagnostics.map((entry) => ({ ...entry })),
		);

		const toml = decodeFailure(TomlFrontmatter.TomlFrontmatter, "ok = 1\na = \n");
		assert.instanceOf(toml.cause, Toml.TomlParseError);
		assert.isAbove(toml.diagnostics.length, 0);
		assert.deepStrictEqual(
			toml.diagnostics,
			(toml.cause as Toml.TomlParseError).diagnostics.map((entry) => ({ ...entry })),
		);
	});

	it("gives a json entry its code as the message, since the jsonc engine records none", () => {
		const json = decodeFailure(JsonFrontmatter.JsonFrontmatter, '{"a": }');
		assert.instanceOf(json.cause, Jsonc.JsoncParseError);
		const [expected] = (json.cause as Jsonc.JsoncParseError).errors;
		assert.isDefined(expected);
		assert.deepStrictEqual(json.diagnostics[0], { ...expected, message: expected?.code });
	});

	it.effect("an offset plus the node's valueStart is the offset in the file", () =>
		Effect.gen(function* () {
			const source = "---\nok: 1\na: [1\n---\n\n# Body\n";
			const node = yield* parsedCapture(source);
			const error = yield* Effect.flip(YamlFrontmatter.YamlFrontmatter.decode(node));
			if (error._tag !== "FrontmatterDecodeError") return assert.fail("expected a FrontmatterDecodeError");
			const [first] = error.diagnostics;
			assert.isDefined(first);
			const offset = first?.offset ?? Number.NaN;
			const at = (node.valueStart ?? Number.NaN) + offset;
			assert.strictEqual(source.slice(at), node.value.slice(offset) + source.slice(4 + node.value.length));
		}),
	);

	it("is empty when the cause carries no positions", () => {
		for (const cause of [new Error("boom"), "boom", undefined, { diagnostics: [{ code: "X" }, null] }]) {
			assert.deepStrictEqual(new MarkdownFrontmatter.FrontmatterDecodeError({ format: "yaml", cause }).diagnostics, []);
		}
	});
});

describe("frontmatter codecs", () => {
	describe("YamlFrontmatter", () => {
		it.effect("decodes a valid yaml capture to data", () =>
			Effect.gen(function* () {
				const data = yield* YamlFrontmatter.YamlFrontmatter.decode(
					capture("yaml", "title: Hello\ntags:\n  - a\n  - b\n"),
				);
				assert.deepStrictEqual(data, { title: "Hello", tags: ["a", "b"] });
			}),
		);

		it.effect("decodes an empty capture to null, yaml's empty document", () =>
			Effect.gen(function* () {
				const data = yield* YamlFrontmatter.YamlFrontmatter.decode(capture("yaml", ""));
				assert.isNull(data);
			}),
		);

		it.effect("fails typed on unparseable yaml, carrying the YamlParseError structurally", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(YamlFrontmatter.YamlFrontmatter.decode(capture("yaml", "a: [1\n")));
				assert.instanceOf(error, MarkdownFrontmatter.FrontmatterDecodeError);
				assert.strictEqual(error.format, "yaml");
				assert.instanceOf(error.cause, Yaml.YamlParseError);
			}),
		);

		it.effect("fails typed on a format mismatch, before any parsing", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(YamlFrontmatter.YamlFrontmatter.decode(capture("toml", "a = 1\n")));
				assert.instanceOf(error, MarkdownFrontmatter.FrontmatterFormatMismatchError);
				assert.strictEqual(error.expected, "yaml");
				assert.strictEqual(error.actual, "toml");
			}),
		);
	});

	describe("TomlFrontmatter", () => {
		it.effect("decodes a valid toml capture to data", () =>
			Effect.gen(function* () {
				const data = yield* TomlFrontmatter.TomlFrontmatter.decode(
					capture("toml", 'title = "Hello"\n\n[owner]\nname = "spencer"\n'),
				);
				assert.deepStrictEqual(data, { title: "Hello", owner: { name: "spencer" } });
			}),
		);

		it.effect("decodes an empty capture to an empty table, toml's empty document", () =>
			Effect.gen(function* () {
				const data = yield* TomlFrontmatter.TomlFrontmatter.decode(capture("toml", ""));
				assert.deepStrictEqual(data, {});
			}),
		);

		it.effect("fails typed on unparseable toml, carrying the TomlParseError structurally", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(TomlFrontmatter.TomlFrontmatter.decode(capture("toml", "a = = 1\n")));
				assert.instanceOf(error, MarkdownFrontmatter.FrontmatterDecodeError);
				assert.strictEqual(error.format, "toml");
				assert.instanceOf(error.cause, Toml.TomlParseError);
			}),
		);

		it.effect("fails typed on a format mismatch, before any parsing", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(TomlFrontmatter.TomlFrontmatter.decode(capture("json", '{"a": 1}')));
				assert.instanceOf(error, MarkdownFrontmatter.FrontmatterFormatMismatchError);
				assert.strictEqual(error.expected, "toml");
				assert.strictEqual(error.actual, "json");
			}),
		);
	});

	describe("JsonFrontmatter", () => {
		it.effect("decodes a valid json capture to data", () =>
			Effect.gen(function* () {
				const data = yield* JsonFrontmatter.JsonFrontmatter.decode(
					capture("json", '{"title": "Hello", "draft": false}'),
				);
				assert.deepStrictEqual(data, { title: "Hello", draft: false });
			}),
		);

		it.effect("decodes jsonc leniencies — comments and trailing commas — rather than failing", () =>
			Effect.gen(function* () {
				const data = yield* JsonFrontmatter.JsonFrontmatter.decode(capture("json", '{\n\t// a comment\n\t"a": 1,\n}'));
				assert.deepStrictEqual(data, { a: 1 });
			}),
		);

		it.effect("fails typed on an empty capture: JSON has no empty document", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(JsonFrontmatter.JsonFrontmatter.decode(capture("json", "")));
				assert.instanceOf(error, MarkdownFrontmatter.FrontmatterDecodeError);
				assert.strictEqual(error.format, "json");
				assert.instanceOf(error.cause, Jsonc.JsoncParseError);
			}),
		);

		it.effect("fails typed on unparseable json, carrying the JsoncParseError structurally", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(JsonFrontmatter.JsonFrontmatter.decode(capture("json", "{a: \n")));
				assert.instanceOf(error, MarkdownFrontmatter.FrontmatterDecodeError);
				assert.strictEqual(error.format, "json");
				assert.instanceOf(error.cause, Jsonc.JsoncParseError);
			}),
		);

		it.effect("fails typed on a format mismatch, before any parsing", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(JsonFrontmatter.JsonFrontmatter.decode(capture("yaml", "a: 1\n")));
				assert.instanceOf(error, MarkdownFrontmatter.FrontmatterFormatMismatchError);
				assert.strictEqual(error.expected, "json");
				assert.strictEqual(error.actual, "yaml");
			}),
		);
	});

	describe("end to end over Markdown.parse", () => {
		it.effect("yaml: parse with capture, decode the captured node", () =>
			Effect.gen(function* () {
				const node = yield* parsedCapture("---\ntitle: Hello\n---\n\n# Body\n");
				const data = yield* YamlFrontmatter.YamlFrontmatter.decode(node);
				assert.deepStrictEqual(data, { title: "Hello" });
			}),
		);

		it.effect("toml: parse with capture, decode the captured node", () =>
			Effect.gen(function* () {
				const node = yield* parsedCapture('+++\ntitle = "Hello"\n+++\n\n# Body\n');
				const data = yield* TomlFrontmatter.TomlFrontmatter.decode(node);
				assert.deepStrictEqual(data, { title: "Hello" });
			}),
		);

		it.effect("json: parse with capture, decode the captured node", () =>
			Effect.gen(function* () {
				const node = yield* parsedCapture('---json\n{"title": "Hello"}\n---\n\n# Body\n');
				const data = yield* JsonFrontmatter.JsonFrontmatter.decode(node);
				assert.deepStrictEqual(data, { title: "Hello" });
			}),
		);
	});

	describe("contract shape", () => {
		it("the three codecs carry field-identical contract shapes", () => {
			const codecs: ReadonlyArray<MarkdownFrontmatter.Codec> = [
				YamlFrontmatter.YamlFrontmatter,
				TomlFrontmatter.TomlFrontmatter,
				JsonFrontmatter.JsonFrontmatter,
			];
			for (const codec of codecs) {
				assert.deepStrictEqual(Object.keys(codec).sort(), [
					"decode",
					"decodeResult",
					"encode",
					"encodeResult",
					"format",
				]);
				assert.isFunction(codec.decode);
				assert.isFunction(codec.encode);
				assert.isFunction(codec.decodeResult);
				assert.isFunction(codec.encodeResult);
			}
			assert.deepStrictEqual(
				codecs.map((codec) => codec.format),
				["yaml", "toml", "json"],
			);
		});
	});

	// #1590 / #1697: the synchronous Result forms, and the Effect forms agreeing with them.
	describe("Result forms", () => {
		const cases: ReadonlyArray<{
			readonly codec: MarkdownFrontmatter.Codec;
			readonly valid: string;
			readonly data: unknown;
			readonly invalid: string;
			readonly other: MarkdownNode.FrontmatterFormat;
			readonly unencodable: unknown;
			readonly parseError: new (...args: never) => unknown;
		}> = [
			{
				codec: YamlFrontmatter.YamlFrontmatter,
				valid: "title: Hello\n",
				data: { title: "Hello" },
				invalid: "a: [1\n",
				other: "toml",
				unencodable: Symbol("s"),
				parseError: Yaml.YamlParseError,
			},
			{
				codec: TomlFrontmatter.TomlFrontmatter,
				valid: 'title = "Hello"\n',
				data: { title: "Hello" },
				invalid: "a = \n",
				other: "json",
				unencodable: { nope: null },
				parseError: Toml.TomlParseError,
			},
			{
				codec: JsonFrontmatter.JsonFrontmatter,
				valid: '{ "title": "Hello" }',
				data: { title: "Hello" },
				invalid: "{ bad",
				other: "yaml",
				unencodable: 10n,
				parseError: Jsonc.JsoncParseError,
			},
		];

		for (const { codec, valid, data, invalid, other, unencodable, parseError } of cases) {
			it(`${codec.format}: decodeResult succeeds with the data, synchronously`, () => {
				const result = codec.decodeResult(capture(codec.format, valid));
				assert.isTrue(Result.isSuccess(result));
				if (Result.isSuccess(result)) assert.deepStrictEqual(result.success, data);
			});

			it(`${codec.format}: decodeResult fails typed on unparseable content and on a format mismatch`, () => {
				const bad = codec.decodeResult(capture(codec.format, invalid));
				assert.isTrue(Result.isFailure(bad));
				if (Result.isFailure(bad)) {
					assert.instanceOf(bad.failure, MarkdownFrontmatter.FrontmatterDecodeError);
					if (bad.failure._tag === "FrontmatterDecodeError") assert.instanceOf(bad.failure.cause, parseError);
				}
				const mismatch = codec.decodeResult(capture(other, valid));
				assert.isTrue(Result.isFailure(mismatch));
				if (Result.isFailure(mismatch))
					assert.instanceOf(mismatch.failure, MarkdownFrontmatter.FrontmatterFormatMismatchError);
			});

			it(`${codec.format}: encodeResult round-trips through decodeResult, and fails typed on an unencodable value`, () => {
				const body = codec.encodeResult(data);
				assert.isTrue(Result.isSuccess(body));
				if (Result.isSuccess(body)) {
					assert.deepStrictEqual(codec.decodeResult(capture(codec.format, body.success)), Result.succeed(data));
				}
				const bad = codec.encodeResult(unencodable);
				assert.isTrue(Result.isFailure(bad));
				if (Result.isFailure(bad)) assert.instanceOf(bad.failure, MarkdownFrontmatter.FrontmatterEncodeError);
			});

			it.effect(`${codec.format}: decode and encode answer exactly what the Result forms answer`, () =>
				Effect.gen(function* () {
					for (const node of [capture(codec.format, valid), capture(codec.format, invalid), capture(other, valid)]) {
						assert.deepStrictEqual(yield* Effect.result(codec.decode(node)), codec.decodeResult(node));
					}
					for (const value of [data, unencodable]) {
						assert.deepStrictEqual(yield* Effect.result(codec.encode(value)), codec.encodeResult(value));
					}
				}),
			);
		}
	});
});
