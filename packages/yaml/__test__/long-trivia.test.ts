// A run of blank and comment lines is text a document may hold any amount of:
// it reads as one blank line does. `long-trivia.hostile.test.ts` holds how the
// work grows.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import { PLACES, RUNS } from "./support/long-trivia.js";

const LINES = 200_000;

// The run must be past the length the old reader overflowed at, so each test
// reads megabytes of text: a slow runner needs more than the default limit.
const TIMEOUT = 60_000;

describe("a long run of blank and comment lines", () => {
	const check = (text: string, expected: unknown, shown: string): void => {
		assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(text)), expected, shown);
		assert.deepStrictEqual(Result.getOrThrow(YamlDocument.parseResult(text)).toValue(), expected, shown);
	};

	it("reads as one blank line does, wherever a run of blank lines stands", { timeout: TIMEOUT }, () => {
		for (const [place, put] of PLACES) {
			check(put("\n".repeat(LINES)), Result.getOrThrow(Yaml.parseResult(put("\n"))), place);
		}
	});

	it("reads as one blank line does, whatever the lines hold", { timeout: TIMEOUT }, () => {
		for (const [run, build] of RUNS) {
			const lines = build(LINES);
			check(`${lines}a: 1\n${lines}b: 2\n${lines}`, { a: 1, b: 2 }, run);
		}
	});

	it("reads between the documents of a stream", { timeout: TIMEOUT }, () => {
		const lines = "\n".repeat(LINES);
		const read = Yaml.parseAllResult(`${lines}---\n${lines}a: 1\n${lines}---\n${lines}b: 2\n${lines}...\n${lines}`);
		assert.deepStrictEqual(Result.getOrThrow(read), [{ a: 1 }, { b: 2 }]);
	});
});
