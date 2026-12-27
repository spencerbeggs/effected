import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Jsonc, JsoncEdit, JsoncFormatter, JsoncFormattingOptions, JsoncRange } from "../src/index.js";

describe("JsoncFormatter", () => {
	describe("range restriction", () => {
		it("the final-newline edit respects a range that excludes the document end", () => {
			const text = '{"a":1}';
			const options = JsoncFormattingOptions.make({ insertFinalNewline: true });
			const range = JsoncRange.make({ offset: 0, length: 3 });
			const edits = JsoncFormatter.format(text, range, options);
			assert.isFalse(edits.some((e) => e.content === "\n" && e.offset >= text.length - 1));
		});

		it("the final-newline edit is produced when the range covers the document end", () => {
			const text = '{"a":1}';
			const options = JsoncFormattingOptions.make({ insertFinalNewline: true });
			const range = JsoncRange.make({ offset: 0, length: text.length });
			const out = JsoncFormatter.formatToString(text, range, options);
			assert.isTrue(out.endsWith("\n"));
		});
	});

	describe("format / formatToString", () => {
		it("reflows a compact object with default options", () => {
			assert.strictEqual(JsoncFormatter.formatToString('{"a":1,"b":2}'), '{\n  "a": 1,\n  "b": 2\n}');
		});

		it("honors tabSize and tabs", () => {
			const options = JsoncFormattingOptions.make({ insertSpaces: false });
			assert.strictEqual(JsoncFormatter.formatToString('{"a":1}', undefined, options), '{\n\t"a": 1\n}');
		});

		it("preserves comments while reformatting", () => {
			const out = JsoncFormatter.formatToString('{"a":1 // note\n}');
			assert.include(out, "// note");
			assert.include(out, '"a": 1');
		});

		it("format returns edits only within a range", () => {
			const text = '{"a":1,"b":2}';
			const range = JsoncRange.make({ offset: 0, length: 4 });
			const edits = JsoncFormatter.format(text, range);
			assert.isTrue(edits.every((e) => e.offset + e.length <= 4));
		});

		it("appends a final newline when requested", () => {
			const out = JsoncFormatter.formatToString(
				'{"a":1}',
				undefined,
				JsoncFormattingOptions.make({ insertFinalNewline: true }),
			);
			assert.isTrue(out.endsWith("\n"));
		});

		it("computes edits as JsoncEdit instances", () => {
			const edits = JsoncFormatter.format('{"a":1}');
			assert.isTrue(edits.every((e) => e instanceof JsoncEdit));
		});
	});

	describe("line endings", () => {
		it("formats a CRLF document with CRLF", () => {
			assert.strictEqual(JsoncFormatter.formatToString('{"a":1,\r\n"b":2}\r\n'), '{\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n');
		});

		it("keeps a mark before a CRLF document", () => {
			assert.strictEqual(JsoncFormatter.formatToString('\uFEFF{"a":1}\r\n'), '\uFEFF{\r\n  "a": 1\r\n}\r\n');
		});

		it("an explicit eol wins", () => {
			const out = JsoncFormatter.formatToString('{"a":1}\r\n', undefined, JsoncFormattingOptions.make({ eol: "\n" }));
			assert.strictEqual(out, '{\n  "a": 1\n}\r\n');
		});

		it("formats a CR document with bare CR only", () => {
			assert.strictEqual(JsoncFormatter.formatToString('{"a":1,\r"b":2}\r'), '{\r  "a": 1,\r  "b": 2\r}\r');
		});

		it("appends the document's ending as the final newline", () => {
			assert.strictEqual(
				JsoncFormatter.formatToString(
					'{"a":1,\r\n"b":2}',
					undefined,
					JsoncFormattingOptions.make({ insertFinalNewline: true }),
				),
				'{\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n',
			);
		});

		it("takes the whole document's ending under a range", () => {
			const text = '{"a":{"b":1},\r\n"c":2}\r\n';
			// `{"b":1}` holds no break of its own.
			const range = JsoncRange.make({ offset: text.indexOf('{"b"'), length: '{"b":1}'.length });
			assert.strictEqual(JsoncFormatter.formatToString(text, range), '{"a": {\r\n    "b": 1\r\n  },\r\n"c":2}\r\n');
		});
	});

	describe("a bare CR is a line break", () => {
		it.effect("keeps a block comment out of the line comment before it", () =>
			Effect.gen(function* () {
				const out = JsoncFormatter.formatToString('{\r  // a\r  /* b\r     c */\r  "k": 1\r}');
				assert.strictEqual(out, '{\r  // a\r  /* b\r     c */\r  "k": 1\r}');
				assert.deepStrictEqual(yield* Jsonc.parse(out), { k: 1 });
			}),
		);

		it("keeps the line comment after a value on separate lines", () => {
			assert.strictEqual(
				JsoncFormatter.formatToString('{\r  "k": 1\r  // a\r  // b\r}'),
				'{\r  "k": 1\r  // a\r  // b\r}',
			);
		});

		it.effect("keeps a multi-line block comment after a trailing line comment parseable", () =>
			Effect.gen(function* () {
				const out = JsoncFormatter.formatToString('{"a":1 // one\r/* two\rthree */\r}');
				assert.strictEqual(out, '{\r  "a": 1 // one\r  /* two\rthree */\r}');
				assert.deepStrictEqual(yield* Jsonc.parse(out), { a: 1 });
			}),
		);

		it("keeps a blank line between members under keepLines", () => {
			const text = '{\r  "a": 1,\r\r  "b": 2\r}';
			assert.strictEqual(JsoncFormatter.formatToString(text, undefined, { keepLines: true }), text);
		});

		const documents = {
			CR: '{\r"a":1, // x\r/* y */\r"b":2\r}',
			CRLF: '{\r\n"a":1, // x\r\n/* y */\r\n"b":2\r\n}',
			"mixed, CR the most common": '{\r"a":1\r// x\n// y\r,\r"b":2\r}',
		};

		for (const [name, text] of Object.entries(documents)) {
			it(`formatting twice is formatting once: ${name}`, () => {
				const once = JsoncFormatter.formatToString(text);
				assert.strictEqual(JsoncFormatter.formatToString(once), once);
			});
		}

		it("ends a CRLF document with exactly one CRLF when it ends in a lone LF", () => {
			assert.strictEqual(
				JsoncFormatter.formatToString('{\r\n  "a": 1,\r\n  "b": 2\r\n}\n', undefined, { insertFinalNewline: true }),
				'{\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n',
			);
		});
	});

	describe("the Unicode separators end a line, as the scanner reads them", () => {
		for (const [name, separator] of [
			["U+2028", "\u2028"],
			["U+2029", "\u2029"],
		] as const) {
			const text = `{"a":1, // x${separator}/* y${separator}z */${separator}"b":2}`;

			it.effect(`keeps a block comment out of the line comment before ${name}`, () =>
				Effect.gen(function* () {
					const out = JsoncFormatter.formatToString(text);
					assert.strictEqual(out, `{\n  "a": 1,\n  // x\n  /* y${separator}z */\n  "b": 2\n}`);
					assert.deepStrictEqual(yield* Jsonc.parse(out), { a: 1, b: 2 });
				}),
			);

			it(`formatting twice is formatting once: ${name}`, () => {
				const once = JsoncFormatter.formatToString(text);
				assert.strictEqual(JsoncFormatter.formatToString(once), once);
			});

			it(`keeps a gap whose only break is ${name} under keepLines`, () => {
				assert.strictEqual(
					JsoncFormatter.formatToString(`{"a":1,${separator}"b":2}`, undefined, { keepLines: true }),
					`{\n  "a": 1,${separator}"b": 2\n}`,
				);
			});
		}
	});

	describe("options", () => {
		it("accepts a plain object literal", () => {
			assert.strictEqual(
				JsoncFormatter.formatToString('{"a":1}', undefined, { insertSpaces: false, eol: "\r\n" }),
				'{\r\n\t"a": 1\r\n}',
			);
		});
	});

	describe("idempotence (property)", () => {
		const Sample = Schema.Struct({
			name: Schema.String,
			count: Schema.Int,
			nested: Schema.Struct({ flag: Schema.Boolean }),
			items: Schema.Array(Schema.Int),
		});

		it.effect.prop("formatting a formatted document is a no-op", [Sample], ([value]) =>
			Effect.sync(() => {
				const once = JsoncFormatter.formatToString(JSON.stringify(value));
				const twice = JsoncFormatter.formatToString(once);
				assert.strictEqual(twice, once);
			}),
		);
	});
});
