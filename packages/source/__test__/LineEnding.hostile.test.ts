// @module-tag hostile
// How detecting and rewriting grow on text that is all line breaks. `LineEnding.test.ts` holds what they compute.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import * as LineEnding from "../src/LineEnding.js";

describe("LineEnding on text that is all line breaks", () => {
	it("is linear in the breaks", () => {
		Growth.assertOrder(
			(count) => {
				const text = "\r\n\r".repeat(count);
				return () => LineEnding.detect(text) + LineEnding.apply(text, "\r\n").length;
			},
			{ from: 25_000, order: 1 },
		);
	});
});
