// MarkdownLint.fixReport: applyFixes with the fixes that lose content withheld. The first group is markdownlint's own
// fixes that do; each asserts what applyFixes makes of them too, so the loss is on record and the check is not vacuous.

import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import { MD009 } from "../../src/internal/rules/MD009.js";
import { MD010 } from "../../src/internal/rules/MD010.js";
import { MD011 } from "../../src/internal/rules/MD011.js";
import { MD029 } from "../../src/internal/rules/MD029.js";
import { MD037 } from "../../src/internal/rules/MD037.js";
import { MD047 } from "../../src/internal/rules/MD047.js";
import { MD053 } from "../../src/internal/rules/MD053.js";
import { MD054 } from "../../src/internal/rules/MD054.js";
import type { LintConfigRecord } from "../../src/LintConfig.js";
import { LintRule } from "../../src/LintRule.js";
import type { MarkdownLintFixOptions, MarkdownLintFixReport } from "../../src/MarkdownLint.js";
import { MarkdownLint } from "../../src/MarkdownLint.js";

const fix = (
	source: string,
	rules: ReadonlyArray<LintRule>,
	config: LintConfigRecord = { default: true },
): { readonly unchecked: string; readonly text: string; readonly withheld: ReadonlyArray<string> } => {
	const findings = MarkdownLint.lint(source, rules, { config });
	const report = MarkdownLint.fixReport(source, findings);
	return { unchecked: MarkdownLint.applyFixes(source, findings), text: report.text, withheld: summary(report) };
};

const summary = (report: MarkdownLintFixReport): ReadonlyArray<string> =>
	report.withheld.map(({ diagnostic, reason }) => `${diagnostic.ruleNames[0]} ${diagnostic.lineNumber} ${reason}`);

// The source with `from` replaced by `to` as the only fix, checked.
const replacing = (source: string, from: string, to: string, options?: MarkdownLintFixOptions) => {
	const offset = source.indexOf(from);
	assert.isAtLeast(offset, 0, `${JSON.stringify(from)} is in the source`);
	// A rule's offsets start after a byte order mark.
	const at = { offset: offset - (source.charCodeAt(0) === 0xfeff ? 1 : 0), length: from.length };
	const rule = LintRule.make({
		names: ["replace-probe"],
		description: "Replaces one span",
		tags: ["probe"],
		check: (context, report) => report(context.diagnostic({ at, fix: { ...at, content: to } })),
	});
	const report = MarkdownLint.fixReport(source, MarkdownLint.lint(source, [rule], options), options);
	return { ...report, kept: report.withheld.length === 0 };
};

describe("MarkdownLint.fixReport over markdownlint's own fixes", () => {
	it("withholds MD010's when they make a code block prose, and applies the rest", () => {
		const source = "a\tb\n\n\tcode();\n\n    more\tcode\n";
		const fixed = fix(source, [MD010]);
		assert.strictEqual(fixed.unchecked, "a b\n\n code();\n\n    more code\n", "the loss");
		assert.strictEqual(fixed.text, "a b\n\n\tcode();\n\n    more code\n");
		assert.deepStrictEqual(fixed.withheld, ["MD010 3 content-change"]);
	});

	it("withholds MD029's when the number it writes cannot start a list there", () => {
		const source = "- Item\n  1. Item\n";
		const fixed = fix(source, [MD029], { MD029: { style: "zero" } });
		assert.strictEqual(fixed.unchecked, "- Item\n  0. Item\n", "the loss: `0. Item` is text");
		assert.strictEqual(fixed.text, source);
		assert.deepStrictEqual(fixed.withheld, ["MD029 2 content-change"]);
	});

	it("withholds MD037's when it joins two words", () => {
		const source = "words* with asterisks* after\n";
		const fixed = fix(source, [MD037]);
		assert.strictEqual(fixed.unchecked, "words*with asterisks* after\n", "the loss");
		assert.strictEqual(fixed.text, source);
		assert.deepStrictEqual(fixed.withheld, ["MD037 1 content-change"]);
	});

	it("withholds MD054's when an escape it doubles closes the label or changes the destination", () => {
		const config = { MD054: { full: false } };
		for (const [source, unchecked] of [
			["[a \\] b][ref]\n\n[ref]: /u\n", "[a \\\\] b](/u)\n\n[ref]: /u\n"],
			["![a \\] b][ref]\n\n[ref]: /u\n", "![a \\\\] b](/u)\n\n[ref]: /u\n"],
			["[a][ref]\n\n[ref]: /u\\(v\\)\n", "[a](/u\\\\(v\\\\))\n\n[ref]: /u\\(v\\)\n"],
		] as const) {
			const fixed = fix(source, [MD054], config);
			assert.strictEqual(fixed.unchecked, unchecked, "the loss");
			assert.strictEqual(fixed.text, source);
			assert.deepStrictEqual(fixed.withheld, ["MD054 1 content-change"]);
		}
	});

	it("applies fixes that move content between forms a reader reads alike", () => {
		for (const [source, rules, expected, config] of [
			["(text)[https://example.com/u]\n", [MD011], "[text](https://example.com/u)\n", undefined],
			[
				"[https://example.com](https://example.com)\n",
				[MD054],
				"<https://example.com>\n",
				{ MD054: { url_inline: false } },
			],
			["# T\n\n[unused]: /u\n[^unused]: Words nobody reads\n", [MD053], "# T\n\n", undefined],
			["a  \nb   \nc", [MD009, MD047], "a  \nb\nc\n", undefined],
		] as const) {
			const fixed = fix(source, rules, config);
			assert.deepStrictEqual([fixed.text, fixed.withheld], [expected, []]);
			assert.strictEqual(fixed.text, fixed.unchecked);
		}
	});
});

