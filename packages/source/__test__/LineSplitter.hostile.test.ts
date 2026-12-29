// @module-tag hostile
// How the line splitter grows with what a stream carries: a long line in one-unit chunks, many short lines in one
// chunk, a run of lone CRs, and one endless line under each policy. `LineSplitter.test.ts` holds what it answers.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import * as LineSplitter from "../src/LineSplitter.js";

const encoder = new TextEncoder();
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

describe("LineSplitter", () => {
	it("splits a long line of bytes written one byte per chunk in linear time", () => {
		Growth.assertOrder(
			(count) => {
				const byte = encoder.encode("x");
				return () => {
					const splitter = LineSplitter.bytes({ limit: NO_LIMIT, overflow: "fail" });
					for (let index = 0; index < count; index++) splitter.push(byte);
					splitter.push(encoder.encode("\n"));
				};
			},
			{ from: 20_000, order: 1 },
		);
	});

	it("splits a long line of text written one character per chunk in linear time", () => {
		Growth.assertOrder(
			(count) => () => {
				const splitter = LineSplitter.text({ limit: NO_LIMIT, overflow: "drop" });
				for (let index = 0; index < count; index++) splitter.push("x");
				splitter.push("\n");
			},
			{ from: 20_000, order: 1 },
		);
	});

	it("splits many short lines in one chunk in linear time", () => {
		Growth.assertOrder(
			(count) => {
				const text = "ab\n".repeat(count);
				const bytes = encoder.encode(text);
				return () => {
					LineSplitter.bytes({ limit: 1024, overflow: "fail" }).push(bytes);
					LineSplitter.text({ limit: 1024, overflow: "drop" }).push(text);
				};
			},
			{ from: 20_000, order: 1 },
		);
	});

	it("splits a run of lone CRs in linear time", () => {
		Growth.assertOrder(
			(count) => {
				const text = "\r".repeat(count);
				const bytes = encoder.encode(text);
				return () => {
					LineSplitter.bytes({ limit: 1024, overflow: "fail" }).push(bytes);
					LineSplitter.text({ limit: 1024, overflow: "drop" }).push(text);
				};
			},
			{ from: 20_000, order: 1 },
		);
	});

	it("cuts one endless line into pieces in linear time", () => {
		Growth.assertOrder(
			(count) => {
				const text = "x".repeat(count);
				const bytes = encoder.encode(text);
				return () => {
					LineSplitter.bytes({ limit: 64, overflow: "truncate" }).push(bytes);
					LineSplitter.text({ limit: 64, overflow: "truncate" }).push(text);
				};
			},
			{ from: 100_000, order: 1 },
		);
	});
});
