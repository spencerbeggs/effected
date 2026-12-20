// Task 2 unit + hardening tests for the balanced-match and brace-expansion
// ports. The engine is pure sync — no Effect in this file.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { assert, describe, it } from "@effect/vitest";
import { balanced } from "../src/internal/balancedMatch.js";
import { escapeSentinels, expand } from "../src/internal/braceExpansion.js";
import { GuardExceeded } from "../src/internal/limits.js";

// minimatch's own brace-expansion, the oracle, is resolved from minimatch's
// location: the workspace root may resolve another copy, or none.
const fromMinimatch = createRequire(createRequire(import.meta.url).resolve("minimatch/package.json"));

const reasonOf = (fn: () => unknown): string => {
	try {
		fn();
	} catch (e) {
		if (e instanceof GuardExceeded) return e.reason;
		throw e;
	}
	throw new Error("expected a GuardExceeded throw");
};

describe("balancedMatch", () => {
	it("finds the first balanced pair", () => {
		assert.deepStrictEqual(balanced("{", "}", "pre{in{nest}}post"), {
			start: 3,
			end: 12,
			pre: "pre",
			body: "in{nest}",
			post: "post",
		});
	});

	it("returns false when there is no balanced pair", () => {
		assert.isFalse(balanced("{", "}", "no close {"));
		assert.isFalse(balanced("{", "}", "no open }"));
		assert.isFalse(balanced("{", "}", "nothing at all"));
	});

	it("handles an empty body", () => {
		assert.deepStrictEqual(balanced("{", "}", "a{}b"), {
			start: 1,
			end: 2,
			pre: "a",
			body: "",
			post: "b",
		});
	});

	it("accepts regexp delimiters", () => {
		const r = balanced(/\{/, /\}/, "x{y}z");
		assert.isObject(r);
		assert.strictEqual(r === false ? "" : r.body, "y");
	});

	it("uses the first-closing pair when delimiters are identical", () => {
		assert.deepStrictEqual(balanced("|", "|", "a|b|c"), {
			start: 1,
			end: 3,
			pre: "a",
			body: "b",
			post: "c",
		});
	});

	it("picks the leftmost outer pair among several", () => {
		const r = balanced("{", "}", "a{b}c{d}e");
		assert.isObject(r);
		assert.strictEqual(r === false ? "" : r.body, "b");
	});

	it("matches multi-character delimiters", () => {
		const r = balanced("<b>", "</b>", "pre<b>bold</b>post");
		assert.isObject(r);
		assert.strictEqual(r === false ? "" : r.body, "bold");
	});

	it("completes fast on a long pathological input (iterative, no guard needed)", () => {
		const long = `${"{".repeat(50_000)}a`;
		assert.isFalse(balanced("{", "}", long));
	});
});

