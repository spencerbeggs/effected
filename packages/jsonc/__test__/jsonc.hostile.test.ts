// @module-tag hostile
// How writing many edits grows with their number. Formatting makes one edit for each gap between two tokens, and
// applying an edit must not cost the length of the text.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import * as JsoncEdit from "../src/JsoncEdit.js";
import * as JsoncFormat from "../src/JsoncFormat.js";

describe("many edits: growth", () => {
	it("applies an edit to every line in time linear in the edits", () => {
		Growth.assertOrder(
			(count) => {
				const text = "ab".repeat(count);
				const edits = Array.from({ length: count }, (_, i) =>
					JsoncEdit.JsoncEdit.make({ offset: i * 2, length: 1, content: "xyz" }),
				);
				assert.strictEqual(JsoncEdit.applyAll(text, edits), "xyzb".repeat(count));
				return () => JsoncEdit.applyAll(text, edits);
			},
			{ from: 16_000, order: 1 },
		);
	});

	it("formats a list with a misplaced space at every item in time linear in the items", () => {
		Growth.assertOrder(
			(items) => {
				const text = `[\n${Array.from({ length: items }, (_, i) => `   ${i}`).join(",\n")}\n]\n`;
				return () => JsoncFormat.formatToString(text);
			},
			{ from: 16_000, order: 1 },
		);
	});
});
