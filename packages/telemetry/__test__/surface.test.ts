import { assert, describe, it } from "@effect/vitest";
import * as CauseMessage from "../src/CauseMessage.js";
import * as ErrorType from "../src/ErrorType.js";
import * as Index from "../src/index.js";
import * as SpanSeal from "../src/SpanSeal.js";
import * as SpanVeil from "../src/SpanVeil.js";
import * as SpawnMetrics from "../src/SpawnMetrics.js";

describe("the module surfaces", () => {
	it("CauseMessage exports fromUnknown", () => {
		assert.deepStrictEqual(Object.keys(CauseMessage), ["fromUnknown"]);
	});
	it("ErrorType exports fromCause", () => {
		assert.deepStrictEqual(Object.keys(ErrorType), ["fromCause"]);
	});
	it("SpanSeal exports seal", () => {
		assert.deepStrictEqual(Object.keys(SpanSeal), ["seal"]);
	});
	it("SpanVeil exports the veil and its pairs", () => {
		assert.deepStrictEqual(Object.keys(SpanVeil).sort(), [
			"catchCauseAlways",
			"mapCauseValues",
			"unveil",
			"unveiled",
			"veil",
		]);
	});
	it("SpawnMetrics exports the three observers", () => {
		assert.deepStrictEqual(Object.keys(SpawnMetrics).sort(), ["observeExit", "observeExitStatus", "observeSpawn"]);
	});
	it("the index lists the five modules", () => {
		assert.deepStrictEqual(Object.keys(Index).sort(), [
			"CauseMessage",
			"ErrorType",
			"SpanSeal",
			"SpanVeil",
			"SpawnMetrics",
		]);
	});
	it("a function is the same one whichever way it is reached", () => {
		assert.strictEqual(Index.SpanSeal.seal, SpanSeal.seal);
		assert.strictEqual(Index.SpanVeil.veil, SpanVeil.veil);
		assert.strictEqual(Index.SpanVeil.unveil, SpanVeil.unveil);
	});
});