describe("braceExpansion", () => {
	it("expands comma sets", () => {
		assert.deepStrictEqual(expand("a{b,c}d"), ["abd", "acd"]);
	});

	it("expands nested sets", () => {
		assert.deepStrictEqual(expand("a{b,c{d,e}f}g"), ["abg", "acdfg", "acefg"]);
	});

	it("expands cross products", () => {
		assert.deepStrictEqual(expand("{a,b}{c,d}"), ["ac", "ad", "bc", "bd"]);
	});

	it("expands empty members", () => {
		assert.deepStrictEqual(expand("a{b,}c"), ["abc", "ac"]);
	});

	it("expands numeric sequences", () => {
		assert.deepStrictEqual(expand("a{0..3}d"), ["a0d", "a1d", "a2d", "a3d"]);
	});

	it("expands padded sequences", () => {
		assert.deepStrictEqual(expand("{01..03}"), ["01", "02", "03"]);
	});

	it("pads from the endpoints alone, as Bash does: a padded increment pads nothing", () => {
		assert.deepStrictEqual(expand("{1..10..02}"), ["1", "3", "5", "7", "9"]);
		assert.deepStrictEqual(expand("{01..05..2}"), ["01", "03", "05"]);
	});

	it("expands stepped sequences", () => {
		assert.deepStrictEqual(expand("{1..10..3}"), ["1", "4", "7", "10"]);
	});

	it("expands reverse sequences", () => {
		assert.deepStrictEqual(expand("{3..1}"), ["3", "2", "1"]);
	});

	it("expands negative sequences", () => {
		assert.deepStrictEqual(expand("{-1..1}"), ["-1", "0", "1"]);
	});

	it("expands alpha sequences with step", () => {
		assert.deepStrictEqual(expand("{a..e..2}"), ["a", "c", "e"]);
	});

	it("leaves invalid sets unexpanded", () => {
		assert.deepStrictEqual(expand("a{2..}b"), ["a{2..}b"]);
		assert.deepStrictEqual(expand("a{b}c"), ["a{b}c"]);
	});

	it("expands the doubled-brace single-member form", () => {
		assert.deepStrictEqual(expand("x{{a,b}}y"), ["x{a}y", "x{b}y"]);
	});

	it("preserves a leading {} at top level", () => {
		assert.deepStrictEqual(expand("{},a}b"), ["{},a}b"]);
	});

	it("rewrites the a{},b}c shape like Bash", () => {
		assert.deepStrictEqual(expand("a{},b}c"), ["a}c", "abc"]);
	});

	it("does not expand escaped braces", () => {
		assert.deepStrictEqual(expand("\\{a,b\\}"), ["{a,b}"]);
	});

	it("treats escaped commas as literal", () => {
		assert.deepStrictEqual(expand("{a\\,b,c}"), ["a,b", "c"]);
	});

	it("preserves dollar-prefixed brace groups", () => {
		// Built by concatenation: a literal "${...}" in a plain string trips the
		// noTemplateCurlyInString lint, but here it IS the glob syntax under test.
		const dollarGroup = "$" + "{a,b}";
		assert.deepStrictEqual(expand(dollarGroup), [dollarGroup]);
		assert.deepStrictEqual(expand(`${dollarGroup}{c,d}`), [`${dollarGroup}c`, `${dollarGroup}d`]);
	});

	it("returns an empty array for empty input", () => {
		assert.deepStrictEqual(expand(""), []);
	});
});

describe("braceExpansion hardening", () => {
	it("fails typed on nesting past the cap, never a stack overflow", () => {
		// The comma is load-bearing: a comma-free {{{...}}} never recurses upstream
		// (returned unexpanded); comma-bearing nesting descends one expand_ frame
		// per level.
		const bomb = `${"{".repeat(300)}a,b${"}".repeat(300)}`;
		assert.strictEqual(
			reasonOf(() => expand(bomb)),
			"NestingDepthExceeded",
		);
	});

	it("returns a comma-free deep nest unexpanded without recursing (upstream shape)", () => {
		const inert = `${"{".repeat(300)}a${"}".repeat(300)}`;
		assert.deepStrictEqual(expand(inert), [inert]);
	});

	it("fails typed when the expansion budget is exhausted", () => {
		// 2^17 = 131_072 > 100_000
		const bomb = "{a,b}".repeat(17);
		assert.strictEqual(
			reasonOf(() => expand(bomb)),
			"ExpansionBudgetExceeded",
		);
	});

	it("honours a caller-lowered budget", () => {
		assert.strictEqual(
			reasonOf(() => expand("{a,b}{c,d}", { max: 3 })),
			"ExpansionBudgetExceeded",
		);
		assert.lengthOf(expand("{a,b}{c,d}", { max: 4 }), 4);
	});

	it("survives the a{},{},{} exponential-blowup shape (lazy post preserved)", () => {
		const r = expand(`a${"{},".repeat(60)}b`);
		assert.isArray(r); // completing within the test timeout IS the assertion
	});

	it("survives a {a},b} rewrite chain under the cap (for-loop rewrite preserved)", () => {
		assert.isArray(expand(`${"{a},".repeat(200)}b}`));
	});

	it("fails typed, not with a stack overflow, past the sequential-group cap", () => {
		// Each sequential group is one parseCommaParts frame; upstream left this
		// surface unguarded and would recurse 5000 deep here.
		assert.strictEqual(
			reasonOf(() => expand(`${"{a},".repeat(5000)}b}`)),
			"NestingDepthExceeded",
		);
	});

	it("guards nested comma members in expand_", () => {
		const deep = `{a,${"{b,".repeat(300)}c${"}".repeat(300)}}`;
		assert.strictEqual(
			reasonOf(() => expand(deep)),
			"NestingDepthExceeded",
		);
	});

	it("guards parseCommaParts against long sequential group chains", () => {
		// Sequential {x} groups recurse through parseCommaParts on the post side.
		const chain = `{${"{x},".repeat(300)}y}`;
		assert.strictEqual(
			reasonOf(() => expand(chain)),
			"NestingDepthExceeded",
		);
	});

	it("dies on a NaN or non-integer max, programmer error rather than input error", () => {
		assert.throws(() => expand("x{a,b}", { max: Number.NaN }), TypeError);
		assert.throws(() => expand("x{a,b}", { max: 1.5 }), TypeError);
		assert.throws(() => expand("x{a,b}", { max: 0 }), TypeError);
	});

	it("stays fast and exact just under the budget", () => {
		// 2^16 = 65_536 <= 100_000: expands fully, no throw
		const r = expand("{a,b}".repeat(16));
		assert.lengthOf(r, 65_536);
	});
});

