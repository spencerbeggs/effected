import { assert, describe, it } from "@effect/vitest";
import { CommitMessage } from "../src/CommitMessage.js";
import type { CommitRule } from "../src/CommitRules.js";
import { CommitReport, CommitRules } from "../src/CommitRules.js";

const GOOD = "feat(api): add an endpoint\n\nWhy it exists.\n\nSigned-off-by: Ada Lovelace <ada@example.com>\n";

/** The findings of one rule over a message, as `rule|severity|line|message|suggestion`. */
const findings = (rule: CommitRule, text: string): ReadonlyArray<string> =>
	CommitRules.run([rule], text).findings.map(
		(finding) =>
			`${finding.rule}|${finding.severity}|${finding.line}|${finding.message}${finding.suggestion === undefined ? "" : `|${finding.suggestion}`}`,
	);

describe("built-in rules", () => {
	it("every built-in rule passes a good message", () => {
		const report = CommitRules.run(CommitRules.conventional({ signedOffBy: true }), GOOD);
		assert.deepStrictEqual(report.findings, []);
		assert.isTrue(report.valid);
	});

	it("type-enum: rejects an unknown type and suggests the nearest", () => {
		assert.deepStrictEqual(findings(CommitRules.typeEnum(), "fet(x): y"), [
			"type-enum|error|1|type must be one of [build, chore, ci, docs, feat, fix, perf, refactor, revert, style, test]|feat(x): y",
		]);
		assert.deepStrictEqual(findings(CommitRules.typeEnum(), "zzzzzz: y"), [
			"type-enum|error|1|type must be one of [build, chore, ci, docs, feat, fix, perf, refactor, revert, style, test]",
		]);
		assert.deepStrictEqual(findings(CommitRules.typeEnum(["wip"]), "wip: y"), []);
		// A header with no type is type-empty's to report.
		assert.deepStrictEqual(findings(CommitRules.typeEnum(), "Update things"), []);
	});

	it("type-empty and subject-empty: fail a header that is not conventional", () => {
		assert.deepStrictEqual(findings(CommitRules.typeEmpty(), "Update things"), [
			"type-empty|error|1|type may not be empty",
		]);
		assert.deepStrictEqual(findings(CommitRules.typeEmpty(), "(x): y"), ["type-empty|error|1|type may not be empty"]);
		assert.deepStrictEqual(findings(CommitRules.typeEmpty(), "fix: y"), []);
		assert.deepStrictEqual(findings(CommitRules.subjectEmpty(), "Update things"), [
			"subject-empty|error|1|subject may not be empty",
		]);
		assert.deepStrictEqual(findings(CommitRules.subjectEmpty(), "fix:  "), [
			"subject-empty|error|1|subject may not be empty",
		]);
		assert.deepStrictEqual(findings(CommitRules.subjectEmpty(), "fix: y"), []);
	});

	it("subject-full-stop: fails a trailing full stop and suggests without it", () => {
		assert.deepStrictEqual(findings(CommitRules.subjectFullStop(), "fix: y..."), [
			"subject-full-stop|error|1|subject may not end with full stop|fix: y",
		]);
		assert.deepStrictEqual(findings(CommitRules.subjectFullStop(), "fix: y"), []);
		assert.deepStrictEqual(findings(CommitRules.subjectFullStop(), "Not conventional."), []);
	});

	it("header-max-length: counts code points, 100 by default", () => {
		const at = `fix: ${"a".repeat(95)}`;
		assert.deepStrictEqual(findings(CommitRules.headerMaxLength(), at), []);
		assert.deepStrictEqual(findings(CommitRules.headerMaxLength(), `${at}b`), [
			"header-max-length|error|1|header must not be longer than 100 characters, current length is 101",
		]);
		// 95 astral characters are 190 UTF-16 units but 95 code points.
		assert.deepStrictEqual(findings(CommitRules.headerMaxLength(), `fix: ${"😀".repeat(95)}`), []);
		assert.deepStrictEqual(findings(CommitRules.headerMaxLength(10), "fix: abcdef"), [
			"header-max-length|error|1|header must not be longer than 10 characters, current length is 11",
		]);
		assert.throws(() => CommitRules.headerMaxLength(0), RangeError);
	});

	it("body-leading-blank: warns when the body starts under the header", () => {
		assert.deepStrictEqual(findings(CommitRules.bodyLeadingBlank(), "fix: y\nbody"), [
			"body-leading-blank|warning|2|body must have leading blank line",
		]);
		// A comment line between is not a blank line.
		assert.deepStrictEqual(findings(CommitRules.bodyLeadingBlank(), "fix: y\n# c\nbody"), [
			"body-leading-blank|warning|3|body must have leading blank line",
		]);
		assert.deepStrictEqual(findings(CommitRules.bodyLeadingBlank(), "fix: y\n\nbody"), []);
		assert.deepStrictEqual(findings(CommitRules.bodyLeadingBlank(), "fix: y"), []);
	});

	it("body-max-line-length: reports each long body line on its own line", () => {
		const text = `fix: y\n\nshort\n${"x".repeat(101)}\n${"y".repeat(100)}\n\nRefs: ${"z".repeat(200)}`;
		assert.deepStrictEqual(findings(CommitRules.bodyMaxLineLength(), text), [
			"body-max-line-length|error|4|body's lines must not be longer than 100 characters, current length is 101",
		]);
		assert.deepStrictEqual(findings(CommitRules.bodyMaxLineLength(300), text), []);
	});

	it("footer-leading-blank: warns when the first footer follows body text directly", () => {
		assert.deepStrictEqual(findings(CommitRules.footerLeadingBlank(), "fix: y\n\nprose\nSigned-off-by: A <a@b>"), [
			"footer-leading-blank|warning|4|footer must have leading blank line",
		]);
		assert.deepStrictEqual(findings(CommitRules.footerLeadingBlank(), GOOD), []);
	});

	it("footer-max-line-length: checks continuation lines too", () => {
		const text = `fix: y\n\nRefs: a\n  ${"b".repeat(101)}`;
		assert.deepStrictEqual(findings(CommitRules.footerMaxLineLength(), text), [
			"footer-max-line-length|error|4|footer's lines must not be longer than 100 characters, current length is 103",
		]);
		assert.deepStrictEqual(findings(CommitRules.footerMaxLineLength(), GOOD), []);
	});

	it("body-max-line-length and footer-max-line-length: exempt a line holding an http(s) URL", () => {
		const long = "x".repeat(100);
		const body = `fix: y\n\nhttps://example.com/${long}\nSee <http://example.com/${long}> for why.\n${long} https://a.example`;
		assert.deepStrictEqual(findings(CommitRules.bodyMaxLineLength(), body), []);
		const footer = `fix: y\n\nRefs: https://example.com/${long}\n  see http://example.com/${long}`;
		assert.deepStrictEqual(findings(CommitRules.footerMaxLineLength(), footer), []);
	});

	it("the URL exemption is commitlint's: lower-case http(s) at a word boundary, with something after it", () => {
		const long = "x".repeat(100);
		for (const near of [
			`HTTPS://example.com/${long}`,
			`ftp://example.com/${long}`,
			`www.example.com/${long}`,
			`seehttps://example.com/${long}`,
			`${long} https:// example.com`,
		]) {
			const expected = `current length is ${near.length}`;
			assert.deepStrictEqual(findings(CommitRules.bodyMaxLineLength(), `fix: y\n\n${near}`), [
				`body-max-line-length|error|3|body's lines must not be longer than 100 characters, ${expected}`,
			]);
			assert.deepStrictEqual(findings(CommitRules.footerMaxLineLength(), `fix: y\n\nRefs: a\n  ${near}`), [
				`footer-max-line-length|error|4|footer's lines must not be longer than 100 characters, current length is ${near.length + 2}`,
			]);
		}
	});

	it("body-max-line-length and footer-max-line-length: exempt a `Token: Name <email>` trailer line", () => {
		const name = "x".repeat(100);
		const trailers = `Signed-off-by: ${name} <ada@example.com>\nCo-authored-by: ${name} <grace@example.com>`;
		assert.deepStrictEqual(findings(CommitRules.footerMaxLineLength(), `fix: y\n\n${trailers}`), []);
		assert.deepStrictEqual(findings(CommitRules.bodyMaxLineLength(), `fix: y\n\n${trailers}\n\nprose`), []);
	});

	it("the trailer exemption is commitlint's: a `Token:` head and an angle-bracketed address that ends the line", () => {
		const long = "x".repeat(100);
		for (const near of [
			`Signed-off-by: ${long} ada@example.com`,
			`Signed-off-by: ${long} <ada @example.com>`,
			`Signed-off-by: ${long} <ada@example.com> and more`,
			`Signed off by: ${long} <ada@example.com>`,
			`${long} <ada@example.com>`,
			`Ask <ada@example.com> about ${long}`,
		]) {
			assert.deepStrictEqual(findings(CommitRules.bodyMaxLineLength(), `fix: y\n\n${near}\n\nprose`), [
				`body-max-line-length|error|3|body's lines must not be longer than 100 characters, current length is ${near.length}`,
			]);
			assert.deepStrictEqual(findings(CommitRules.footerMaxLineLength(), `fix: y\n\nRefs: a\n  ${near}`), [
				`footer-max-line-length|error|4|footer's lines must not be longer than 100 characters, current length is ${near.length + 2}`,
			]);
		}
	});

	it("header-max-length: a URL exempts nothing", () => {
		assert.strictEqual(
			findings(CommitRules.headerMaxLength(), `fix: https://example.com/${"x".repeat(100)}`).length,
			1,
		);
	});

	it("signed-off-by: requires the trailer, matched case-insensitively", () => {
		assert.deepStrictEqual(findings(CommitRules.signedOffBy(), "fix: y\n\nbody"), [
			"signed-off-by|error|3|message must be signed off: add a Signed-off-by trailer",
		]);
		assert.deepStrictEqual(findings(CommitRules.signedOffBy(), "fix: y\n\nsigned-off-by: A <a@b>"), []);
		// Under git's quarter rule one sign-off carries three other lines, not four: then it is body, and does not count.
		assert.deepStrictEqual(findings(CommitRules.signedOffBy(), "fix: y\n\nSigned-off-by: A <a@b>\na\nb\nc"), []);
		assert.deepStrictEqual(findings(CommitRules.signedOffBy(), "fix: y\n\nSigned-off-by: A <a@b>\na\nb\nc\nd"), [
			"signed-off-by|error|7|message must be signed off: add a Signed-off-by trailer",
		]);
	});

	it("signed-off-by: with an identity, one sign-off must name it", () => {
		const rule = CommitRules.signedOffBy({ identity: "Ada Lovelace <ADA@example.com>" });
		assert.deepStrictEqual(findings(rule, GOOD), []);
		assert.deepStrictEqual(findings(rule, "fix: y\n\nSigned-off-by: Bob <bob@example.com>"), [
			"signed-off-by|error|3|message must be signed off by Ada Lovelace <ADA@example.com>|Signed-off-by: Ada Lovelace <ADA@example.com>",
		]);
		assert.deepStrictEqual(findings(rule, "fix: y"), [
			"signed-off-by|error|1|message must be signed off: add a Signed-off-by trailer|Signed-off-by: Ada Lovelace <ADA@example.com>",
		]);
		const either = CommitRules.signedOffBy({ identity: ["A <a@b>", "B <b@c>"] });
		assert.deepStrictEqual(findings(either, "fix: y\n\nSigned-off-by:   b   <B@C>"), []);
		assert.deepStrictEqual(findings(either, "fix: y\n\nSigned-off-by: C <c@d>"), [
			"signed-off-by|error|3|message must be signed off by one of A <a@b>, B <b@c>|Signed-off-by: A <a@b>",
		]);
	});
});

