// @module-tag hostile
// How NpmConfig grows on long input. `NpmConfig.test.ts` holds what it answers.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { NpmConfig } from "../src/NpmConfig.js";

describe("NpmConfig.fromSourcesResult on one long line", () => {
	for (const [name, make] of [
		["a key of many URL parts", (count: number) => `${"//h ".repeat(count)}=1`],
		["a proxy key run on into many parts", (count: number) => `${"x".repeat(count)}.proxy ${"h ".repeat(count)}=1`],
		["a credential's name and a long run of spaces", (count: number) => `_auth${" ".repeat(count)}=1`],
		["a key of many separators", (count: number) => `${":".repeat(count)}=1`],
		["a run of quotes before an authority", (count: number) => `registry=https://${"'".repeat(count)}:x`],
		["a run of spaces inside an authority", (count: number) => `registry=https://${" ".repeat(count)}::`],
		["a noproxy list of URLs", (count: number) => `noproxy=${"http://h:1,".repeat(count)}`],
		["a proxy of many @", (count: number) => `proxy=http://${"@".repeat(count)}#x@`],
	] as const) {
		it(`stays linear on ${name}`, () => {
			Growth.assertOrder(
				(count) => {
					const text = make(count);
					return () => NpmConfig.fromSourcesResult([{ text }], {});
				},
				{ from: 5_000, order: 1 },
			);
		});
	}
});
