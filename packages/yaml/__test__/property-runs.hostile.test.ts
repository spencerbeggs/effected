// @module-tag hostile
// How a parse grows with a run of anchors or tags on one line. Each property looks ahead on its line for what it
// belongs to, so a look that crosses the whole run makes the parse quadratic. `explicit-key-compact.test.ts` holds
// what those looks answer.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";

const RUNS: ReadonlyArray<readonly [string, (count: number) => string]> = [
	["anchors before a scalar", (count) => `${"&x ".repeat(count)}a\n`],
	["anchors before a key, under another entry", (count) => `k: v\n${"&x ".repeat(count)}a: 1\n`],
	["anchors before a key, under an empty entry", (count) => `k:\n${"&x ".repeat(count)}a: 1\n`],
	["tags in a sequence entry", (count) => `- ${"!!t ".repeat(count)}a\n`],
];

describe("a run of properties", () => {
	for (const [name, build] of RUNS) {
		it(`parses in linear time: ${name}`, () => {
			// A node has one anchor and one tag, so a run is refused, and read to its end for that.
			assert.isTrue(Result.isSuccess(Yaml.parseResult(build(1))));
			assert.isTrue(Result.isFailure(Yaml.parseResult(build(2))));
			Growth.assertOrder(
				(count) => {
					const text = build(count);
					return () => Yaml.parseResult(text);
				},
				{ from: 2000, order: 1 },
			);
		});
	}
});
