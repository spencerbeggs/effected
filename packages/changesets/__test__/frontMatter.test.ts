// The linear fence matcher held to the pattern it replaces: @changesets/parse's
// own mdRegex, over the corpus and generated inputs built from the characters
// the pattern turns on.

import { assert, describe, it } from "@effect/vitest";
import { matchFences } from "../src/internal/frontMatter.js";
import { frontMatterCorpus } from "./support/frontMatterCorpus.js";

/** `@changesets/parse` 1.1's `mdRegex`, with its `[^]` written `[\s\S]` (the same class). */
const mdRegex = /\s*---([\s\S]*?)\r?\n\s*---(\s*(?:\n|$)[\s\S]*)/;

const viaRegex = (source: string) => {
	const match = mdRegex.exec(source);
	if (match === null) return undefined;
	return { open: match.index + match[0].indexOf("---"), block: match[1], rest: match[2] };
};

/** Every string over `alphabet` of each length up to `max`. */
function* strings(alphabet: ReadonlyArray<string>, max: number): Generator<string> {
	let layer = [""];
	for (let length = 0; length <= max; length++) {
		yield* layer;
		layer = layer.flatMap((prefix) => alphabet.map((c) => prefix + c));
	}
}

describe("matchFences against mdRegex", () => {
	it("agrees on every corpus input", () => {
		for (const [label, text] of frontMatterCorpus) assert.deepStrictEqual(matchFences(text), viaRegex(text), label);
	});

	it("agrees on every short string over the characters the pattern turns on", () => {
		// "---" as one token keeps the space small enough to cover exhaustively.
		const alphabet = ["---", "-", "\n", "\r", " ", "﻿", "a"];
		let matched = 0;
		let total = 0;
		for (const text of strings(alphabet, 6)) {
			total++;
			const expected = viaRegex(text);
			if (expected !== undefined) matched++;
			assert.deepStrictEqual(matchFences(text), expected, JSON.stringify(text));
		}
		// Both verdicts are reached, so the agreement is not vacuous.
		assert.isAbove(matched, 1000);
		assert.isBelow(matched, total);
	});
});
