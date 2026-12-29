import { assert, describe, it } from "@effect/vitest";
import * as HttpMetrics from "../src/HttpMetrics.js";
import * as HttpTracing from "../src/HttpTracing.js";
import * as Index from "../src/index.js";
import * as ResponseBody from "../src/ResponseBody.js";

describe("the module surfaces", () => {
	it("HttpMetrics exports the recorders and the tag values", () => {
		assert.deepStrictEqual(Object.keys(HttpMetrics).sort(), [
			"countRetries",
			"instrument",
			"instrumentWithBody",
			"methodTag",
			"observeAttempt",
			"recordRetry",
			"statusClass",
		]);
	});
	it("HttpTracing exports withoutPropagation", () => {
		assert.deepStrictEqual(Object.keys(HttpTracing), ["withoutPropagation"]);
	});
	it("ResponseBody exports the two reads and their errors", () => {
		assert.deepStrictEqual(Object.keys(ResponseBody).sort(), [
			"HttpBodyDecodeError",
			"HttpBodyTooLargeError",
			"readLimited",
			"readLimitedText",
		]);
	});
	it("the index lists the three modules", () => {
		assert.deepStrictEqual(Object.keys(Index).sort(), ["HttpMetrics", "HttpTracing", "ResponseBody"]);
	});
	it("a function is the same one whichever way it is reached", () => {
		assert.strictEqual(Index.HttpMetrics.instrument, HttpMetrics.instrument);
		assert.strictEqual(Index.HttpTracing.withoutPropagation, HttpTracing.withoutPropagation);
		assert.strictEqual(Index.ResponseBody.readLimited, ResponseBody.readLimited);
	});
	it("an error is one class whichever way it is reached", () => {
		assert.strictEqual(Index.ResponseBody.HttpBodyTooLargeError, ResponseBody.HttpBodyTooLargeError);
		assert.strictEqual(Index.ResponseBody.HttpBodyDecodeError, ResponseBody.HttpBodyDecodeError);
	});
});
