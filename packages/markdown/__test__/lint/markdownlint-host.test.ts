// The adapter under a REAL markdownlint, pinned as this package's one
// differential-oracle devDependency (0.42.2, as the vendored source and the
// copy the workspace root's markdownlint-cli2 resolves). It is the differential host: markdownlint
// validates every onError call (line bounds, range bounds, fixInfo bounds) and
// throws on a bad one, applies fixInfo with its own applyFixes, and honours
// inline disable comments, so a mapping bug shows up as markdownlint's
// behaviour, not as our own opinion.
//
// markdownlint is loaded by helpers/markdownlint-oracle.ts, through variable
// specifiers so that no `src/` type ever resolves against markdownlint's
// declarations: the adapter's local types stay a structural subset, checked
// here at runtime by markdownlint's own validation.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import { MD025 } from "../../src/internal/rules/MD025.js";
import { MD041 } from "../../src/internal/rules/MD041.js";
import type * as LintDiagnostic from "../../src/LintDiagnostic.js";
import * as LintRule from "../../src/LintRule.js";
import * as MarkdownEdit from "../../src/MarkdownEdit.js";
import * as MarkdownLint from "../../src/MarkdownLint.js";
import * as MarkdownlintAdapter from "../../src/MarkdownlintAdapter.js";
import type { MarkdownlintResult } from "./helpers/markdownlint-oracle.js";
import { markdownlintLint, oracleApplyFixes, oracleVersion } from "./helpers/markdownlint-oracle.js";
import { changesetRules } from "./rules/index.js";

interface GoldenCase {
	readonly id: number;
	readonly sources: ReadonlyArray<string>;
	readonly markdown: string;
	readonly markdownlint: ReadonlyArray<Omit<MarkdownlintResult, "ruleInformation" | "severity">>;
}

const golden: { readonly cases: ReadonlyArray<GoldenCase> } = JSON.parse(
	readFileSync(join(import.meta.dirname, "fixtures", "changesets", "golden.json"), "utf8"),
);

const lintWith = async (
	text: string,
	rules: ReadonlyArray<LintRule.LintRule>,
	enabled: Readonly<Record<string, unknown>> = {},
): Promise<ReadonlyArray<MarkdownlintResult>> => {
	const config: Record<string, unknown> = { default: false, ...enabled };
	for (const rule of rules) if (!(rule.name in config)) config[rule.name] = true;
	const results = markdownlintLint({
		strings: { input: text },
		customRules: MarkdownlintAdapter.fromRules(rules),
		config,
	});
	return results.input ?? [];
};

const fromMarkdownlint = ({ lineNumber, errorDetail, errorContext, errorRange }: MarkdownlintResult) => ({
	lineNumber,
	errorDetail,
	errorContext,
	errorRange: errorRange === null ? null : [...errorRange],
});

const asResult = (finding: LintDiagnostic.LintDiagnostic) => ({
	lineNumber: finding.lineNumber,
	errorDetail: Option.getOrNull(finding.detail),
	errorContext: Option.getOrNull(finding.context),
	errorRange: Option.match(finding.range, { onNone: () => null, onSome: (range) => [...range] }),
});

// A rule whose findings carry every optional field: the heading's text as
// context, its span as the range, and a fix replacing the `#` run with `##`.
const promoteH1 = LintRule.LintRule.make({
	names: ["promote-h1", "X001"],
	description: "Level-1 headings become level-2",
	tags: ["test"],
	information: "https://example.com/rules/promote-h1",
	check: (context, report) => {
		for (const heading of context.document.findAll("heading")) {
			if (heading.depth !== 1) continue;
			const start = heading.position.start.offset;
			report(
				context.diagnostic({
					at: heading,
					detail: "Use ##",
					context: context.mapping.lineText(context.mapping.nodeLineNumber(heading)),
					range: true,
					fix: { offset: start, length: 1, content: "##" },
				}),
			);
		}
	},
});

