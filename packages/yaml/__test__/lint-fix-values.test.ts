// A lint fix is a style edit: applying it must never change what the
// document parses to. A fix that cannot be applied safely declines: the
// finding is reported and the text is left alone.
//
// Two classes of fix broke that. Fixes computed from line positions landed
// inside scalars while the composer read a bare `\r` as content
// (`YamlLint.fixResult("a: 1\r")` appended `...` to the value `1`). And fixes keyed
// on the lexer's tokens edited what the composer reads as scalar content or
// structure: `colon-spacing` turned `- : 1` into `-: 1` and `- &x : 1` into `- &x: 1`, `hyphen-spacing`
// re-parented the lines below a moved collection, `trailing-spaces` and
// `empty-lines` deleted blank lines of a multi-line plain scalar, and
// `comments-spacing` edited a `#` the composer folds into one.
//
// The rules' own checks are the first line. The second is in `fixResult` itself:
// it composes its output again and withholds whichever fix changed what the
// text composes to, so a case no rule foresaw still keeps its value. The
// last block pins that backstop, on inputs the rules' checks let through.
//
// The same rule over generated documents is in
// `lint-fix-values.property.test.ts`, and how the backstop's work grows is in
// `lint-fix-guard.hostile.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlEdit from "../src/YamlEdit.js";
import * as YamlLint from "../src/YamlLint.js";

const CR = String.fromCodePoint(13);
const LF = String.fromCodePoint(10);

const parsedValue = (text: string): string => {
	const result = Yaml.parseAllResult(text);
	return Result.isSuccess(result) ? JSON.stringify(result.success) : "ERR";
};

// Every built-in rule on with its default options: the default preset plus
// the two document-marker rules it leaves off.
const config = YamlLint.Config.make({
	rules: { ...YamlLint.defaultConfig.rules, "document-start": "error", "document-end": "error" },
});

const fixed = (text: string): string => {
	const result = YamlLint.fixResult(text, YamlLint.builtins, config);
	if (Result.isFailure(result)) throw new Error(`fix failed for ${JSON.stringify(text)}`);
	return result.success;
};

const assertKeepsValue = (text: string): void => {
	const out = fixed(text);
	assert.strictEqual(parsedValue(out), parsedValue(text), `${JSON.stringify(text)} -> ${JSON.stringify(out)}`);
};

describe("YamlLint.fixResult keeps the parsed value", () => {
	it("every built-in rule is enabled", () => {
		const enabled = new Set(Object.keys(config.rules));
		for (const rule of YamlLint.builtins) {
			if (rule.id !== "parse-validity") assert.isTrue(enabled.has(rule.id), rule.id);
		}
	});

	it("document-end does not append its marker to the last scalar of a bare-CR document", () => {
		assert.deepStrictEqual(Yaml.parseResult(`a: 1${CR}`), Result.succeed({ a: 1 }));
		assertKeepsValue(`a: 1${CR}`);
	});

	it("eof-newline counts a trailing bare CR as the final line break, as the composer does", () => {
		const text = `a: 1${CR}b: 2${CR}`;
		const result = YamlLint.fixResult(text, YamlLint.builtins, YamlLint.defaultConfig);
		assert.isTrue(Result.isSuccess(result));
		if (Result.isSuccess(result)) assert.strictEqual(result.success, text);
	});

	it("colon-spacing keeps `- :`, `: :` and `*x :` apart", () => {
		for (const text of ["- : 1\n", "? a\n: : 1\n", "a: &x k\n*x : 1\n"]) assertKeepsValue(text);
	});

	it("colon-spacing keeps the space after an anchor or tag on an empty key", () => {
		// The property found this on `:  ? &x? :`, which the composer now
		// rejects (a block mapping on an implicit key's line). `? &x? : 1` is
		// the same anchor before the same colon in a document that parses.
		for (const text of [
			"- &x : 1\n",
			"? &x? : 1\n",
			"[&x : 1]\n",
			"{&x : 1}\n",
			"- !t : 1\n",
			"[!t : 1]\n",
			"&x : 1\n",
			"!t : 1\n",
			"---\n&x : 1\n",
		]) {
			assertKeepsValue(text);
		}
		// A tag's name is not part of the parsed value, so the text is the witness.
		for (const text of ["? !t :\n", "- !t : 1\n", "? &x :\n", "&x : 1\n", "!t : 1\n"]) {
			assert.include(fixed(text), text.trimEnd(), text);
		}
	});

	it("hyphen-spacing keeps a multi-line collection's column and a folded hyphen", () => {
		for (const text of ["-   a: 1\n    b: 2\n", "-   -\n     1\n", "b\n -  a\n"]) assertKeepsValue(text);
	});

	it("trailing-spaces keeps a blank line of a plain scalar between a bare CR and an LF", () => {
		assertKeepsValue(`a: b${CR} ${LF}  c${LF}`);
	});

	it("empty-lines keeps the blank lines of a multi-line plain scalar, with LF alone", () => {
		assertKeepsValue("a: one\n\n\n\n  two\n");
		assertKeepsValue(`a: one${CR}${CR}${CR}${CR}  two${CR}`);
	});

	it("comments-spacing keeps a # the composer folds into a plain scalar", () => {
		assertKeepsValue("a\n - #b\n");
	});

	it("document-start keeps a root block scalar's explicit indentation", () => {
		assertKeepsValue(">1\n #:a\n");
	});
});

