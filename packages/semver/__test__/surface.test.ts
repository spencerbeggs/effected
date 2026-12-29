import { assert, describe, it } from "@effect/vitest";
import * as Comparator from "../src/Comparator.js";
import * as VersionDiff from "../src/VersionDiff.js";
import * as VersionSpecifier from "../src/VersionSpecifier.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("Comparator exports its class, its codec, the two parses and its error", () => {
		assert.deepStrictEqual(keys(Comparator), [
			"Comparator",
			"FromString",
			"InvalidComparatorError",
			"parse",
			"parseResult",
		]);
	});
	it("VersionDiff exports its class and between", () => {
		assert.deepStrictEqual(keys(VersionDiff), ["VersionDiff", "between"]);
	});
	it("VersionSpecifier exports its class, its codec, the two parses and its error", () => {
		assert.deepStrictEqual(keys(VersionSpecifier), [
			"FromString",
			"InvalidVersionSpecifierError",
			"VersionSpecifier",
			"parse",
			"parseResult",
		]);
	});
});
