import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Comparator from "../src/Comparator.js";
import * as Range from "../src/Range.js";
import * as SemVer from "../src/SemVer.js";
import * as VersionSpecifier from "../src/VersionSpecifier.js";

const values = [
	["SemVer", Result.getOrThrow(SemVer.parseResult("1.2.3-rc.1+sha")), "1.2.3-rc.1+sha"],
	["Comparator", Result.getOrThrow(Comparator.parseResult(">=1.2.3")), ">=1.2.3"],
	["Range", Result.getOrThrow(Range.parseResult("^1.2.3")), ">=1.2.3 <2.0.0-0"],
	["VersionSpecifier", Result.getOrThrow(VersionSpecifier.parseResult("^1.2.3")), "^1.2.3"],
] as const;

describe("inspection", () => {
	for (const [name, value, text] of values) {
		it(`node prints a ${name} as its string form, alone and nested`, () => {
			assert.strictEqual(inspect(value), text);
			assert.strictEqual(inspect({ value }), `{ value: ${text} }`);
		});
		it(`the inspect method of a ${name} is no enumerable key`, () => {
			const seen: Array<string | symbol> = [];
			for (const key in value) seen.push(key);
			assert.deepStrictEqual(seen.sort(), Object.keys(value).sort());
			assert.deepStrictEqual(Object.getOwnPropertySymbols(value), []);
		});
	}
});
