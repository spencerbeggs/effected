import { assert, describe, it } from "@effect/vitest";
import * as JsoncFingerprint from "../src/JsoncFingerprint.js";
import * as JsoncVisitor from "../src/JsoncVisitor.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("JsoncFingerprint exports its options, its error with the code vocabulary, and the operations", () => {
		assert.deepStrictEqual(keys(JsoncFingerprint), [
			"CanonicalizeErrorCode",
			"CanonicalizeOptions",
			"HashTextOptions",
			"JsoncCanonicalizeError",
			"canonicalize",
			"canonicalizeResult",
			"hash",
			"hashResult",
			"hashText",
			"hashTextResult",
			"normalizeEol",
		]);
	});
	it("JsoncVisitor exports its event union and visit", () => {
		assert.deepStrictEqual(keys(JsoncVisitor), ["Event", "visit"]);
	});
});
