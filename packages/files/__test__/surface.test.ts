import { assert, describe, it } from "@effect/vitest";
import * as AtomicDirectory from "../src/AtomicDirectory.js";
import * as OpenFile from "../src/OpenFile.js";

describe("the module surfaces", () => {
	it("OpenFile exports its two functions", () => {
		assert.deepStrictEqual(Object.keys(OpenFile).sort(), ["descriptor", "truePath"]);
	});
	it("AtomicDirectory exports write and its error", () => {
		assert.deepStrictEqual(Object.keys(AtomicDirectory).sort(), ["AtomicDirectoryError", "write"]);
	});
});
