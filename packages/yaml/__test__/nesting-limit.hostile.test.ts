// @module-tag hostile
// How the refusal of a document past the nesting limit grows with its depth: the
// text is scanned once, and nothing is built or reported for the levels past the
// limit. `nesting-limit.test.ts` holds what the refusal says.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Result } from "effect";
import { Yaml } from "../src/index.js";

const SHAPES: ReadonlyArray<readonly [string, (depth: number) => string]> = [
	["flow sequences", (depth) => "[".repeat(depth) + "]".repeat(depth)],
	["flow sequences never closed", (depth) => "[".repeat(depth)],
	["flow mappings", (depth) => `${"{a: ".repeat(depth)}1${"}".repeat(depth)}`],
	["block sequences", (depth) => `${"- ".repeat(depth)}a\n`],
	["explicit keys", (depth) => `${"? ".repeat(depth)}a\n`],
];

/** The number of errors a text is refused with. */
const errors = (text: string): number => {
	const read = Yaml.parseResult(text);
	return Result.isFailure(read) ? read.failure.diagnostics.length : 0;
};

describe("a document past the nesting limit", () => {
	for (const [name, build] of SHAPES) {
		it(`is refused in linear time, with one error: ${name}`, () => {
			for (const depth of [257, 1000, 100_000]) assert.strictEqual(errors(build(depth)), 1, `at ${depth} levels`);
			Growth.assertOrder(
				(depth) => {
					const text = build(depth);
					return () => errors(text);
				},
				{ from: 10_000, order: 1, label: name },
			);
		});
	}
});