describe("CommitRules.run", () => {
	it("an error makes the report invalid; a warning does not", () => {
		const warned = CommitRules.run(CommitRules.conventional(), "fix: y\nbody");
		assert.deepStrictEqual(
			warned.findings.map((finding) => finding.rule),
			["body-leading-blank"],
		);
		assert.isTrue(warned.valid);
		assert.strictEqual(warned.errorCount, 0);
		assert.strictEqual(warned.warningCount, 1);
		const failed = CommitRules.run(CommitRules.conventional(), "Update things.");
		assert.isFalse(failed.valid);
		assert.deepStrictEqual(
			failed.findings.map((finding) => finding.rule),
			["type-empty", "subject-empty"],
		);
	});

	it("accepts a parsed message or the raw text", () => {
		const parsed = CommitMessage.parse("fxi: y");
		assert.deepStrictEqual(
			CommitRules.run(CommitRules.conventional(), parsed),
			CommitRules.run(CommitRules.conventional(), "fxi: y"),
		);
	});

	it("runs a custom rule, from an array or a generator, defaulting its line to the header's", () => {
		const noWip: CommitRule = {
			name: "no-wip",
			severity: "error",
			check: (message) => (/\bwip\b/iu.test(message.header.text) ? [{ message: "header may not say WIP" }] : []),
		};
		const noMarkdown: CommitRule = {
			name: "no-markdown-bold",
			severity: "warning",
			*check(message) {
				for (const entry of message.lines) {
					if (entry.text.includes("**"))
						yield { message: "no markdown bold", line: entry.line, suggestion: entry.text.replaceAll("**", "") };
				}
			},
		};
		const report = CommitRules.run(
			[...CommitRules.conventional(), noWip, noMarkdown],
			"# comment\nfix: WIP thing\n\n**Heading**",
		);
		assert.deepStrictEqual(
			report.findings.map((finding) => [finding.rule, finding.severity, finding.line, finding.suggestion]),
			[
				["no-wip", "error", 2, undefined],
				["no-markdown-bold", "warning", 4, "Heading"],
			],
		);
		// A report with no suggestion leaves the key out rather than holding undefined.
		const first = report.findings[0];
		if (first === undefined) assert.fail("expected a finding");
		else assert.isFalse("suggestion" in first);
	});

	it("takes an explicit undefined line and suggestion, pointing at the header and leaving the key out", () => {
		const bodyRequired: CommitRule = {
			name: "body-required",
			severity: "warning",
			*check(message) {
				yield { message: "explain the change", line: message.body?.line, suggestion: undefined };
			},
		};
		assert.deepStrictEqual(findings(bodyRequired, "# c\nfix: x"), ["body-required|warning|2|explain the change"]);
		assert.deepStrictEqual(findings(bodyRequired, "fix: x\n\nwhy"), ["body-required|warning|3|explain the change"]);
		const [finding] = CommitRules.run([bodyRequired], "fix: x").findings;
		if (finding === undefined) assert.fail("expected a finding");
		else assert.isFalse("suggestion" in finding);
	});
});

