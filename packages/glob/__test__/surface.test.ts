import { assert, describe, it } from "@effect/vitest";
import * as GlobPattern from "../src/GlobPattern.js";
import * as GlobSet from "../src/GlobSet.js";
import * as Index from "../src/index.js";
import * as Wildcard from "../src/Wildcard.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("GlobPattern exports its class, its options, its error, its codec, the two compiles and the escapes", () => {
		assert.deepStrictEqual(keys(GlobPattern), [
			"FromString",
			"GlobPattern",
			"GlobPatternError",
			"Options",
			"alternativeCountResult",
			"compile",
			"compileResult",
			"escape",
			"unescape",
		]);
	});
	it("GlobSet exports its class and the two compiles", () => {
		assert.deepStrictEqual(keys(GlobSet), ["GlobSet", "compile", "compileResult"]);
	});
	it("Wildcard exports its options, compile and matches", () => {
		assert.deepStrictEqual(keys(Wildcard), ["Options", "compile", "matches"]);
	});
	it("the index lists the three modules and nothing else", () => {
		assert.deepStrictEqual(keys(Index), ["GlobPattern", "GlobSet", "Wildcard"]);
	});
	it("a class is the same one whichever way it is reached", () => {
		assert.strictEqual(Index.GlobPattern.GlobPattern, GlobPattern.GlobPattern);
		assert.strictEqual(Index.GlobPattern.Options, GlobPattern.Options);
		assert.strictEqual(Index.GlobPattern.GlobPatternError, GlobPattern.GlobPatternError);
		assert.strictEqual(Index.GlobSet.GlobSet, GlobSet.GlobSet);
		assert.strictEqual(Index.Wildcard.Options, Wildcard.Options);
	});
	it("no class carries a static of its own: each one is an export of the module", () => {
		const own = (cls: object): ReadonlyArray<string> =>
			Object.getOwnPropertyNames(cls).filter((name) => !["length", "name", "prototype"].includes(name));
		assert.deepStrictEqual(own(GlobPattern.GlobPattern), []);
		assert.deepStrictEqual(own(GlobSet.GlobSet), []);
		// The control: a class that declares one shows it.
		assert.deepStrictEqual(
			own(
				class extends GlobSet.GlobSet {
					static readonly extra = 1;
				},
			),
			["extra"],
		);
	});
	it("each Schema.Class keeps the identifier it decodes and reports under", () => {
		// The identifiers are frozen: decode messages and generated schemas carry them.
		assert.deepStrictEqual(
			{
				GlobPattern: GlobPattern.GlobPattern.identifier,
				GlobPatternOptions: GlobPattern.Options.identifier,
				GlobSet: GlobSet.GlobSet.identifier,
				WildcardOptions: Wildcard.Options.identifier,
			},
			{
				GlobPattern: "GlobPattern",
				GlobPatternOptions: "GlobPatternOptions",
				GlobSet: "GlobSet",
				WildcardOptions: "WildcardOptions",
			},
		);
	});
});
