// @module-tag property
// `SourceEdit.applyAll` against an oracle that shares no code with it: splicing one edit at a time, from the end of
// the text backwards, over random texts and random edits inside them. The fixed cases are in `SourceEdit.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Schema } from "effect";
import * as SourceEdit from "../src/SourceEdit.js";

interface Edit {
	readonly offset: number;
	readonly length: number;
	readonly content: string;
}

const text = Arbitrary.array(Arbitrary.schema(Schema.Literals(["a", "b", "\n", "\r\n", "\u00e9"])), {
	maxLength: 24,
}).pipe(Arbitrary.map((pieces) => pieces.join("")));

const small = Arbitrary.schema(Schema.Literals([0, 1, 2, 3]));
const steps = Arbitrary.array(
	Arbitrary.all({
		gap: small,
		length: small,
		content: Arbitrary.schema(Schema.Literals(["", "X", "YZ", "\n"])),
		key: Arbitrary.schema(Schema.Literals([0, 1, 2, 3, 4, 5, 6, 7])),
	}),
	{ maxLength: 12 },
);

/** Edits walked forwards through `whole`, so none leaves the text, then listed in `key` order. */
const editsOf = (
	whole: string,
	walk: ReadonlyArray<{ gap: number; length: number; content: string; key: number }>,
): Array<Edit> => {
	const made: Array<Edit & { readonly key: number }> = [];
	let at = 0;
	for (const { gap, length, content, key } of walk) {
		const offset = Math.min(at + gap, whole.length);
		const taken = Math.min(length, whole.length - offset);
		made.push({ offset, length: taken, content, key });
		at = offset + taken;
	}
	return made.sort((a, b) => a.key - b.key).map(({ offset, length, content }) => ({ offset, length, content }));
};

/** The quadratic splice, or the two offsets of the overlap where the edits, in the order given, overlap. */
const oracle = (whole: string, edits: ReadonlyArray<Edit>): string => {
	const sorted = [...edits].sort((a, b) => b.offset - a.offset);
	for (const [i, lower] of sorted.slice(1).entries()) {
		const upper = sorted[i] as Edit;
		if (lower.offset + lower.length > upper.offset) return `overlap ${lower.offset} ${upper.offset}`;
	}
	let result = whole;
	for (const edit of sorted) {
		result = result.slice(0, edit.offset) + edit.content + result.slice(edit.offset + edit.length);
	}
	return result;
};

const applied = (whole: string, edits: ReadonlyArray<Edit>): string => {
	try {
		return SourceEdit.applyAll(whole, edits, "Test.applyAll");
	} catch (error) {
		// Only the overlap refusal reads as one: any other throw is compared as itself, and fails.
		const found = /^Error: Test[.]applyAll received overlapping edits at offsets (\d+) and (\d+) /.exec(String(error));
		return found === null ? String(error) : `overlap ${found[1]} ${found[2]}`;
	}
};

// Numbers on and around every boundary of a text of up to eight code units.
const bounds = [-2, -1, -0, 0, 0.5, 1, 2, 3, 7, 8, 9, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_VALUE];
// Picked by index: a literal schema takes no `NaN` and no infinity.
const bound = Arbitrary.schema(Schema.Literals([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])).pipe(
	Arbitrary.map((index) => bounds[index] as number),
);

/** Whether `applyAll` takes the one edit, or refuses it as outside the text. Any other throw fails the test. */
const takes = (whole: string, offset: number, length: number): boolean => {
	try {
		SourceEdit.applyAll(whole, [{ offset, length, content: "X" }], "Test.applyAll");
		return true;
	} catch (error) {
		assert.match(String(error), /^Error: Test[.]applyAll received an edit outside the text /);
		return false;
	}
};

describe("SourceEdit.isInside: properties", () => {
	it.prop(
		"is true exactly when applyAll takes that one edit",
		[Arbitrary.schema(Schema.Literals(["", "a", "abc", "a\r\nb", "abcdefgh"])), bound, bound],
		([whole, offset, length]) => {
			assert.strictEqual(SourceEdit.isInside(whole, { offset, length }), takes(whole, offset, length));
		},
		{
			arbitrary: { runs: Depth.pick({ sample: 2_000, full: 40_000 }), size: 24 },
			timeout: Depth.pick({ sample: 10_000, full: 120_000 }),
		},
	);
});

describe("SourceEdit.applyAll: properties", () => {
	it.prop(
		"agrees with splicing one edit at a time, in the order the edits are given and in reverse",
		[text, steps],
		([whole, walk]) => {
			const edits = editsOf(whole, walk);
			assert.strictEqual(applied(whole, edits), oracle(whole, edits));
			const reversed = [...edits].reverse();
			assert.strictEqual(applied(whole, reversed), oracle(whole, reversed));
		},
		{
			arbitrary: { runs: Depth.pick({ sample: 2_000, full: 40_000 }), size: 24 },
			timeout: Depth.pick({ sample: 10_000, full: 120_000 }),
		},
	);
});
