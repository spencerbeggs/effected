import { assert, describe, it } from "@effect/vitest";
import { formatBytes, formatDelta, formatMs } from "../../src/render/format.js";

describe("formatBytes", () => {
	it("writes bytes, then kB and MB to one decimal", () => {
		assert.strictEqual(formatBytes(0), "0 B");
		assert.strictEqual(formatBytes(999), "999 B");
		assert.strictEqual(formatBytes(1000), "1.0 kB");
		assert.strictEqual(formatBytes(84_200), "84.2 kB");
		assert.strictEqual(formatBytes(1_500_000), "1.5 MB");
	});

	it("never writes 1000.0 kB", () => {
		assert.strictEqual(formatBytes(999_960), "1.0 MB");
	});
});

describe("formatMs", () => {
	it("writes whole milliseconds under a second and seconds to one decimal from there", () => {
		assert.strictEqual(formatMs(412), "412ms");
		assert.strictEqual(formatMs(999), "999ms");
		assert.strictEqual(formatMs(1000), "1.0s");
		assert.strictEqual(formatMs(4700), "4.7s");
	});

	it("never writes 1000ms", () => {
		assert.strictEqual(formatMs(999.6), "1.0s");
	});
});

describe("formatDelta", () => {
	it("signs the change", () => {
		assert.strictEqual(formatDelta(1300), "+1.3 kB");
		assert.strictEqual(formatDelta(-2000), "-2.0 kB");
	});
});
