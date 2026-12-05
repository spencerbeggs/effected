// @module-tag hostile
// `CliPath` reads paths a program was handed. A long run of separators, of `..` or of names must cost time linear in
// its length: nothing in the parse may rescan what it has read. `CliPath.test.ts` holds what each member returns.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { CliPath } from "../src/index.js";

describe("CliPath on long hostile paths", () => {
	it("shown is linear in a run of separators", () => {
		Growth.assertOrder(
			(count) => {
				const path = `/repo${"/".repeat(count)}a`;
				return () => CliPath.shown("/repo", path);
			},
			{ from: 20_000, order: 1 },
		);
	});

	it("relative is linear in a run of .. segments", () => {
		Growth.assertOrder(
			(count) => {
				const path = `/repo/${"a/../".repeat(count)}b`;
				return () => CliPath.relative("/repo", path);
			},
			{ from: 20_000, order: 1 },
		);
	});

	it("resolve is linear in the depth of both paths", () => {
		Growth.assertOrder(
			(count) => {
				const base = `/${"d/".repeat(count)}`;
				const path = `${"../".repeat(count)}${"e/".repeat(count)}`;
				return () => CliPath.resolve(base, path);
			},
			{ from: 20_000, order: 1 },
		);
	});
});
