// @module-tag hostile
// How the refusal of a text grows with what the text lists: one pass over the
// keys a plain value cannot hold. `input-sized.test.ts` holds the answers.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";

const OPTIONS = Yaml.ParseOptions.make({ uniqueKeys: false });

describe("collection keys", () => {
	it("are collected in linear time", () => {
		const count = (text: string): number =>
			Result.getOrThrow(Result.flip(Yaml.parseAllResult(text, OPTIONS))).diagnostics.length;
		assert.strictEqual(count("? [0]\n".repeat(200_000)), 200_000);
		Growth.assertOrder(
			(keys) => {
				const text = "? [0]\n".repeat(keys);
				return () => count(text);
			},
			{ from: 5000, order: 1 },
		);
	});
});
