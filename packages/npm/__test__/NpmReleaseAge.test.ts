import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Result } from "effect";
import { NpmConfig } from "../src/NpmConfig.js";
import { NpmReleaseAge, NpmReleaseAgeError } from "../src/NpmReleaseAge.js";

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

const read = (from: NpmConfig): NpmReleaseAge => Result.getOrThrow(NpmReleaseAge.fromConfigResult(from));

/** `${NAME}`, npm's environment expression. */
const ref = (name: string): string => `$\{${name}}`;

const DAY = 86_400_000;
const now = new Date("2026-11-12T00:00:00Z");
const daysAgo = (n: number): Date => new Date(now.getTime() - n * DAY);

describe("NpmReleaseAge", () => {
	it("min-release-age is off by default", () => {
		const age = read(config());
		assert.isTrue(Option.isNone(age.days));
		assert.deepStrictEqual(age.exclude, []);
		assert.isTrue(age.admits("left-pad", now, now));
	});

	it("reads days from npmrc", () => {
		const age = read(config("min-release-age=3"));
		assert.deepStrictEqual(age.days, Option.some(3));
	});

	// npm's own answers, observed by loading the same texts with npm 11.21.3's
	// `@npmcli/config`. A number is the window in days, "off" is no filter, and
	// "error" is an invalid cutoff date, on which `npm install` exits 1 with
	// "Invalid time value".
	it.each<
		readonly [project: string, user: string, env: Readonly<Record<string, string>>, answer: number | "off" | "error"]
	>([
		["", "", {}, "off"],
		["min-release-age=7", "", {}, 7],
		["min-release-age=0x7", "", {}, 7],
		["min-release-age=7d", "", {}, "error"],
		["min-release-age=soon", "", {}, "error"],
		["min-release-age=soon", "min-release-age=7", {}, "error"],
		["min-release-age=Infinity", "", {}, "error"],
		["min-release-age=1e9", "", {}, "error"],
		["min-release-age=-1e9", "", {}, "error"],
		[`min-release-age=${ref("UNSET")}`, "", {}, "error"],
		[`min-release-age=${ref("AGE")}`, "", { AGE: "7" }, 7],
		[`min-release-age=${ref("AGE")}`, "", { AGE: "true" }, "error"],
		[`min-release-age=${ref("AGE")}`, "min-release-age=7", { AGE: "null" }, "error"],
		["min-release-age=-1", "", {}, -1],
		["min-release-age=-0.25", "", {}, -0.25],
		["min-release-age=0", "", {}, "off"],
		["min-release-age=0", "min-release-age=7", {}, "off"],
		["min-release-age=", "min-release-age=7", {}, "off"],
		["min-release-age=false", "min-release-age=7", {}, "off"],
		["min-release-age=true", "", {}, 1],
		["min-release-age", "", {}, 1],
		["min-release-age=null", "", {}, "off"],
		["min-release-age=null", "min-release-age=7", {}, 7],
		["min-release-age=7\nmin-release-age=null", "min-release-age=1", {}, 1],
		["min-release-age=null\nmin-release-age=7", "min-release-age=1", {}, 7],
		["min-release-age=null", "min-release-age[]=7", {}, 7],
		["min-release-age[]=7", "", {}, 7],
		["min-release-age[]=1", "min-release-age=7", {}, 1],
		["min-release-age[]=0", "", {}, 0],
		["min-release-age[]=", "", {}, 0],
		["min-release-age[]=true", "", {}, "error"],
		[`min-release-age[]=${ref("AGE")}`, "", { AGE: "0" }, "error"],
		["min-release-age=7\nmin-release-age[]=9", "", {}, "error"],
		["min-release-age=null\nmin-release-age[]=7", "", {}, "error"],
		["", "min-release-age=7", { npm_config_min_release_age: "1" }, 1],
		["", "min-release-age=7", { npm_config_min_release_age: "0" }, "off"],
		["", "min-release-age=7", { npm_config_min_release_age: " " }, "off"],
		["", "min-release-age=7", { npm_config_min_release_age: "x" }, "error"],
		["", "min-release-age=7", { npm_config_min_release_age: "null" }, "error"],
		["", "min-release-age=7", { npm_config_min_release_age: "true" }, "error"],
		["", "min-release-age=7", { npm_config_min_release_age: "false" }, "error"],
	])("project %j over user %j with env %j: %s, as npm reads it", (project, user, env, answer) => {
		const from = Result.getOrThrow(NpmConfig.fromSourcesResult([{ text: user }, { text: project }], env));
		const age = NpmReleaseAge.fromConfigResult(from);
		const observed = Result.isFailure(age) ? "error" : Option.getOrElse(age.success.days, () => "off" as const);
		assert.strictEqual(observed, answer);
	});

	it.effect("a malformed value fails typed in the Effect form too, naming the value only as a field", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(NpmReleaseAge.fromConfig(config("min-release-age=7d")));
			assert.instanceOf(error, NpmReleaseAgeError);
			assert.strictEqual(error._tag, "NpmReleaseAgeError");
			assert.strictEqual(error.key, "min-release-age");
			assert.strictEqual(error.value, "7d");
			assert.isFalse(error.message.includes("7d"));
			const age = yield* NpmReleaseAge.fromConfig(config("min-release-age=7"));
			assert.deepStrictEqual(age.days, Option.some(7));
		}),
	);

	it("reads the exclude setting", () => {
		const age = read(config("min-release-age=3", "min-release-age-exclude=@scope/*"));
		assert.deepStrictEqual(age.exclude, ["@scope/*"]);
	});

	it("reads the array form npm documents", () => {
		const age = read(
			config("min-release-age=7", "min-release-age-exclude[]=@myorg/*", "min-release-age-exclude[]=my-internal-pkg"),
		);
		assert.deepStrictEqual(age.exclude, ["@myorg/*", "my-internal-pkg"]);
	});

	it("splits comma-packed values, trims, drops empties and dedupes", () => {
		assert.deepStrictEqual(read(config("min-release-age-exclude=a, b,,a")).exclude, ["a", "b"]);
		assert.deepStrictEqual(read(config("min-release-age-exclude[]=a,b", "min-release-age-exclude[]= b ")).exclude, [
			"a",
			"b",
		]);
	});

	it("a higher source shadows the whole key of a lower one", () => {
		const sources = [{ text: "min-release-age-exclude[]=low" }, { text: "min-release-age-exclude[]=high" }];
		const r = NpmConfig.fromSourcesResult(sources, {});
		if (Result.isFailure(r)) throw new Error("config failed");
		assert.deepStrictEqual(read(r.success).exclude, ["high"]);
		const scalarOver = NpmConfig.fromSourcesResult(
			[{ text: "min-release-age-exclude[]=low" }, { text: "min-release-age-exclude=top" }],
			{},
		);
		if (Result.isFailure(scalarOver)) throw new Error("config failed");
		assert.deepStrictEqual(read(scalarOver.success).exclude, ["top"]);
	});

	it("an invalid glob in exclude fails closed", () => {
		const age = NpmReleaseAge.make({ days: Option.some(3), exclude: ["[z-a]"] });
		assert.isFalse(age.admits("pkg", daysAgo(1), now));
	});

	it("admits a version older than the cutoff", () => {
		const age = read(config("min-release-age=3"));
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
		const age = read(config("min-release-age=0"));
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
		assert.deepStrictEqual(read(overwritten).exclude, ["a", "c"]);
		assert.isFalse(read(overwritten).admits("bar", daysAgo(1), now));
		for (const value of ['"*,\\#x"', '"*\t"']) {
			const quoted = read(config("min-release-age=7", `min-release-age-exclude=${value}`));
			assert.isFalse(quoted.admits("bar", daysAgo(1), now), value);
		}
	});

	it("a negated entry in npmrc text does not let another package past the wait", () => {
		const age = read(config("min-release-age=7", "min-release-age-exclude=!foo"));
		assert.deepStrictEqual(age.exclude, ["!foo"]);
		assert.isFalse(age.admits("bar", daysAgo(1), now));
		assert.isFalse(age.admits("foo", daysAgo(1), now));
		assert.isTrue(age.admits("bar", daysAgo(8), now));
	});

	it("a negated entry in the environment form does not either", () => {
		const loaded = NpmConfig.fromSourcesResult([{ text: "min-release-age=7" }], {
			npm_config_min_release_age_exclude: "!foo",
		});
		if (Result.isFailure(loaded)) throw new Error("config failed");
		const age = read(loaded.success);
		assert.deepStrictEqual(age.exclude, ["!foo"]);
		assert.isFalse(age.admits("bar", daysAgo(1), now));
	});

	it("each comma-separated entry exempts only what it matches itself", () => {
		const age = read(config("min-release-age=7", "min-release-age-exclude=left-pad, !foo, @scope/*"));
		assert.isTrue(age.admits("left-pad", daysAgo(1), now));
		assert.isTrue(age.admits("@scope/pkg", daysAgo(1), now));
		assert.isFalse(age.admits("bar", daysAgo(1), now));
	});

	it("an empty exclude list exempts nothing", () => {
		const age = NpmReleaseAge.make({ days: Option.some(7), exclude: [] });
		assert.isFalse(age.admits("left-pad", daysAgo(1), now));
	});
});