// Reports on the frontmatter node itself, with a whole-line delete of its
// first value line.
const frontmatterRule = LintRule.LintRule.make({
	names: ["frontmatter-note"],
	description: "Notes the frontmatter block",
	tags: ["test"],
	check: (context, report) => {
		for (const frontmatter of Option.toArray(context.frontmatter)) {
			const valueLine = context.mapping.lineText(2);
			const offset = context.source.indexOf(valueLine);
			report(
				context.diagnostic({
					at: { offset, length: valueLine.length },
					detail: `frontmatter of ${frontmatter.lineCount} lines`,
					range: true,
					fix: { offset, length: valueLine.length + 1, content: "" },
				}),
			);
		}
	},
});

describe("MarkdownlintAdapter under markdownlint", () => {
	it("loads a real markdownlint", () => {
		// No version pin here: the devDependency's exact pin is the one
		// place the oracle's version is set, and the corpus is captured
		// from the vendored source of that version. The support window is stated in
		// the README; this asserts only that the oracle is present.
		assert.match(oracleVersion(), /^\d+\.\d+\.\d+/);
	});

	describe("is byte-identical to systems' markdownlint rules on the golden corpus", () => {
		it("covers the whole corpus", () => {
			assert.strictEqual(golden.cases.length, 113);
		});
		for (const entry of golden.cases) {
			it(`case ${entry.id}: ${entry.sources[0] ?? ""}`, async () => {
				const results = await lintWith(entry.markdown, changesetRules);
				assert.deepStrictEqual(
					// markdownlint's own additions — `ruleInformation` and the
					// configured `severity` — are host configuration, not rule
					// output, and the golden does not carry them.
					results.map(({ ruleInformation: _information, severity: _severity, ...result }) => result),
					[...entry.markdownlint],
				);
			});
		}
	});

	it("reports the same findings as the programmatic host, renumbered by markdownlint itself", async () => {
		const text = "---\ntitle: x\n---\n\n# One\n\nBody\n\n# Two\n";
		const results = await lintWith(text, [promoteH1]);
		const programmatic = MarkdownLint.lint(text, [promoteH1]);
		assert.lengthOf(results, 2);
		assert.deepStrictEqual(results.map(fromMarkdownlint), programmatic.map(asResult));
		assert.deepStrictEqual(
			results.map((result) => result.lineNumber),
			[5, 9],
		);
		assert.strictEqual(results[0]?.ruleInformation, "https://example.com/rules/promote-h1");
		assert.deepStrictEqual(results[0]?.errorRange, [1, 5]);
	});

	it("markdownlint applies the mapped fixInfo exactly as MarkdownEdit.applyAll applies the kit edit", async () => {
		for (const text of [
			"# One\n\nBody\n\n# Two\n",
			"# One\r\n\r\nBody\r\n\r\n# Two\r\n",
			"---\ntitle: x\n---\n\n# One\n\nBody\n",
			"Intro with *é* and 😀\n\n# Ünïcödé 😀\n",
		]) {
			const results = await lintWith(text, [promoteH1]);
			const edits = MarkdownLint.lint(text, [promoteH1]).flatMap((finding) => Option.toArray(finding.edit));
			assert.isAbove(results.length, 0, JSON.stringify(text));
			assert.strictEqual(oracleApplyFixes(text, results), MarkdownEdit.applyAll(text, edits), JSON.stringify(text));
		}
	});

	it("reports a finding inside the front matter with frontMatter numbering, and its whole-line delete applies", async () => {
		const text = "---\ntitle: x\nlayout: y\n---\n\n## Features\n";
		const results = await lintWith(text, [frontmatterRule]);
		assert.lengthOf(results, 1);
		assert.strictEqual(results[0]?.lineNumber, 2);
		// markdownlint's own count: its closing fence swallows the blank line after it.
		assert.strictEqual(results[0]?.errorDetail, "frontmatter of 5 lines");
		assert.deepStrictEqual(results[0]?.errorRange, [1, 8]);
		assert.deepStrictEqual(results[0]?.fixInfo, { deleteCount: -1 });
		assert.strictEqual(oracleApplyFixes(text, results), "---\nlayout: y\n---\n\n## Features\n");
	});

	it("honours markdownlint's inline disable comments", async () => {
		const results = await lintWith("<!-- markdownlint-disable-next-line promote-h1 -->\n# One\n\n# Two\n", [promoteH1]);
		assert.deepStrictEqual(
			results.map((result) => result.lineNumber),
			[4],
		);
	});

	it("parses each file once, however many adapted rules run over it", async () => {
		const documents = new Set<unknown>();
		const seeing = (name: string) =>
			LintRule.LintRule.make({
				names: [name],
				description: "Records the document it saw",
				tags: ["test"],
				check: (context) => {
					documents.add(context.document);
				},
			});
		await lintWith("# a\n", [seeing("seen-a"), seeing("seen-b"), seeing("seen-c")]);
		assert.strictEqual(documents.size, 1);
		await lintWith("# a\n", [seeing("seen-d")]);
		assert.strictEqual(documents.size, 2);
	});

	it("reports a document nested past the hardening cap once per rule, as the programmatic host does", async () => {
		const bomb = `${"> ".repeat(300)}deep\n`;
		const results = await lintWith(bomb, changesetRules);
		assert.lengthOf(results, changesetRules.length);
		for (const result of results)
			assert.match(result.errorDetail ?? "", /^Markdown parse failed: NestingDepthExceeded/);
		assert.deepStrictEqual(
			[...results].map((result) => result.errorDetail).sort(),
			MarkdownLint.lint(bomb, changesetRules)
				.map((finding) => Option.getOrNull(finding.detail))
				.sort(),
		);
	});

	it("forwards a named span on another line than the finding without markdownlint rejecting the range", async () => {
		const text = "# H\n\nA much longer paragraph line here\n";
		const crossRange = LintRule.LintRule.make({
			names: ["cross-range"],
			description: "Reports at the heading, underlining the paragraph",
			tags: ["test"],
			check: (context, report) => {
				const heading = Option.getOrThrow(context.document.find("heading"));
				const paragraph = Option.getOrThrow(context.document.find("paragraph"));
				report(context.diagnostic({ at: heading, range: { offset: paragraph.position.start.offset + 10, length: 5 } }));
				report(context.diagnostic({ at: heading, range: { offset: heading.position.start.offset + 2, length: 1 } }));
			},
		});
		const results = await lintWith(text, [crossRange]);
		assert.deepStrictEqual(
			results.map(({ lineNumber, errorRange }) => ({ lineNumber, errorRange })),
			[
				{ lineNumber: 1, errorRange: null },
				{ lineNumber: 1, errorRange: [3, 1] },
			],
		);
		assert.deepStrictEqual(results.map(fromMarkdownlint), MarkdownLint.lint(text, [crossRange]).map(asResult));
	});

	it("agrees with the programmatic host on a BOM-prefixed file", async () => {
		const text = "\uFEFF# Title\n\n# Again\n";
		const results = await lintWith(text, [promoteH1]);
		assert.lengthOf(results, 2);
		assert.deepStrictEqual(results.map(fromMarkdownlint), MarkdownLint.lint(text, [promoteH1]).map(asResult));
	});

	it("reports kit edits against the original BOM-prefixed text, and they apply as markdownlint's fixes do", async () => {
		// The BOM fixture: the first finding is on line 1, behind the mark.
		for (const text of ["﻿# Title\n\n# Again\n", "﻿\n# Late\n\nBody\n", "﻿---\ntitle: x\n---\n\n# One\n"]) {
			const edits = MarkdownLint.lint(text, [promoteH1]).flatMap((finding) => Option.toArray(finding.edit));
			assert.isAbove(edits.length, 0, JSON.stringify(text));
			// Every edit addresses the original text: it lands on the `#`.
			for (const edit of edits) assert.strictEqual(text.slice(edit.offset, edit.offset + edit.length), "#");
			const results = await lintWith(text, [promoteH1]);
			// markdownlint's applyFixes works on the string it is handed; hand it
			// the text without the mark, as markdownlint itself lints it.
			const bare = text.slice(1);
			assert.strictEqual(
				MarkdownEdit.applyAll(text, edits),
				`﻿${oracleApplyFixes(bare, results)}`,
				JSON.stringify(text),
			);
		}
	});

	it("keeps BOM edits exact for an insertion at offset 0, a BOM-only file, CRLF and a non-leading U+FEFF", async () => {
		const insertAtStart = LintRule.LintRule.make({
			names: ["insert-at-start"],
			description: "Inserts at the start of the text",
			tags: ["test"],
			check: (context, report) => {
				report(
					context.diagnostic({
						at: { offset: 0, length: 0 },
						detail: "Insert",
						fix: { offset: 0, length: 0, content: "INS" },
					}),
				);
			},
		});
		// One rule at a time: markdownlint drops a fix that collides with another
		// at the same column, which is its conflict policy, not BOM handling.
		for (const rules of [[insertAtStart], [promoteH1]]) {
			for (const text of ["\uFEFF# T\n", "\uFEFF", "\uFEFF# T\r\n\r\n# U\r\n", "# T\n\n\uFEFFx\n# U\n"]) {
				const edits = MarkdownLint.lint(text, rules).flatMap((finding) => Option.toArray(finding.edit));
				// Only the insertion rule always has something to say; a heading
				// rule has no edit on a file with no heading.
				if (rules[0] === insertAtStart) assert.isAbove(edits.length, 0, JSON.stringify(text));
				const lead = text.startsWith("\uFEFF") ? 1 : 0;
				// An insertion at offset 0 of the bare text lands after the mark;
				// a non-leading U+FEFF never shifts anything.
				for (const edit of edits) assert.isAtLeast(edit.offset, lead, JSON.stringify(text));
				const results = await lintWith(text, rules);
				const bare = text.slice(lead);
				assert.strictEqual(
					MarkdownEdit.applyAll(text, edits),
					text.slice(0, lead) + oracleApplyFixes(bare, results),
					JSON.stringify(text),
				);
			}
		}
	});

	it("accepts every adapted rule's metadata through markdownlint's own custom-rule validation", async () => {
		const results = markdownlintLint({
			strings: { input: "# x\n" },
			customRules: MarkdownlintAdapter.fromRules([...changesetRules, promoteH1, frontmatterRule]),
			config: { default: true },
		});
		assert.isDefined(results.input);
	});

	// Recorded divergence "the adapter reads the masked comment": markdownlint hands a custom rule the masked
	// text, so a comment that is not one to markdownlint (its body ends in `-`) reads as a comment to an adapted
	// rule. The ported rules are adapted under other names, as a custom rule may not reuse a built-in's.
	it("reads a comment whose body ends in a dash as a comment, where markdownlint's MD025 and MD041 do not", async () => {
		const adapted = (rule: LintRule.LintRule, name: string) =>
			LintRule.LintRule.make({ names: [name], description: rule.description, tags: ["test"], check: rule.check });
		const rules = [adapted(MD025, "X025"), adapted(MD041, "X041")];
		const found = async (text: string) =>
			(await lintWith(text, rules, { MD025: true, MD041: true })).map(
				(result) => `${result.ruleNames[0]}:${result.lineNumber}`,
			);
		assert.deepStrictEqual(await found("<!-- a --->\n\n# Title\n"), ["MD041:1"]);
		assert.deepStrictEqual(await found("<!-- a --->\n\n# One\n\n# Two\n"), ["MD041:1", "X025:5"]);
		// Controls: a well-formed comment reads as one to both, so neither host reports; and the adapted rules do
		// report, beside markdownlint's, where the document opens with text.
		assert.deepStrictEqual(await found("<!-- a -->\n\n# Title\n"), []);
		assert.deepStrictEqual(await found("text\n\n# One\n\n# Two\n"), ["MD041:1", "X041:1"]);
	});
});
