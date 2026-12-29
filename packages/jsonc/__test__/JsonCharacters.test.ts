// Which characters JSON takes where, over every UTF-16 code unit but the
// surrogates, with the platform's `JSON.parse` as the authority.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Result, Stream } from "effect";
import * as Jsonc from "../src/Jsonc.js";
import * as JsoncEdit from "../src/JsoncEdit.js";
import * as JsoncFormat from "../src/JsoncFormat.js";
import * as JsoncVisitor from "../src/JsoncVisitor.js";

/** The code units, in hex, for which `differs` is true. */
const sweep = (differs: (character: string) => boolean): ReadonlyArray<string> => {
	const found: Array<string> = [];
	for (let code = 0; code <= 0xffff; code++) {
		if (code >= 0xd800 && code <= 0xdfff) continue;
		if (differs(String.fromCharCode(code))) found.push(code.toString(16).padStart(4, "0"));
	}
	return found;
};

/** What `JSON.parse` answers, as text, or `"refused"`. */
const native = (text: string): string => {
	try {
		return JSON.stringify(JSON.parse(text));
	} catch {
		return "refused";
	}
};

const noTrailingComma = Jsonc.ParseOptions.make({ allowTrailingComma: false });

/** What `Jsonc.parseResult` answers without trailing commas, as text, or `"refused"`. */
const kit = (text: string): string =>
	Result.match(Jsonc.parseResult(text, noTrailingComma), {
		onFailure: () => "refused",
		onSuccess: (value) => JSON.stringify(value),
	});

/** Each error of a refused parse, as `[code, offset, length, line, character]`. */
const errors = (text: string, options?: Jsonc.ParseOptions) => {
	const result = Jsonc.parseResult(text, options);
	return Result.isSuccess(result)
		? []
		: result.failure.errors.map((e) => [e.code, e.offset, e.length, e.line, e.character]);
};

describe("a character inside a string", () => {
	it("reads as JSON.parse reads it, whatever the character", () => {
		const text = (character: string) => `{"a":"x${character}y","b":1}`;
		assert.deepStrictEqual(
			sweep((character) => kit(text(character)) !== native(text(character))),
			[],
		);
	});

	for (const [name, separator] of [
		["U+2028", "\u2028"],
		["U+2029", "\u2029"],
	] as const) {
		it(`${name} in a value and in a key survives a write and a read`, () => {
			const value = { [`k${separator}`]: `${separator}x${separator}\n${separator}` };
			const text = Result.getOrThrow(Jsonc.stringifyResult(value));
			assert.isTrue(text.includes(separator), "the writer leaves the character unescaped");
			assert.deepStrictEqual(Result.getOrThrow(Jsonc.parseResult(text)), value);
		});

		it(`${name} is inside the string's node, whose span covers both quotes`, () => {
			const text = `["x${separator}y", 1]`;
			const root = Option.getOrThrow(Result.getOrThrow(Jsonc.parseTreeResult(text)));
			const [first, second] = root.children ?? [];
			assert.deepStrictEqual([first?.value, first?.offset, first?.length], [`x${separator}y`, 1, 5]);
			assert.deepStrictEqual([second?.value, second?.offset], [1, 8]);
		});

		it(`${name} in a string still counts as a line break for the position of a later error`, () => {
			const result = Jsonc.parseResult(`{"a":"x${separator}y","b":?}`);
			if (Result.isSuccess(result)) return assert.fail("expected a parse failure");
			const [error] = result.failure.errors;
			assert.deepStrictEqual(
				[error?.code, error?.offset, error?.line, error?.character],
				["InvalidCharacter", 15, 1, 7],
			);
		});
	}

	it("a carriage return or a line feed still ends an unterminated string", () => {
		for (const lineEnd of ["\n", "\r"]) {
			const result = Jsonc.parseResult(`{"a":"x${lineEnd}y"}`);
			if (Result.isSuccess(result)) return assert.fail("expected a parse failure");
			assert.deepStrictEqual(
				[result.failure.errors[0]?.code, result.failure.errors[0]?.length],
				["UnexpectedEndOfString", 2],
			);
		}
	});
});