describe("MarkdownLint.fixReport's invariant", () => {
	it("withholds a fix that drops, changes, adds or reorders words", () => {
		for (const [from, to] of [
			["two", ""],
			["two", "2"],
			["two", "two more"],
			["one two", "two one"],
			["one two", "onetwo"],
		] as const) {
			const { text, withheld } = replacing("one two three\n", from, to);
			assert.strictEqual(text, "one two three\n", `${from} to ${to}`);
			assert.strictEqual(withheld[0]?.reason, "content-change");
		}
	});

	it("withholds a fix that turns text of one kind into another", () => {
		assert.isFalse(replacing("a\n\nb\n", "b", "    b").kept, "prose to a code block");
		assert.isFalse(replacing("a\n\n    b\n", "    b", "b").kept, "a code block to prose");
		assert.isFalse(replacing("a `b` c\n", "`b`", "b").kept, "inline code to prose");
		assert.isFalse(replacing("a <b> c\n", "<b>", "\\<b>").kept, "raw HTML to prose");
		assert.isFalse(replacing("```ts\nx\n```\n", "ts", "js").kept, "an info string");
	});

	it("withholds a fix that loses a link, or sends one elsewhere", () => {
		assert.isFalse(replacing("[a](/u)\n", "[a](/u)", "[a] /u").kept, "the same words, no link");
		assert.isFalse(replacing("[a](/u(v))\n", "(v)", "\\\\(v\\\\)").kept, "the same words, another URL");
		assert.isFalse(replacing("![a](/u)\n", "!", "").kept, "an image made a link");
		assert.isFalse(replacing("[a][r]\n\n[r]: /u\n", "[r]: /u", "").kept, "its definition gone");
		assert.isTrue(replacing("[a](#Frag)\n", "#Frag", "#frag").kept, "a fragment's case");
		assert.isTrue(replacing("[a][r]\n\n[r]: /u\n", "[a][r]", "[a](/u)").kept, "a reference made inline");
	});

	it("withholds a fix to front matter or a comment, and not one to the blank line after front matter", () => {
		const source = "---\ntitle: T\n---\n\n<!-- note -->\n\ntext\n";
		assert.isFalse(replacing(source, "title", "name").kept);
		assert.isFalse(replacing(source, "note", "other").kept, "read unmasked");
		assert.isTrue(replacing(source, "---\n\n<", "---\n<").kept);
		// Without the front matter setting the block is markdown, and is still read for its words.
		assert.isFalse(replacing(source, "title", "name", { frontmatter: false }).kept);
	});

	it("does not compare structure, punctuation, case or white space", () => {
		assert.isTrue(replacing("#Title\n", "#", "# ").kept);
		assert.isTrue(replacing("- a\n+ b\n", "+", "-").kept);
		assert.isTrue(replacing("# Title.\n", ".", "").kept);
		assert.isTrue(replacing("javascript\n", "javascript", "JavaScript").kept);
		assert.isTrue(replacing("a   b\n", "   ", " ").kept);
	});

	it("reads the source in the dialect it was linted with", () => {
		// A bare `www.` is a link under gfm and text under commonmark.
		const source = "see www.example.com now\n";
		assert.isFalse(replacing(source, "www", "`www`").kept);
		assert.isFalse(replacing(source, "www.", "www\\.").kept, "gfm loses the literal autolink");
		assert.isTrue(replacing(source, "www.", "www\\.", { dialect: "commonmark" }).kept, "no link to lose");
	});
});