describe("CommitRules.configure", () => {
	it("re-grades and drops rules by name, leaving the rest as they are", () => {
		const base = CommitRules.conventional();
		const configured = CommitRules.configure(base, {
			"body-leading-blank": "off",
			"header-max-length": "warning",
			"type-enum": "error",
		});
		assert.deepStrictEqual(
			configured.map((rule) => `${rule.name}:${rule.severity}`),
			base
				.filter((rule) => rule.name !== "body-leading-blank")
				.map((rule) => `${rule.name}:${rule.name === "header-max-length" ? "warning" : rule.severity}`),
		);
		assert.strictEqual(configured[0], base[0]);
		const report = CommitRules.run(configured, `fix: ${"a".repeat(200)}\nbody`);
		assert.isTrue(report.valid);
		assert.deepStrictEqual(
			report.findings.map((finding) => `${finding.rule}:${finding.severity}`),
			["header-max-length:warning"],
		);
	});

	it("throws on a name that matches no rule, naming the nearest", () => {
		assert.throws(
			() => CommitRules.configure(CommitRules.conventional(), { "header-max-lenght": "off" }),
			RangeError,
			'no rule is named "header-max-lenght"; did you mean "header-max-length"?',
		);
	});
});

describe("CommitRules.conventional", () => {
	it("is config-conventional's set at its severities, with signed-off-by on request", () => {
		assert.deepStrictEqual(
			CommitRules.conventional().map((rule) => `${rule.name}:${rule.severity}`),
			[
				"type-enum:error",
				"type-empty:error",
				"subject-empty:error",
				"subject-full-stop:error",
				"header-max-length:error",
				"body-leading-blank:warning",
				"body-max-line-length:error",
				"footer-leading-blank:warning",
				"footer-max-line-length:error",
			],
		);
		assert.strictEqual(CommitRules.conventional({ signedOffBy: true }).at(-1)?.name, "signed-off-by");
		assert.isUndefined(CommitRules.conventional({ signedOffBy: false }).find((rule) => rule.name === "signed-off-by"));
	});

	it("passes its options to the rules", () => {
		const rules = CommitRules.conventional({
			types: ["wip"],
			headerMaxLength: 10,
			bodyMaxLineLength: 300,
			footerMaxLineLength: 5,
		});
		const report = CommitRules.run(rules, `wip: abcdefgh\n\n${"b".repeat(300)}\n\nRefs: 123456`);
		assert.deepStrictEqual(
			report.findings.map((finding) => finding.rule),
			["header-max-length", "footer-max-line-length"],
		);
	});
});