describe("a character between two tokens", () => {
	const places: ReadonlyArray<readonly [string, (character: string) => string]> = [
		["after an opening brace", (c) => `{${c}"a":1}`],
		["before a colon", (c) => `{"a"${c}:1}`],
		["after a colon", (c) => `{"a":${c}1}`],
		["before a comma", (c) => `["a"${c},1]`],
		["after a comma", (c) => `[1,${c}2]`],
		["before a closing bracket", (c) => `["a"${c}]`],
		["after the document", (c) => `["a"]${c}`],
	];
	for (const [place, text] of places) {
		it(`is taken where JSON.parse takes it: ${place}`, () => {
			assert.deepStrictEqual(
				sweep((character) => kit(text(character)) !== native(text(character))),
				[],
			);
		});
	}

	it("before the document, the byte order mark is the one character taken beyond JSON.parse", () => {
		assert.deepStrictEqual(
			sweep((character) => kit(`${character}["a"]`) !== native(`${character}["a"]`)),
			["feff"],
		);
	});

	for (const [name, character] of [
		["a vertical tab", "\v"],
		["a form feed", "\f"],
		["a no-break space", "\u00a0"],
		["U+2028", "\u2028"],
		["U+2029", "\u2029"],
		["a byte order mark", "\ufeff"],
	] as const) {
		it(`${name} is one InvalidCharacter error at its own position, from every reader`, () => {
			const text = `{\n "a":${character}1}`;
			const expected = [["InvalidCharacter", 7, 1, 1, 5]];
			assert.deepStrictEqual(errors(text), expected);

			const tree = Jsonc.parseTreeResult(text);
			if (Result.isSuccess(tree)) return assert.fail("expected a parse failure");
			assert.deepStrictEqual(
				tree.failure.errors.map((e) => [e.code, e.offset, e.length, e.line, e.character]),
				expected,
			);

			assert.isFalse(Jsonc.equals(text, text));
			assert.isFalse(Jsonc.equalsValue(text, { a: 1 }));

			const events = Effect.runSync(
				JsoncVisitor.visit(text).pipe(Stream.filter(JsoncVisitor.Event.$is("Error")), Stream.runCollect),
			);
			assert.deepStrictEqual(
				[...events].map((e) => [e.code, e.offset, e.length]),
				[["InvalidCharacter", 7, 1]],
			);
		});

		it(`an edit to text holding ${name} between tokens still lands on the value`, () => {
			const text = `{"a":${character}1}`;
			const edits = Result.getOrThrow(JsoncFormat.modifyResult(text, ["a"], 2));
			assert.strictEqual(JsoncEdit.applyAll(text, edits), `{"a":${character}2}`);
		});
	}

	it("a run of such characters is one error covering the run", () => {
		assert.deepStrictEqual(errors("[1, \u00a0\u00a0\u2028\v 2]"), [["InvalidCharacter", 4, 4, 0, 4]]);
	});

	it("they are ordinary text inside a comment", () => {
		assert.deepStrictEqual(errors("/* \v\f\u00a0\u2028\u2029\ufeff */[1] // \v\f\u00a0\ufeff\n"), []);
	});

	it("a line comment ends at U+2028 or U+2029, which is then refused", () => {
		assert.deepStrictEqual(errors("// c\u2028[1]"), [["InvalidCharacter", 4, 1, 0, 4]]);
		assert.deepStrictEqual(errors("// c\u2029[1]"), [["InvalidCharacter", 4, 1, 0, 4]]);
	});

	it("text holding only such a character is not empty content", () => {
		const allowEmpty = Jsonc.ParseOptions.make({ allowEmptyContent: true });
		assert.deepStrictEqual(errors("\u00a0", allowEmpty), [["InvalidCharacter", 0, 1, 0, 0]]);
		assert.deepStrictEqual(errors(" \t\r\n", allowEmpty), []);
	});
});

describe("a leading byte order mark", () => {
	it("is taken once, with white space or a comment after it", () => {
		for (const text of ["\ufeff[1]", "\ufeff \n[1]", "\ufeff// c\n[1]"]) {
			assert.deepStrictEqual(Result.getOrThrow(Jsonc.parseResult(text)), [1]);
		}
		assert.deepStrictEqual(errors("\ufeff", Jsonc.ParseOptions.make({ allowEmptyContent: true })), []);
	});

	it("a second one is refused where it stands", () => {
		assert.deepStrictEqual(errors("\ufeff\ufeff[1]"), [["InvalidCharacter", 1, 1, 0, 1]]);
		assert.deepStrictEqual(errors("\ufeff \ufeff[1]"), [["InvalidCharacter", 2, 1, 0, 2]]);
		assert.deepStrictEqual(errors(" \ufeff[1]"), [["InvalidCharacter", 1, 1, 0, 1]]);
	});
});
