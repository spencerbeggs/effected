import { assert, describe, it } from "@effect/vitest";
import * as HttpTracing from "../src/HttpTracing.js";
import * as Index from "../src/index.js";

describe("the module surfaces", () => {
	it("HttpTracing exports withoutPropagation", () => {
		assert.deepStrictEqual(Object.keys(HttpTracing), ["withoutPropagation"]);
	});
	it("a function is the same one whichever way it is reached", () => {
		assert.strictEqual(Index.HttpTracing.withoutPropagation, HttpTracing.withoutPropagation);
	});
});