describe("MarkdownLint.fixReport", () => {
	it("is applyFixes when nothing is withheld, a byte order mark and mixed endings included", () => {
		for (const source of ["\uFEFFa \r\nb\t\n\n\n", "a \rb", "", "---\na: 1\n---\n\n# T \n"]) {
			const findings = MarkdownLint.lint(source, [MD009, MD010, MD047]);
			const report = MarkdownLint.fixReport(source, findings);
			assert.deepStrictEqual(report, { text: MarkdownLint.applyFixes(source, findings), withheld: [] });
		}
	});

	it("addresses edits past a byte order mark", () => {
		assert.strictEqual(replacing("\uFEFF# T\n\none  two\n", "  ", " ").text, "\uFEFF# T\n\none two\n");
		assert.isFalse(replacing("\uFEFF# T\n\none two\n", "two", "2").kept);
	});

	it("reports the withheld findings in the order they were given, the text being independent of it", () => {
		const source = "\tone\n\ntext\n\n\ttwo\n\na\tb\n";
		const findings = MarkdownLint.lint(source, [MD010]);
		const given = MarkdownLint.fixReport(source, findings);
		const reversed = MarkdownLint.fixReport(source, [...findings].reverse());
		assert.strictEqual(given.text, "\tone\n\ntext\n\n\ttwo\n\na b\n");
		assert.strictEqual(reversed.text, given.text);
		assert.deepStrictEqual(summary(given), ["MD010 1 content-change", "MD010 5 content-change"]);
		assert.deepStrictEqual(summary(reversed), [...summary(given)].reverse());
	});

	it("leaves a finding with no fix out of the report", () => {
		const findings = MarkdownLint.lint("\tone\n", [MD010]).map((finding) => ({ ...finding, edit: Option.none() }));
		assert.lengthOf(findings, 1);
		assert.deepStrictEqual(MarkdownLint.fixReport("\tone\n", findings), { text: "\tone\n", withheld: [] });
	});

	it("withholds as unverified past its trial budget, and still returns text it checked", () => {
		// Every fix loses content, so each takes trials of its own: 300 of them outrun the 128 allowed.
		const source = "text\n\n\tcode\n\n".repeat(300);
		const { text, withheld } = MarkdownLint.fixReport(source, MarkdownLint.lint(source, [MD010]));
		assert.strictEqual(text, source);
		assert.lengthOf(withheld, 300);
		assert.deepStrictEqual([...new Set(withheld.map((fix) => fix.reason))].sort(), ["content-change", "unverified"]);
	});

	it("withholds every fix of a source the parser refuses", () => {
		const source = `${"> ".repeat(2_000)}one\n`;
		const { text, withheld } = replacing(source, "one", "two");
		assert.strictEqual(text, source);
		// The refused lint reports no fix of its own, so a finding is made on a source that parses.
		assert.deepStrictEqual(withheld, []);
		const [finding] = MarkdownLint.lint("\ta\n", [MD010]);
		assert.isDefined(finding);
		assert.strictEqual(MarkdownLint.fixReport(source, [finding]).withheld[0]?.reason, "unverified");
	});
});

// A custom rule computes its own fix, so it can reach outside the text. Such a fix is never applied: `fixReport`
// withholds it as one that would lose content, and the other fixes of the run still apply.
describe("a custom rule's fix that reaches outside the text", () => {
	const reaching = (offset: number, length: number): LintRule =>
		LintRule.make({
			names: ["outside-probe"],
			description: "Reports a fix outside the text",
			tags: ["probe"],
			check: (context, report) =>
				report(context.diagnostic({ at: { offset: 0, length: 1 }, fix: { offset, length, content: "\n" } })),
		});
	const cases: ReadonlyArray<readonly [name: string, offset: number, length: number]> = [
		["past the end", 100, 0],
		["one past the end", 14, 0],
		["ending past the end", 2, 500],
		["at a negative offset", -1, 0],
		["at a negative offset below the first", -5, 2],
		["with a negative length", 3, -1],
		["at a fractional offset", 1.5, 0],
		["at a NaN offset", Number.NaN, 0],
	];

	for (const bom of ["", "\uFEFF"]) {
		for (const [name, offset, length] of cases) {
			it(`is withheld when it is ${name}${bom === "" ? "" : ", after a byte order mark"}`, () => {
				const source = `${bom}# a\n\ntext   \n`;
				const expected = `${bom}# a\n\ntext\n`;
				const findings = MarkdownLint.lint(source, [reaching(offset, length), MD009]);
				assert.sameMembers(
					findings.map((finding) => finding.ruleNames[0]),
					["outside-probe", "MD009"],
				);
				// The refused fix stays on the finding as its `edit`, and markdownlint's own form of it is not made.
				const refused = findings.find((finding) => finding.ruleNames[0] === "outside-probe");
				assert.isTrue(refused !== undefined && Option.isSome(refused.edit), "the finding keeps its edit");
				assert.isTrue(refused !== undefined && Option.isNone(refused.fixInfo), "the finding has no fixInfo");
				const report = MarkdownLint.fixReport(source, findings);
				assert.strictEqual(report.text, expected);
				assert.deepStrictEqual(summary(report), ["outside-probe 1 content-change"]);
				assert.strictEqual(MarkdownLint.applyFixes(source, findings), expected);
			});
		}
	}
});
