// @module-tag hostile
// How Run.stream's line splitter grows with what a child writes: a long line in one-byte chunks (each chunk held
// apart until the line ends), many short lines in one chunk, and a run of lone CRs. `Run.stream.test.ts` holds what
// it answers.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { feed, flush, make } from "../src/internal/lines.js";

const encoder = new TextEncoder();

describe("Run.stream's line splitter", () => {
	it("splits a long line written one byte per chunk in linear time", () => {
		Growth.assertOrder(
			(count) => {
				const byte = encoder.encode("x");
				return () => {
					const state = make(Number.MAX_SAFE_INTEGER);
					for (let index = 0; index < count; index++) feed(state, byte);
					feed(state, encoder.encode("\n"));
				};
			},
			{ from: 20_000, order: 1 },
		);
	});

	it("splits many short lines in one chunk in linear time", () => {
		Growth.assertOrder(
			(count) => {
				const chunk = encoder.encode("ab\n".repeat(count));
				return () => {
					const state = make(1024);
					feed(state, chunk);
					flush(state);
				};
			},
			{ from: 20_000, order: 1 },
		);
	});

	it("splits a run of lone CRs in linear time", () => {
		Growth.assertOrder(
			(count) => {
				const chunk = encoder.encode("\r".repeat(count));
				return () => feed(make(1024), chunk);
			},
			{ from: 20_000, order: 1 },
		);
	});
});