describe("brace-expansion 5.1.3 and 5.1.4", () => {
	const oracle = fromMinimatch("brace-expansion") as { readonly expand: (str: string) => Array<string> };
	// Each shape answers `want`, and so does the oracle.
	const parity = (shape: string, want: ReadonlyArray<string>): void => {
		assert.deepStrictEqual(expand(shape), want, shape);
		assert.deepStrictEqual(oracle.expand(shape), want, `oracle: ${shape}`);
	};

	it("keeps a group that does not expand literal and expands the groups after it", () => {
		parity("{a}{1..3}", ["{a}1", "{a}2", "{a}3"]);
		parity("{a},{b}{1..2}", ["{a},{b}1", "{a},{b}2"]);
		parity("x{a}y{b}{c,d}", ["x{a}y{b}c", "x{a}y{b}d"]);
		// Nothing after it expands: the whole string stays literal, as before.
		parity("{a}{b}{c}", ["{a}{b}{c}"]);
	});

	it("closes a group at a later `}` when a top-level `..` comes first, as Bash does", () => {
		parity("{a}..{1..2}}", ["{a}..{1..2}}"]);
		parity("{a}..{1..2}}{x,y}", ["{a}..{1..2}}x", "{a}..{1..2}}y"]);
	});

	it("closes a group with a top-level `..` in its body at its own `}`, skipping the {a},b} rewrite", () => {
		parity("{a..bc},d}{1..2}", ["{a..bc},d}1", "{a..bc},d}2"]);
		parity("{a..bc}..{1..2}}", ["{a..bc}..1}", "{a..bc}..2}"]);
		// A `..` directly before the `}` is no sequence, so the rewrite still runs.
		parity("{a..\\},b}{1,2}", ["a..}1", "a..}2", "b1", "b2"]);
	});

	it("tests for a `$` on the group's own prefix, after a literal group", () => {
		const dollarGroup = "$" + "{b,c}";
		parity(`{a}${dollarGroup}{d,e}`, [`{a}${dollarGroup}d`, `{a}${dollarGroup}e`]);
	});

	it("answers the same with nothing to unescape, with an escape and with a rewrite", () => {
		// The fast path: no backslash and no rewrite, so no result is unescaped.
		parity("plain{a,b}", ["plaina", "plainb"]);
		parity("plain", ["plain"]);
		parity("a\\{b,c}{1..2}", ["a{b,c}1", "a{b,c}2"]);
		parity("{a},b}{1,2}", ["a}1", "a}2", "b1", "b2"]);
	});
});