const reportOf = (text: string, rules: ReadonlyArray<YamlLint.Rule> = YamlLint.builtins): YamlLint.FixReport => {
	const result = YamlLint.fixReportResult(text, rules, config);
	if (Result.isFailure(result)) throw new Error(`fix failed for ${JSON.stringify(text)}`);
	return result.success;
};

const named = (diagnostic: YamlLint.Diagnostic): string => `${diagnostic.rule}@${diagnostic.offset}`;

const withheldOf = (report: YamlLint.FixReport): ReadonlyArray<string> =>
	report.withheld.map((entry) => `${entry.reason} ${named(entry.diagnostic)}`);

/** Every withheld fix is still a finding of `run`, on the input and on the fixed text. */
const assertStillReported = (
	text: string,
	report: YamlLint.FixReport,
	rules: ReadonlyArray<YamlLint.Rule> = YamlLint.builtins,
): void => {
	const found = new Set(YamlLint.lint(text, rules, config).map(named));
	for (const entry of report.withheld) assert.isTrue(found.has(named(entry.diagnostic)), named(entry.diagnostic));
	const after = YamlLint.lint(report.text, rules, config);
	for (const entry of report.withheld) {
		if (entry.reason !== "value-change") continue;
		assert.isTrue(
			after.some((d) => d.rule === entry.diagnostic.rule && d.message === entry.diagnostic.message),
			named(entry.diagnostic),
		);
	}
};

describe("YamlLint.fixResult re-composes its output and withholds a fix that changes it", () => {
	// A rule whose fix renames one scalar: a change of value by design.
	const rename: YamlLint.Rule = {
		id: "truthy",
		check: (ctx) =>
			ctx.tokens
				.filter((token) => token.kind === "scalar" && token.text === "OLD")
				.map(
					(token) =>
						new YamlLint.Diagnostic({
							rule: "truthy",
							severity: "error",
							message: "OLD is not allowed",
							offset: token.offset,
							length: token.length,
							line: token.line,
							character: token.character,
							fix: YamlEdit.YamlEdit.make({ offset: token.offset, length: token.length, content: "NEW" }),
						}),
				),
	};
	const withRename = [...YamlLint.builtins.filter((rule) => rule.id !== "truthy"), rename];

	// A rule whose fix leaves the text unparsable.
	const unclose: YamlLint.Rule = {
		id: "truthy",
		check: (ctx) =>
			Array.from(rename.check(ctx, undefined), (d) => {
				const { offset, length } = d;
				return new YamlLint.Diagnostic({ ...d, fix: YamlEdit.YamlEdit.make({ offset, length, content: "[" }) });
			}),
	};
	const withUnclose = [...YamlLint.builtins.filter((rule) => rule.id !== "truthy"), unclose];

	it("keeps the markers and withholds the fix that changes the value", () => {
		const text = "a: OLD";
		const report = reportOf(text, withRename);
		assert.strictEqual(report.text, "---\na: OLD\n...\n");
		assert.deepStrictEqual(report.applied.map(named), ["document-start@0", "document-end@6"]);
		assert.deepStrictEqual(withheldOf(report), ["value-change truthy@3", "overlap eof-newline@6"]);
		assertStillReported(text, report, withRename);
		assert.deepStrictEqual(YamlLint.fixResult(text, withRename, config), Result.succeed(report.text));
	});

	it("applies the safe colon fix and withholds the one that breaks the parse", () => {
		const text = "a:   1\nb: OLD";
		assert.strictEqual(parsedValue("---\na: 1\nb: [\n...\n"), "ERR");
		const report = reportOf(text, withUnclose);
		assert.strictEqual(report.text, "---\na: 1\nb: OLD\n...\n");
		assert.deepStrictEqual(report.applied.map(named), ["document-start@0", "colon-spacing@2", "document-end@13"]);
		assert.deepStrictEqual(withheldOf(report), ["value-change truthy@10", "overlap eof-newline@13"]);
		assertStillReported(text, report, withUnclose);
	});

	it("withholds only the fixes responsible, wherever they sit among the safe ones", () => {
		const lines = Array.from({ length: 64 }, (_, index) => `k${index}:   v`);
		for (const culprits of [[0], [63], [17], [5, 6], [0, 31, 63]]) {
			const text = `${lines.map((line, index) => (culprits.includes(index) ? `k${index}:   OLD` : line)).join(LF)}${LF}`;
			const report = reportOf(text, withRename);
			assert.strictEqual(parsedValue(report.text), parsedValue(text));
			assert.deepStrictEqual(
				report.withheld.map((entry) => `${entry.reason} ${entry.diagnostic.rule}`),
				culprits.map(() => "value-change truthy"),
			);
			// 64 colon fixes and the two markers.
			assert.strictEqual(report.applied.length, 66);
			assert.notInclude(report.text, ":   ");
			assert.include(report.text, "OLD");
			assert.notInclude(report.text, "NEW");
		}
	});

	it("compares anchors and tags, which the parsed value does not show", () => {
		const retag: YamlLint.Rule = {
			id: "truthy",
			check: () => [
				new YamlLint.Diagnostic({
					rule: "truthy",
					severity: "error",
					message: "retag",
					offset: 3,
					length: 2,
					line: 0,
					character: 3,
					fix: YamlEdit.YamlEdit.make({ offset: 3, length: 2, content: "!u" }),
				}),
			],
		};
		const rules = [retag];
		for (const [text, edited] of [
			["a: !t b\n", "a: !u b\n"],
			["a: &t b\n", "a: !u b\n"],
		] as const) {
			assert.strictEqual(
				YamlEdit.applyAll(text, [YamlEdit.YamlEdit.make({ offset: 3, length: 2, content: "!u" })]),
				edited,
			);
			const report = reportOf(text, rules);
			assert.strictEqual(report.text, text);
			assert.deepStrictEqual(withheldOf(report), ["value-change truthy@3"]);
		}
	});

	it("guards an input Yaml.parseAll rejects but fixResult accepts: duplicate keys", () => {
		const text = "a:   OLD\na:   2\n";
		assert.strictEqual(parsedValue(text), "ERR");
		const report = reportOf(text, withRename);
		assert.strictEqual(report.text, "---\na: OLD\na: 2\n...\n");
		assert.deepStrictEqual(withheldOf(report), ["value-change truthy@5"]);
	});

	it("stops looking once its re-parse budget is spent, and withholds what it did not reach", () => {
		// Each document holds one fix that changes the value: more
		// culprits than the budget can single out. 100 is past the 65 that
		// 128 trial compositions can bisect; 400 made each trial four times
		// the work and timed the test out under a loaded full run (#1595).
		const documents = 100;
		const text = `a: OLD${LF}---${LF}`.repeat(documents);
		const report = reportOf(text, withRename);
		assert.strictEqual(parsedValue(report.text), parsedValue(text));
		const reasons = new Set(report.withheld.map((entry) => entry.reason));
		assert.isTrue(reasons.has("value-change"));
		assert.isTrue(reasons.has("unverified"));
		assert.strictEqual(report.applied.length + report.withheld.length, documents + 2);
		assertStillReported(text, report, withRename);
	});
});

