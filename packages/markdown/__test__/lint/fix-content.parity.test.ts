// @module-tag parity
// Which of the ported rules' fixes lose content, over the upstream fixture corpus: `fixReport` withholds from five
// rules and no other. A rule whose fix starts to lose content shows up here, and so does one the check wrongly stops.

import { assert, describe, it } from "@effect/vitest";
import { Corpus } from "@effected/testing";
import { Result } from "effect";
import * as LintRule from "../../src/LintRule.js";
import * as LintRules from "../../src/LintRules.js";
import * as Markdown from "../../src/Markdown.js";
import * as MarkdownDocument from "../../src/MarkdownDocument.js";
import * as MarkdownLint from "../../src/MarkdownLint.js";
import { DIFFERENTIAL_TIMEOUT, corpus } from "./helpers/differential.js";

// Settings for the two rules that fix little or nothing under their defaults.
const SETTINGS: Readonly<Record<string, unknown>> = {
	MD044: { names: ["JavaScript", "GitHub", "markdownlint"] },
	MD054: { full: false, collapsed: false, shortcut: false },
};

// The fixes withheld over the whole corpus, by rule. MD010 makes a tab-indented code block prose, MD029 writes a `0.`
// that cannot interrupt a paragraph, MD037 joins words, and MD054 drops a link's title or text, or a `mailto:`. Six are
// over-cautious: MD011's two (`xxx(xxx)[xxx]`, whose link then shows its own destination, and a link opening against a
// word) and four of MD037's five, where a stray marker parted two words of `emph***strong**`.
const WITHHELD: Readonly<Record<string, number>> = { MD010: 15, MD011: 2, MD029: 2, MD037: 5, MD054: 54 };

// Read apart from the check's own reading: the text of every code block, and every URL a link or image goes to.
const facts = (source: string) => {
	const document = Result.getOrThrow(
		MarkdownDocument.parseResult(source, Markdown.ParseOptions.make({ dialect: "gfm", frontmatter: true })),
	);
	return {
		code: document.findAll("code").map((code) => code.value.replace(/\W+/g, "").toLowerCase()),
		urls: document.links.flatMap(({ node, url }) =>
			node.type === "definition" || url === undefined ? [] : [url.toLowerCase()],
		),
	};
};

const withoutEach = (all: ReadonlyArray<string>, some: ReadonlyArray<string>): ReadonlyArray<string> => {
	const left = [...some];
	return all.filter((entry) => {
		const at = left.indexOf(entry);
		if (at === -1) return true;
		left.splice(at, 1);
		return false;
	});
};

describe("the ported rules' fixes and a document's content", () => {
	it("lose none, but for the five rules whose fixes are withheld", { timeout: DIFFERENTIAL_TIMEOUT }, () => {
		const withheld: Record<string, number> = {};
		let fixes = 0;
		for (const { name, source } of corpus) {
			const before = facts(source);
			for (const rule of LintRules.all) {
				const config = { default: false, [rule.name]: SETTINGS[rule.name] ?? true };
				const findings = MarkdownLint.lint(source, [rule], { config });
				const report = MarkdownLint.fixReport(source, findings);
				if (report.text === source && report.withheld.length === 0) continue;
				fixes++;
				if (report.withheld.length > 0) withheld[rule.name] = (withheld[rule.name] ?? 0) + report.withheld.length;
				const after = facts(report.text);
				assert.deepStrictEqual(after.code, before.code, `${rule.name} over ${name}`);
				assert.deepStrictEqual(withoutEach(before.urls, after.urls), [], `${rule.name} over ${name}`);
			}
		}
		assert.isAbove(fixes, 0);
		for (const [name, count] of Object.entries(withheld)) {
			assert.property(WITHHELD, name, `${name} lost content ${count} times`);
		}
		for (const [name, count] of Object.entries(WITHHELD)) Corpus.pin(withheld[name] ?? 0, count, { label: name });
	});

	it("lose none together either", { timeout: DIFFERENTIAL_TIMEOUT }, () => {
		for (const { name, source } of corpus) {
			const report = MarkdownLint.fixReport(
				source,
				MarkdownLint.lint(source, LintRules.all, { config: { default: true, ...SETTINGS } }),
			);
			const [before, after] = [facts(source), facts(report.text)];
			assert.deepStrictEqual(after.code, before.code, name);
			assert.deepStrictEqual(withoutEach(before.urls, after.urls), [], name);
		}
	});

	// The control: a fix that loses a word, over the same documents, is withheld on every one.
	it("are not all let through: a fix dropping a word is withheld everywhere", { timeout: DIFFERENTIAL_TIMEOUT }, () => {
		const dropsWord = LintRule.LintRule.make({
			names: ["drops-word"],
			description: "Drops the first word of the first text",
			tags: ["probe"],
			check: (context, report) => {
				for (const node of context.document.findAll("text")) {
					const word = /[a-z]{2,}/i.exec(context.source.slice(node.position.start.offset, node.position.end.offset));
					if (word === null) continue;
					const at = { offset: node.position.start.offset + word.index, length: word[0].length };
					return report(context.diagnostic({ at, fix: { ...at, content: "" } }));
				}
			},
		});
		let checked = 0;
		for (const { name, source } of corpus) {
			const findings = MarkdownLint.lint(source, [dropsWord], { config: { default: true }, noInlineConfig: true });
			if (findings.length === 0) continue;
			checked++;
			assert.lengthOf(MarkdownLint.fixReport(source, findings).withheld, 1, name);
		}
		assert.isAbove(checked, corpus.length / 2);
	});
});
