// @module-tag property
import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Option, Schema } from "effect";
import type { LspPositionIndex } from "../src/index.js";
import { LspEdit } from "../src/index.js";
import { applyEdit, offsetOf } from "./helpers/applyEdit.js";

/**
 * Tokens chosen to collide: line endings of all three kinds, a BOM, pairs that
 * share a high surrogate (U+1F600 / U+1F601) or a low one (U+1F600 / U+1F200),
 * a lone surrogate of each half, and one- to three-byte UTF-8 characters.
 * Random text almost never puts a shared half or a `\r` next to a `\n`.
 */
const TOKENS = [
	"a",
	"b",
	"é",
	"€",
	"\n",
	"\r",
	"\r\n",
	"\uFEFF",
	"\u{1F600}",
	"\u{1F601}",
	"\u{1F200}",
	"\uD83D",
	"\uDE00",
] as const;
const token = Arbitrary.schema(Schema.Literals(TOKENS));
const text = Arbitrary.array(token, { maxLength: 12 }).pipe(Arbitrary.map((parts) => parts.join("")));
/** A pair of texts sharing a random prefix and suffix, so the trimming is exercised rather than vacuous. */
const pair = Arbitrary.all([text, text, text, text, Arbitrary.schema(Schema.Boolean)]).pipe(
	Arbitrary.map(([head, left, right, tail, bom]) => {
		const lead = bom ? "\uFEFF" : "";
		return [`${lead}${head}${left}${tail}`, `${lead}${head}${right}${tail}`] as const;
	}),
);

const ENCODINGS: ReadonlyArray<LspPositionIndex.Encoding> = ["utf-8", "utf-16", "utf-32"];
const runs = Depth.pick({ sample: 2_000, full: 50_000 });

/** Whether splitting `s` at `at` cuts a surrogate pair or a `\r\n`: the test's own copy of the rule. */
const splitsUnit = (s: string, at: number): boolean => {
	if (at <= 0 || at >= s.length) return false;
	const prev = s.charCodeAt(at - 1);
	const next = s.charCodeAt(at);
	return (prev >= 0xd800 && prev <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) || (prev === 0x0d && next === 0x0a);
};

describe("LspEdit.replacement properties", () => {
	it.prop(
		"applying the edit to before gives after, under every encoding, and identical texts give none",
		[pair],
		([[before, after]]) => {
			for (const encoding of ENCODINGS) {
				const result = LspEdit.replacement(before, after, { encoding });
				if (before === after) {
					assert.isTrue(Option.isNone(result));
					continue;
				}
				assert.isTrue(Option.isSome(result));
				if (Option.isSome(result)) assert.strictEqual(applyEdit(before, result.value, encoding), after);
			}
		},
		{ arbitrary: { runs } },
	);

	it.prop(
		"the edit is minimal up to a pair or CRLF, never splits one, and never covers a shared BOM",
		[pair],
		([[before, after]]) => {
			const result = LspEdit.replacement(before, after);
			if (Option.isNone(result)) return;
			const start = offsetOf(before, result.value.range.start, "utf-16");
			const end = offsetOf(before, result.value.range.end, "utf-16");
			const afterEnd = after.length - (before.length - end);
			const removed = before.slice(start, end);
			const { newText } = result.value;
			assert.strictEqual(after.slice(start, afterEnd), newText);
			// Minimal: with both sides non-empty, a shared first or last unit means the trim stopped there only
			// to keep a pair or a CRLF whole, one unit further in.
			if (removed.length > 0 && newText.length > 0) {
				if (removed.charCodeAt(0) === newText.charCodeAt(0))
					assert.isTrue(splitsUnit(before, start + 1) || splitsUnit(after, start + 1), "head not minimal");
				if (removed.charCodeAt(removed.length - 1) === newText.charCodeAt(newText.length - 1))
					assert.isTrue(splitsUnit(before, end - 1) || splitsUnit(after, afterEnd - 1), "tail not minimal");
			}
			for (const [s, from, to] of [
				[before, start, end],
				[after, start, afterEnd],
			] as const) {
				assert.isFalse(splitsUnit(s, from), "the start splits a pair or a CRLF");
				assert.isFalse(splitsUnit(s, to), "the end splits a pair or a CRLF");
			}
			if (before.startsWith("\uFEFF") && after.startsWith("\uFEFF")) assert.isAtLeast(start, 1);
		},
		{ arbitrary: { runs } },
	);
});