// A custom rule computes its own fix, so it can reach outside the text. Such a fix is withheld as one that would
// change what the text composes to, and the other fixes of the run still apply.
describe("a custom rule's fix that reaches outside the text", () => {
	const SOURCE = "a: 1   \n";
	const reaching = (offset: number, length: number): YamlLint.Rule => ({
		id: `outside:${offset},${length}`,
		check: () => [
			new YamlLint.Diagnostic({
				rule: `outside:${offset},${length}`,
				severity: "warning",
				message: "outside",
				offset: 0,
				length: 1,
				line: 0,
				character: 0,
				fix: YamlEdit.YamlEdit.make({ offset, length, content: "\n" }),
			}),
		],
	});
	const cases: ReadonlyArray<readonly [name: string, offset: number, length: number]> = [
		["past the end", 100, 0],
		["ending past the end", 0, 500],
		["at a negative offset", -1, 0],
		["at a negative offset below the first", -5, 2],
		["with a negative length", 3, -1],
		["at a fractional offset", 1.5, 0],
		["at a NaN offset", Number.NaN, 0],
	];

	for (const [name, offset, length] of cases) {
		it(`is withheld and reported when it is ${name}, and the other fixes apply`, () => {
			const rule = reaching(offset, length);
			const rules = [rule, ...YamlLint.builtins];
			const withRule = YamlLint.Config.make({ rules: { ...config.rules, [rule.id]: "warning" } });
			const expected = fixed(SOURCE);
			assert.notStrictEqual(expected, SOURCE, "a built-in fix has work to do");

			const report = Result.getOrThrow(YamlLint.fixReportResult(SOURCE, rules, withRule));
			assert.strictEqual(report.text, expected);
			assert.deepStrictEqual(
				report.withheld.map(({ diagnostic, reason }) => `${diagnostic.rule} ${reason}`),
				[`${rule.id} value-change`],
			);
			assert.strictEqual(Result.getOrThrow(YamlLint.fixResult(SOURCE, rules, withRule)), expected);
		});
	}
});
