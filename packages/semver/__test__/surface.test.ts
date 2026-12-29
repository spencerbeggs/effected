import { assert, describe, it } from "@effect/vitest";
import * as Comparator from "../src/Comparator.js";
import * as Index from "../src/index.js";
import * as Range from "../src/Range.js";
import * as SemVer from "../src/SemVer.js";
import * as VersionCache from "../src/VersionCache.js";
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
	it("SemVer exports its classes, its string schemas, the parses, make and the list operations", () => {
		assert.deepStrictEqual(keys(SemVer), [
			"Bump",
			"ExactVersionString",
			"FromString",
			"InvalidVersionError",
			"Order",
			"OrderWithBuild",
			"PinnableVersionString",
			"SemVer",
			"groupBy",
			"isPinnable",
			"isValid",
			"latestByMajor",
			"latestByMinor",
			"make",
			"max",
			"min",
			"parse",
			"parseResult",
			"rsort",
			"sort",
			"truncate",
		]);
	});
	it("Range exports its class, its codec, the parses, matching, the algebra and its errors", () => {
		assert.deepStrictEqual(keys(Range), [
			"FromString",
			"InvalidRangeError",
			"Range",
			"UnsatisfiableConstraintError",
			"equivalent",
			"intersect",
			"intersectResult",
			"isSubset",
			"maxSatisfying",
			"minSatisfying",
			"parse",
			"parseResult",
			"satisfies",
			"simplify",
			"union",
			"writtenSets",
			"writtenSetsResult",
		]);
	});
	it("VersionCache exports its service, its layer and its errors", () => {
		assert.deepStrictEqual(keys(VersionCache), [
			"EmptyCacheError",
			"UnsatisfiedRangeError",
			"VersionCache",
			"VersionNotFoundError",
			"layer",
		]);
	});
	it("the index lists the six modules and nothing else", () => {
		assert.deepStrictEqual(keys(Index), [
			"Comparator",
			"Range",
			"SemVer",
			"VersionCache",
			"VersionDiff",
			"VersionSpecifier",
		]);
	});
	it("a class is the same one whichever way it is reached", () => {
		assert.strictEqual(Index.SemVer.SemVer, SemVer.SemVer);
		assert.strictEqual(Index.SemVer.InvalidVersionError, SemVer.InvalidVersionError);
		assert.strictEqual(Index.Range.InvalidRangeError, Range.InvalidRangeError);
		assert.strictEqual(Index.VersionCache.VersionCache, VersionCache.VersionCache);
	});
	it("no module exports a static that Schema.Class supplies, except the positional make of SemVer", () => {
		const supplied = [
			"annotate",
			"annotateKey",
			"ast",
			"check",
			"extend",
			"fields",
			"identifier",
			"make",
			"makeEffect",
		];
		for (const [name, module] of Object.entries(Index)) {
			const shared = keys(module).filter((key) => supplied.includes(key));
			assert.deepStrictEqual(shared, name === "SemVer" ? ["make"] : [], name);
		}
	});
	it("the module's make takes components, and the class's takes fields", () => {
		const fields = { major: 1, minor: 2, patch: 3, prerelease: ["rc", 1], build: ["sha"] };
		assert.deepStrictEqual(SemVer.make(1, 2, 3, ["rc", 1], ["sha"]), SemVer.SemVer.make(fields));
		assert.notStrictEqual<unknown>(SemVer.make, SemVer.SemVer.make);
	});
});