describe("CommitReport.format", () => {
	const report = CommitRules.run(CommitRules.conventional(), "fix: y.\nbody");

	it("renders plain text: a line per finding, suggestions, and a summary", () => {
		assert.strictEqual(
			report.format(),
			[
				"✖ line 1  subject may not end with full stop  [subject-full-stop]",
				"  suggestion: fix: y",
				"⚠ line 2  body must have leading blank line  [body-leading-blank]",
				"",
				"✖ 1 error, 1 warning",
			].join("\n"),
		);
		assert.strictEqual(CommitReport.make({ findings: [] }).format(), "✔ no problems found");
	});

	it("paints through a painter, ANSI or the caller's own", () => {
		const tagged = report.format({ paint: (role, text) => `<${role}>${text}</${role}>` });
		assert.include(tagged, "<error>✖</error> <location>line 1</location>");
		assert.include(tagged, "<suggestion>suggestion: fix: y</suggestion>");
		assert.include(tagged, "<error><summary>✖ 1 error, 1 warning</summary></error>");
		const ansi = report.format({ paint: CommitReport.ansi });
		assert.include(ansi, `${String.fromCodePoint(0x1b)}[31m✖${String.fromCodePoint(0x1b)}[39m`);
	});

	it("escapes control and bidirectional characters from the untrusted message", () => {
		const esc = String.fromCodePoint(0x1b);
		const rlo = String.fromCodePoint(0x202e);
		const hostile = CommitRules.run(CommitRules.conventional(), `f${esc}[2Jx${rlo}: y`);
		const text = hostile.format({ paint: CommitReport.ansi });
		assert.notInclude(text.replaceAll(new RegExp(`${esc}\\[\\d+m`, "gu"), ""), esc);
		const plain = CommitRules.run(
			[{ name: "echo", severity: "error", check: (message) => [{ message: message.header.text, suggestion: rlo }] }],
			`a${esc}b`,
		).format();
		assert.notInclude(plain, esc);
		assert.notInclude(plain, rlo);
		assert.include(plain, "a\\u{1b}b");
		assert.include(plain, "suggestion: \\u{202e}");
	});

	it("escapes the marks too, which are bidirectional controls that draw nothing", () => {
		const marks = [0x061c, 0x200e, 0x200f].map((code) => String.fromCodePoint(code)).join("");
		const text = CommitRules.run(
			[{ name: "echo", severity: "error", check: (message) => [{ message: message.header.text }] }],
			`a${marks}b`,
		).format();
		assert.include(text, "a\\u{61c}\\u{200e}\\u{200f}b");
	});
});
