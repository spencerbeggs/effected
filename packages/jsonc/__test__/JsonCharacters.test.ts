// Which characters JSON takes where, over every UTF-16 code unit but the
// surrogates, with the platform's `JSON.parse` as the authority.

import { assert, describe, it } from "@effect/vitest";
import { Option, Result } from "effect";
import { Jsonc } from "../src/index.js";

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

/** What `Jsonc.parseResult` answers, as text, or `"refused"`. */
const kit = (text: string): string =>
	Result.match(Jsonc.parseResult(text), { onFailure: () => "refused", onSuccess: (value) => JSON.stringify(value) });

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
