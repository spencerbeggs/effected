// @module-tag hostile
// How the cost of `MarkdownEdit.applyAll` grows with the number of edits: four times the edits must cost about four
// times the CPU time, where splicing the whole text once per edit costs sixteen. `edit.test.ts` holds the answers.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import * as MarkdownEdit from "../src/MarkdownEdit.js";

describe("MarkdownEdit.applyAll: growth", () => {
	it("applies an edit to every second character in time linear in the edits", () => {
		Growth.assertOrder(
			(count) => {
				const text = "ab".repeat(count);
				const edits = Array.from({ length: count }, (_, i) =>
					MarkdownEdit.MarkdownEdit.make({ offset: i * 2, length: 1, content: "xyz" }),
				);
				assert.strictEqual(MarkdownEdit.applyAll(text, edits), "xyzb".repeat(count));
				return () => MarkdownEdit.applyAll(text, edits);
			},
			{ from: 16_000, order: 1 },
		);
	});
});
