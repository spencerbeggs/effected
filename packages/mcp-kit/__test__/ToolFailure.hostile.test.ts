// @module-tag hostile
// How ToolFailure.message grows on a reason holding a long run of clause separators that does not reach the end:
// the input an unanchored `/\s*[,;:]+$/` backtracked quadratically on. `ToolFailure.test.ts` holds what it answers.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { ToolFailure } from "../src/ToolFailure.js";

describe("ToolFailure.message on long separator runs", () => {
	for (const separator of [",", ";", ":"]) {
		it(`ends a reason holding a long run of ${JSON.stringify(separator)} in linear time`, () => {
			Growth.assertOrder(
				(count) => {
					const reason = `a${separator.repeat(count)}b`;
					return () => ToolFailure.message(reason, { hint: "Fix the cause." });
				},
				{ from: 20_000, order: 1 },
			);
		});
	}

	it("strips a long dangling run of separators and spaces at the end in linear time", () => {
		Growth.assertOrder(
			(count) => {
				const reason = `a${" ,".repeat(count)}`;
				return () => ToolFailure.message(reason, { hint: "Fix the cause." });
			},
			{ from: 20_000, order: 1 },
		);
	});
});
