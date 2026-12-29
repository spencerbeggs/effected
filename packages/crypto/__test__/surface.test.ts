import { assert, describe, it } from "@effect/vitest";
import * as ConstantTime from "../src/ConstantTime.js";
import * as HttpRedaction from "../src/HttpRedaction.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("ConstantTime exports its two comparisons", () => {
		assert.deepStrictEqual(keys(ConstantTime), ["equal", "secretsEqual"]);
	});
	it("HttpRedaction exports one scrub per kind of value", () => {
		assert.deepStrictEqual(keys(HttpRedaction), [
			"cause",
			"error",
			"isSensitiveHeader",
			"request",
			"response",
			"text",
			"url",
		]);
	});
});
