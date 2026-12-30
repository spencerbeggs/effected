import { assert, describe, it } from "@effect/vitest";
import { settleEdits } from "../src/internal/settle-edits.js";

describe("settleEdits", () => {
	it("keeps more edits than a call takes arguments", () => {
		const edits = Array.from({ length: 300_000 }, (_, i) => i);
		assert.strictEqual(settleEdits(edits, () => true).kept.length, edits.length);
	});
});
