import { assert, describe, it } from "@effect/vitest";
import * as JsoncEdit from "../src/JsoncEdit.js";

describe("JsoncEdit", () => {
	describe("make", () => {
		it("constructs an edit", () => {
			const edit = JsoncEdit.JsoncEdit.make({ offset: 10, length: 0, content: ", true" });
			assert.strictEqual(edit.offset, 10);
			assert.strictEqual(edit.length, 0);
			assert.strictEqual(edit.content, ", true");
		});
	});

	describe("applyAll", () => {
		it("applies a single replacement", () => {
			assert.strictEqual(
				JsoncEdit.applyAll('{ "a": 1 }', [JsoncEdit.JsoncEdit.make({ offset: 7, length: 1, content: "2" })]),
				'{ "a": 2 }',
			);
		});

		it("applies multiple edits in reverse-offset order regardless of input order", () => {
			const text = "abcdef";
			const edits = [
				JsoncEdit.JsoncEdit.make({ offset: 0, length: 1, content: "X" }),
				JsoncEdit.JsoncEdit.make({ offset: 4, length: 2, content: "YZ" }),
				JsoncEdit.JsoncEdit.make({ offset: 2, length: 0, content: "-" }),
			];
			assert.strictEqual(JsoncEdit.applyAll(text, edits), "Xb-cdYZ");
		});

		it("inserts with length 0 and deletes with empty content", () => {
			assert.strictEqual(
				JsoncEdit.applyAll("[]", [JsoncEdit.JsoncEdit.make({ offset: 1, length: 0, content: "1" })]),
				"[1]",
			);
			assert.strictEqual(
				JsoncEdit.applyAll("[1,2]", [JsoncEdit.JsoncEdit.make({ offset: 2, length: 2, content: "" })]),
				"[1]",
			);
		});

		it("touching (adjacent, non-overlapping) edits both apply", () => {
			assert.strictEqual(
				JsoncEdit.applyAll("abcdef", [
					JsoncEdit.JsoncEdit.make({ offset: 0, length: 3, content: "X" }),
					JsoncEdit.JsoncEdit.make({ offset: 3, length: 3, content: "Y" }),
				]),
				"XY",
			);
		});

		it("overlapping edits throw as a programmer-error defect", () => {
			assert.throws(
				() =>
					JsoncEdit.applyAll("abcdef", [
						JsoncEdit.JsoncEdit.make({ offset: 0, length: 4, content: "x" }),
						JsoncEdit.JsoncEdit.make({ offset: 2, length: 3, content: "y" }),
					]),
				/overlap/,
			);
		});

		it("does not mutate the input array", () => {
			const edits = [JsoncEdit.JsoncEdit.make({ offset: 0, length: 0, content: "!" })];
			const snapshot = [...edits];
			JsoncEdit.applyAll("x", edits);
			assert.deepStrictEqual(edits, snapshot);
		});
	});
});

/** One edit at a time from the end of the text, each on the text the last one gave: the slow way, and the rule. */
const oneByOne = (text: string, edits: ReadonlyArray<JsoncEdit.JsoncEdit>): string => {
	const outside = edits.find(({ offset, length }) => offset < 0 || length < 0 || offset + length > text.length);
	if (outside !== undefined) return `outside ${outside.offset} ${outside.length}`;
	const sorted = [...edits].sort((a, b) => b.offset - a.offset);
	for (const [i, lower] of sorted.slice(1).entries()) {
		const upper = sorted[i] as JsoncEdit.JsoncEdit;
		if (lower.offset + lower.length > upper.offset) return `overlap ${lower.offset} ${upper.offset}`;
	}
	return sorted.reduce(
		(done, { offset, length, content }) => done.substring(0, offset) + content + done.substring(offset + length),
		text,
	);
};

describe("JsoncEdit.applyAll over every list of up to three edits of a short text", () => {
	const TEXT = "abcd";
	/** Every place in the text with every length up to two, also past its end. */
	const PLACES = Array.from({ length: TEXT.length + 1 }, (_, offset) =>
		[0, 1, 2].map((length) => ({ offset, length })),
	).flat();
	const editsOf = (places: ReadonlyArray<{ readonly offset: number; readonly length: number }>) =>
		places.map((place, i) => JsoncEdit.JsoncEdit.make({ ...place, content: ["<1>", "", "<3>"][i] as string }));
	const outcome = (edits: ReadonlyArray<JsoncEdit.JsoncEdit>): string => {
		try {
			return JsoncEdit.applyAll(TEXT, edits);
		} catch (error) {
			const outside = /outside the text at offset (-?\d+) with length (-?\d+);/.exec(String(error));
			if (outside !== null) return `outside ${outside[1]} ${outside[2]}`;
			const [, lower, upper] = /overlapping edits at offsets (\d+) and (\d+) /.exec(String(error)) ?? [];
			return `overlap ${lower} ${upper}`;
		}
	};

	it("gives what one edit at a time gives, or refuses the same overlap or the same edit outside the text", () => {
		const lists = PLACES.flatMap((a) => [[a], ...PLACES.flatMap((b) => [[a, b], ...PLACES.map((c) => [a, b, c])])]);
		assert.lengthOf(lists, 15 + 15 ** 2 + 15 ** 3);
		for (const places of lists) {
			const edits = editsOf(places);
			assert.strictEqual(outcome(edits), oneByOne(TEXT, edits), JSON.stringify(edits));
		}
	});

	it("writes edits at one offset with the last one given first", () => {
		assert.strictEqual(
			outcome(
				editsOf([
					{ offset: 2, length: 0 },
					{ offset: 0, length: 1 },
					{ offset: 2, length: 0 },
				]),
			),
			"b<3><1>cd",
		);
		assert.strictEqual(
			outcome(
				editsOf([
					{ offset: 2, length: 1 },
					{ offset: 2, length: 0 },
				]),
			),
			"ab<1>d",
		);
		assert.strictEqual(
			outcome(
				editsOf([
					{ offset: 2, length: 0 },
					{ offset: 2, length: 1 },
				]),
			),
			"overlap 2 2",
		);
	});
});

describe("JsoncEdit.applyAll with an edit outside the text", () => {
	const edit = (offset: number, length: number, content: string) =>
		JsoncEdit.JsoncEdit.make({ offset, length, content });

	it("refuses it, naming itself, the edit and the length of the text", () => {
		assert.throws(
			() => JsoncEdit.applyAll("ab", [edit(5, 0, "X"), edit(3, 0, "Y")]),
			Error,
			/^JsoncEdit\.applyAll received an edit outside the text at offset 5 with length 0; the text has length 2$/,
		);
		assert.throws(
			() => JsoncEdit.applyAll("abc", [edit(-1, 0, "X")]),
			Error,
			/^JsoncEdit\.applyAll received an edit outside the text at offset -1 with length 0; the text has length 3$/,
		);
		assert.throws(
			() => JsoncEdit.applyAll("abc", [edit(2, 2, "")]),
			Error,
			/^JsoncEdit\.applyAll received an edit outside the text at offset 2 with length 2; the text has length 3$/,
		);
	});
});