describe("brace-expansion 5.1.5 and 5.1.6", () => {
	const oracle = fromMinimatch("brace-expansion") as { readonly expand: (str: string) => Array<string> };
	const parity = (shape: string, want: ReadonlyArray<string>): void => {
		assert.deepStrictEqual(expand(shape), want, shape);
		assert.deepStrictEqual(oracle.expand(shape), want, `oracle: ${shape}`);
	};

	it("expands a sequence nested in a group that does not expand, keeping its braces", () => {
		parity("{a{1..2}}", ["{a1}", "{a2}"]);
		parity("x{a{1..2}b}y{c,d}", ["x{a1b}yc", "x{a1b}yd", "x{a2b}yc", "x{a2b}yd"]);
		parity("{a{b{1..3}}}", ["{a{b1}}", "{a{b2}}", "{a{b3}}"]);
		parity("{a{1..2}{c..d}}", ["{a1c}", "{a1d}", "{a2c}", "{a2d}"]);
		parity("{a}{b{1..2}}", ["{a}{b1}", "{a}{b2}"]);
		parity("{a{1..2}..}", ["{a1..}", "{a2..}"]);
	});

	it("keeps literal a nested sequence under a top-level `..`, after a `$`, or that is no sequence", () => {
		parity("{{1..2}..3}", ["{{1..2}..3}"]);
		parity("{a" + "$" + "{1..2}}", ["{a" + "$" + "{1..2}}"]);
		parity("{a{b..}}", ["{a{b..}}"]);
	});

	it("reads a `+` on a sequence endpoint or increment", () => {
		parity("{+1..3}", ["1", "2", "3"]);
		parity("{1..+5..+2}", ["1", "3", "5"]);
	});

	it("bounds a result by its length once unescaped, not by its sentinels", () => {
		// Each escaped comma is one character of output but a sentinel of about 25
		// in the escaped string: 5,000,000 escaped characters, 200,002 unescaped.
		const escapedCommas = "\\,".repeat(100_000);
		const results = expand(`${escapedCommas}{a,b}`);
		assert.deepStrictEqual(results, oracle.expand(`${escapedCommas}{a,b}`));
		assert.lengthOf(results, 2);
		assert.strictEqual(results[0], `${",".repeat(100_000)}a`);
		// The same through a comma set's alternatives: one alternative alone is
		// 5,000,000 escaped characters.
		const longerCommas = "\\,".repeat(200_000);
		const alternatives = expand(`{${longerCommas}a,b}`);
		assert.deepStrictEqual(alternatives, oracle.expand(`{${longerCommas}a,b}`));
		assert.deepStrictEqual(alternatives, [`${",".repeat(200_000)}a`, "b"]);
	});

	it("fails typed on a nested sequence past the nesting guard, where upstream expands it", () => {
		const depth = 300;
		assert.strictEqual(
			reasonOf(() => expand(`${"{a".repeat(depth)}{1..2}${"}".repeat(depth)}`)),
			"NestingDepthExceeded",
		);
	});
});

describe("the escape sentinels", () => {
	// A C0 control or DEL, the characters a bundler may print raw into its output.
	const controls = (text: string): Array<number> =>
		Array.from(text, (char) => char.codePointAt(0) ?? 0).filter((code) => code < 0x20 || code === 0x7f);

	it("hold no control character, so a bundle that prints them raw stays text", () => {
		assert.lengthOf(escapeSentinels, 6);
		for (const sentinel of escapeSentinels) assert.deepStrictEqual(controls(sentinel), [], JSON.stringify(sentinel));
	});

	it("are distinct and each carries its random part", () => {
		assert.strictEqual(new Set(escapeSentinels).size, escapeSentinels.length);
		for (const sentinel of escapeSentinels) assert.match(sentinel, /^\uE000[A-Z]+0\.\d{16}\uE000$/u);
	});

	it("answer as the oracle does for input holding NUL or U+E000", () => {
		const oracle = fromMinimatch("brace-expansion") as { readonly expand: (str: string) => Array<string> };
		const nul = String.fromCodePoint(0);
		const mark = String.fromCodePoint(0xe000);
		for (const shape of [
			`a${nul}{b,c}`,
			`a${mark}{b,c}`,
			`${mark}\\{x,y\\,z}`,
			`${nul}\\{x,y}`,
			`{a${nul},b${mark}}`,
			`{${mark}{a,b}`,
			`{${nul}{a,b}`,
			`{a},${mark}}{1,2}`,
			`x\\\\${mark}{1..3}`,
		]) {
			assert.deepStrictEqual(expand(shape), oracle.expand(shape), JSON.stringify(shape));
		}
	});
});

describe("the oracle's brace-expansion", () => {
	it("is the version the engine is ported from", () => {
		// The engine's header names the brace-expansion release it follows.
		const header = readFileSync(new URL("../src/internal/braceExpansion.ts", import.meta.url), "utf8");
		const ported = /^\/\/ Ported from brace-expansion@(\S+) /.exec(header)?.[1];
		const resolved = (fromMinimatch("brace-expansion/package.json") as { readonly version: string }).version;
		assert.strictEqual(
			resolved,
			ported,
			`minimatch now resolves brace-expansion ${resolved}, but src/internal/braceExpansion.ts is ported from ${ported}. ` +
				`The lockfile moved the oracle. Diff the two brace-expansion releases, port the change into braceExpansion.ts ` +
				`(its port notes say how the deliberate departures sit beside upstream), update the header's version, and update ` +
				`packages/glob/CLAUDE.md and okf/modules/glob.md. Do not change test expectations to match the new oracle.`,
		);
	});
});
