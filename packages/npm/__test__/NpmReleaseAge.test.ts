import { assert, describe, it } from "@effect/vitest";
import { Option, Result } from "effect";
import { NpmConfig } from "../src/NpmConfig.js";
import { NpmReleaseAge } from "../src/NpmReleaseAge.js";

// Setting names, unit and default confirmed against npm's own definitions:
//   workspaces/config/lib/definitions/definitions.js, `min-release-age`
//   (default null, type [null, Number], hint <days>; npm 12.2.2 line 1541,
//   npm 11 line 1472) and `min-release-age-exclude` (default [], type
//   [Array, String], "package names or `minimatch` glob patterns"; npm 12.2.2
//   line 1577, npm 11 line 1508). Both settings exist on npm 11 and npm 12.
const config = (...lines: string[]): NpmConfig => {
	const result = NpmConfig.fromSourcesResult([{ text: lines.join("\n") }], {});
	if (Result.isFailure(result)) throw new Error("config failed");
	return result.success;
};

const DAY = 86_400_000;
const now = new Date("2026-11-12T00:00:00Z");
const daysAgo = (n: number): Date => new Date(now.getTime() - n * DAY);

describe("NpmReleaseAge", () => {
	it("min-release-age is off by default", () => {
		const age = NpmReleaseAge.fromConfig(config());
		assert.isTrue(Option.isNone(age.days));
		assert.deepStrictEqual(age.exclude, []);
		assert.isTrue(age.admits("left-pad", now, now));
	});

	it("reads days from npmrc", () => {
		const age = NpmReleaseAge.fromConfig(config("min-release-age=3"));
		assert.deepStrictEqual(age.days, Option.some(3));
	});

	it("treats a non-numeric or negative value as off", () => {
		assert.isTrue(Option.isNone(NpmReleaseAge.fromConfig(config("min-release-age=soon")).days));
		assert.isTrue(Option.isNone(NpmReleaseAge.fromConfig(config("min-release-age=-1")).days));
	});

	it("reads the exclude setting", () => {
		const age = NpmReleaseAge.fromConfig(config("min-release-age=3", "min-release-age-exclude=@scope/*"));
		assert.deepStrictEqual(age.exclude, ["@scope/*"]);
	});

	it("reads the array form npm documents", () => {
		const age = NpmReleaseAge.fromConfig(
			config("min-release-age=7", "min-release-age-exclude[]=@myorg/*", "min-release-age-exclude[]=my-internal-pkg"),
		);
		assert.deepStrictEqual(age.exclude, ["@myorg/*", "my-internal-pkg"]);
	});

	it("splits comma-packed values, trims, drops empties and dedupes", () => {
		assert.deepStrictEqual(NpmReleaseAge.fromConfig(config("min-release-age-exclude=a, b,,a")).exclude, ["a", "b"]);
		assert.deepStrictEqual(
			NpmReleaseAge.fromConfig(config("min-release-age-exclude[]=a,b", "min-release-age-exclude[]= b ")).exclude,
			["a", "b"],
		);
	});

	it("a higher source shadows the whole key of a lower one", () => {
		const sources = [{ text: "min-release-age-exclude[]=low" }, { text: "min-release-age-exclude[]=high" }];
		const r = NpmConfig.fromSourcesResult(sources, {});
		if (Result.isFailure(r)) throw new Error("config failed");
		assert.deepStrictEqual(NpmReleaseAge.fromConfig(r.success).exclude, ["high"]);
		const scalarOver = NpmConfig.fromSourcesResult(
			[{ text: "min-release-age-exclude[]=low" }, { text: "min-release-age-exclude=top" }],
			{},
		);
		if (Result.isFailure(scalarOver)) throw new Error("config failed");
		assert.deepStrictEqual(NpmReleaseAge.fromConfig(scalarOver.success).exclude, ["top"]);
	});

	it("an invalid glob in exclude fails closed", () => {
		const age = NpmReleaseAge.make({ days: Option.some(3), exclude: ["[z-a]"] });
		assert.isFalse(age.admits("pkg", daysAgo(1), now));
	});

	it("admits a version older than the cutoff", () => {
		const age = NpmReleaseAge.fromConfig(config("min-release-age=3"));
		assert.isTrue(age.admits("left-pad", daysAgo(4), now));
		assert.isTrue(age.admits("left-pad", daysAgo(3), now));
		assert.isFalse(age.admits("left-pad", daysAgo(2), now));
	});

	it("rejects a younger version unless excluded by a minimatch pattern", () => {
		const age = NpmReleaseAge.make({ days: Option.some(3), exclude: ["@scope/*"] });
		assert.isFalse(age.admits("left-pad", daysAgo(1), now));
		assert.isTrue(age.admits("@scope/pkg", daysAgo(1), now));
		// minimatch: `*` does not cross `/`
		assert.isFalse(age.admits("@scope/a/b", daysAgo(1), now));
	});

	it("a zero window admits everything", () => {
		const age = NpmReleaseAge.fromConfig(config("min-release-age=0"));
		assert.isTrue(age.admits("left-pad", now, now));
	});

	// npm's own answers, observed by calling `isReleaseAgeExcluded(name, [entry])`
	// of `@npmcli/arborist/lib/release-age-exclude.js` (npm 11.21.3). It answers
	// `name === entry || minimatch(name, entry, options)` with the options
	// `{ nonegate: true, nocomment: true, noext: true }`, so a leading `!` or `#`
	// and the extglob openers are literal, while `*`, `?`, `[…]` and braces are not.
	// `true` means the package is exempt from the wait.
	const NPM_ANSWERS: ReadonlyArray<readonly [entry: string, name: string, exempt: boolean]> = [
		["!foo", "bar", false],
		["!foo", "@o/bar", false],
		["!foo", "foo", false],
		["!foo", "!foo", true],
		["!!foo", "foo", false],
		["!@o/*", "bar", false],
		["!@o/*", "@p/bar", false],
		["!@o/*", "@o/bar", false],
		["!(foo)", "bar", false],
		["!(foo)", "foo", false],
		["!(foo)", "!(foo)", true],
		["@o/!(x)", "@o/y", false],
		["@o/!(x)", "@o/x", false],
		["*(a|b)", "a", false],
		["*(a|b)", "ab", false],
		["*(a|b)", "c(a|b)", true],
		["+(a|b)", "a", false],
		["+(a|b)", "+(a|b)", true],
		["?(a)", "a", false],
		["?(a)", "x(a)", true],
		["@(a|b)", "a", false],
		["@(a|b)", "@(a|b)", true],
		["#foo", "#foo", true],
		["#foo", "foo", false],
		["#foo", "bar", false],
		["left-pad", "left-pad", true],
		["left-pad", "bar", false],
		["@scope/*", "@scope/pkg", true],
		["@scope/*", "@other/pkg", false],
		["@scope/*", "pkg", false],
		["*", "pkg", true],
		["*", "@scope/pkg", false],
		["{foo,bar}", "bar", true],
		["{foo,bar}", "baz", false],
		["{a..c}", "b", true],
		["fo?", "foo", true],
		["[ab]c", "bc", true],
		["[ab]c", "[ab]c", true],
		["[z-a]", "[z-a]", true],
		["[z-a]", "pkg", false],
	];

	it.each(NPM_ANSWERS)("exclude entry %s exempts %s: %s, as npm answers", (entry, name, exempt) => {
		const age = NpmReleaseAge.make({ days: Option.some(7), exclude: [entry] });
		assert.strictEqual(age.admits(name, daysAgo(1), now), exempt);
	});

	// npm holds back every `false` row but the last three, which it exempts: its
	// matcher compares the text after a leading wildcard with the backslash still
	// in it, and otherwise reads the backslash as an escape.
	it.each<readonly [entry: string, name: string, exempt: boolean]>([
		["*\\-internal", "foo-internal", false],
		["@o/*\\-cli", "@o/x-cli", false],
		["*\\.js", "foo.js", false],
		["?\\-x", "a-x", false],
		["**\\#", "b#", false],
		["***\\b", "obb", false],
		["\\!foo", "bar", false],
		["*\\-internal", "*\\-internal", true],
		["foo\\-*", "foo-x", false],
		["\\!foo", "!foo", false],
		["\\|*", "bar", false],
	])("an entry with a backslash exempts only the name it spells: %s, %s, %s", (entry, name, exempt) => {
		const age = NpmReleaseAge.make({ days: Option.some(7), exclude: [entry] });
		assert.strictEqual(age.admits(name, daysAgo(1), now), exempt);
	});

	it("a wildcard npm does not read from the npmrc text exempts nothing", () => {
		const overwritten = config(
			"min-release-age=7",
			"min-release-age-exclude=*",
			"min-release-age-exclude=a",
			"min-release-age-exclude[]=c",
		);
		assert.deepStrictEqual(NpmReleaseAge.fromConfig(overwritten).exclude, ["a", "c"]);
		assert.isFalse(NpmReleaseAge.fromConfig(overwritten).admits("bar", daysAgo(1), now));
		for (const value of ['"*,\\#x"', '"*\t"']) {
			const quoted = NpmReleaseAge.fromConfig(config("min-release-age=7", `min-release-age-exclude=${value}`));
			assert.isFalse(quoted.admits("bar", daysAgo(1), now), value);
		}
	});

	it("a negated entry in npmrc text does not let another package past the wait", () => {
		const age = NpmReleaseAge.fromConfig(config("min-release-age=7", "min-release-age-exclude=!foo"));
		assert.deepStrictEqual(age.exclude, ["!foo"]);
		assert.isFalse(age.admits("bar", daysAgo(1), now));
		assert.isFalse(age.admits("foo", daysAgo(1), now));
		assert.isTrue(age.admits("bar", daysAgo(8), now));
	});

	it("a negated entry in the environment form does not either", () => {
		const read = NpmConfig.fromSourcesResult([{ text: "min-release-age=7" }], {
			npm_config_min_release_age_exclude: "!foo",
		});
		if (Result.isFailure(read)) throw new Error("config failed");
		const age = NpmReleaseAge.fromConfig(read.success);
		assert.deepStrictEqual(age.exclude, ["!foo"]);
		assert.isFalse(age.admits("bar", daysAgo(1), now));
	});

	it("each comma-separated entry exempts only what it matches itself", () => {
		const age = NpmReleaseAge.fromConfig(
			config("min-release-age=7", "min-release-age-exclude=left-pad, !foo, @scope/*"),
		);
		assert.isTrue(age.admits("left-pad", daysAgo(1), now));
		assert.isTrue(age.admits("@scope/pkg", daysAgo(1), now));
		assert.isFalse(age.admits("bar", daysAgo(1), now));
	});

	it("an empty exclude list exempts nothing", () => {
		const age = NpmReleaseAge.make({ days: Option.some(7), exclude: [] });
		assert.isFalse(age.admits("left-pad", daysAgo(1), now));
	});
});
