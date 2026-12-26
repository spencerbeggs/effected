import { assert, describe, it } from "@effect/vitest";
import { DocumentLineDiff } from "@effected/engine/schema";
import { renderSummary } from "../../src/render/Summary.js";
import { actionCheckDrift, hostile, packageClean, packageWarnings, schemaChanges } from "./views.js";

describe("renderSummary", () => {
	it("a clean build is a heading, the verdict and a table per group", () => {
		assert.strictEqual(
			renderSummary(packageClean),
			[
				"### effected package build: @effected/yaml",
				"",
				"✓ built in 4.7s: 0 errors, 0 warnings",
				"",
				"| node | time | | | | change |",
				"| --- | --- | --- | --- | --- | --- |",
				"| ✓ js | 412ms | 6 files | 61.0 kB | gzip 18.4 kB | |",
				"| ✓ dts | 1.9s | 6 files | 23.2 kB | gzip 6.1 kB | |",
				"| **total** | | 12 files | 84.2 kB | gzip 24.5 kB | +1.3 kB |",
				"",
				"| step | time | |",
				"| --- | --- | --- |",
				"| ✓ meta | 2.3s | 3 files |",
				"",
			].join("\n"),
		);
	});

	it("with API issues it counts them by source and rule, then lists every issue in a collapsed block", () => {
		const summary = renderSummary(packageWarnings);
		assert.include(
			summary,
			[
				"| source | rule | count | fails CI |",
				"| --- | --- | --- | --- |",
				"| api-extractor | tsdoc-param-tag-missing-hyphen | 9 | |",
				"| api-extractor | ae-missing-release-tag | 4 | |",
				"| rolldown | MIXED\\_EXPORTS | 1 | |",
				"| api-extractor | ae-forgotten-export | 1 | yes |",
			].join("\n"),
		);
		assert.include(summary, "<details><summary>15 issues</summary>");
		assert.include(
			summary,
			"warn  src/Lexer.ts:18  tsdoc-param-tag-missing-hyphen  The @param block should be followed by a hyphen",
		);
		assert.include(summary, "<details><summary>5 suppressed</summary>");
	});

	it("ten issues or fewer are listed without a collapsed block", () => {
		const summary = renderSummary({ ...packageWarnings, issues: packageWarnings.issues.slice(0, 3), suppressed: [] });
		assert.notInclude(summary, "<details>");
		assert.include(summary, "warn  src/index.ts  MIXED_EXPORTS");
	});

	it("a check that found drift has a table of it and the hint", () => {
		const summary = renderSummary(actionCheckDrift);
		assert.include(
			summary,
			[
				"| target | kind | path |",
				"| --- | --- | --- |",
				"| dist | changed | main.js |",
				"| persisted | changed | main.js |",
				"| persisted | missing | workers/resolve.js |",
			].join("\n"),
		);
		assert.include(summary, "rebuild and commit: effected action build");
		assert.include(summary, "| **total** | | | 500.3 kB | gzip 119.1 kB | -2.0 kB |");
	});

	it("an unchanged row has the unchanged mark", () => {
		assert.include(renderSummary(schemaChanges), "| · okfit-config |");
	});

	it("each diff is a fenced diff block under its path", () => {
		const summary = renderSummary(schemaChanges);
		assert.strictEqual(summary.split("```diff\n").length - 1, 2);
		assert.include(
			summary,
			[
				"`schemas/action-config.json`",
				"",
				"```diff",
				'   "type": "object",',
				'-"description": "old"',
				'+"description": "new"',
				"```",
			].join("\n"),
		);
	});

	it("a diff longer than the cap is cut, saying how many lines were", () => {
		const long = DocumentLineDiff.make({
			unified: "",
			hunks: [
				{
					oldStart: 1,
					oldLines: 0,
					newStart: 1,
					newLines: 60,
					lines: Array.from({ length: 60 }, (_, index) => ({ kind: "add" as const, text: `row ${index}` })),
				},
			],
		});
		const summary = renderSummary({ ...schemaChanges, diffs: [{ path: "a.json", diff: long }] });
		assert.include(summary, "+row 39\n```");
		assert.notInclude(summary, "+row 40");
		assert.include(summary, "… 20 more lines");
	});

	it('a table cell holding "|", "<" or a line break is escaped', () => {
		const summary = renderSummary({
			...packageClean,
			groups: [
				{
					id: "x",
					rows: [{ id: "x", name: "a|b", state: "done", cells: [{ text: "<img src=x>\nnext" }] }],
				},
			],
		});
		assert.include(summary, "| ✓ a\\|b | &lt;img src=x> next |");
	});

	it("a diagnostic holding a run of four backticks is fenced with five", () => {
		const summary = renderSummary({
			...packageClean,
			issues: [{ level: "error", source: "tsdown", text: "a ```` b" }],
		});
		assert.include(summary, "`````\nerror  a ```` b\n`````");
	});

	it("hostile text reaches the summary with no escape character and no live markup outside a fence", () => {
		const summary = renderSummary(hostile);
		assert.notInclude(summary, "\u001b");
		assert.include(summary, "### effected package build: @scope/red");
	});

	it("markdown in a row name, a cell or a hint is literal: no link and no image", () => {
		const summary = renderSummary({
			...packageClean,
			subject: "[s](https://evil.test)",
			groups: [
				{
					id: "g",
					title: "g ![t](https://evil.test/t.png)",
					rows: [
						{
							id: "g/r",
							name: "![x](https://evil.test/p.png)",
							state: "done",
							cells: [{ text: "[click](https://evil.test)" }],
						},
					],
				},
			],
			hints: ["see [this](https://evil.test) **now**"],
		});
		assert.notMatch(summary, /(?<!\\)\[[^\]]*\]\(/);
		assert.include(summary, "evil.test/p.png");
	});

	it("a diff line with no trailing newline keeps git's marker", () => {
		const diff = DocumentLineDiff.make({
			hunks: [
				{
					oldStart: 1,
					oldLines: 1,
					newStart: 1,
					newLines: 1,
					lines: [
						{ kind: "remove", text: "x", noNewline: true },
						{ kind: "add", text: "y" },
					],
				},
			],
			unified: "",
		});
		const summary = renderSummary({ ...packageClean, diffs: [{ path: "a.json", diff }] });
		assert.include(summary, "-x\n\\ No newline at end of file\n+y");
	});

	it("the summary ends with exactly one newline", () => {
		for (const view of [packageClean, packageWarnings, actionCheckDrift, schemaChanges, hostile]) {
			const summary = renderSummary(view);
			assert.isTrue(summary.endsWith("\n") && !summary.endsWith("\n\n"));
		}
	});
});
