// @module-tag parity
// MD026 `no-trailing-punctuation`, held to markdownlint's own MD026 over the
// upstream fixture corpus (LF and CRLF) and over inputs its setting changes.

import { assert, describe, it } from "@effect/vitest";
import { Corpus, Depth } from "@effected/testing";
import { Option } from "effect";
import { MD026 } from "../../../src/internal/rules/MD026.js";
import * as MarkdownEdit from "../../../src/MarkdownEdit.js";
import {
	DIFFERENTIAL_TIMEOUT,
	SETTINGS_PROBES,
	differential,
	runRule,
	settingsDifferential,
} from "../helpers/differential.js";

const extra = [
	{ name: "trailing punctuation", source: "# Done.\n\n## Wait!\n\n### Why?\n\n#### List:\n" },
	{ name: "full width", source: "# 完了。\n\n## 注意！\n" },
	{ name: "spaces before", source: "# Spaced .\n\n## Closed. ##\n" },
	{ name: "entity and emoji", source: "# Copy &copy;\n\n## Smile :smile:\n\n### Entity &#169;\n" },
	{ name: "setext", source: "Two lines\nend.\n===\n" },
	{ name: "run of marks", source: "# Really?!.\n" },
	{ name: "empty and markup", source: "#\n\n# *Emphasis*.\n\n# `code.`\n" },
	{ name: "in math", source: "$$\n# not.\n$$\n" },
];

const run = runRule(MD026);

describe("MD026 no-trailing-punctuation", () => {
	it(
		"agrees with markdownlint with default settings",
		() => {
			const result = differential(MD026, { extra });
			assert.deepStrictEqual(result.divergences, []);
			Corpus.pin(result.oracleFindings, ORACLE_FINDINGS_DEFAULT);
		},
		DIFFERENTIAL_TIMEOUT,
	);

	// Each setting changes markdownlint's findings over the same inputs; the default spelled out changes nothing.
	for (const [settings, changes] of [
		[{ punctuation: ".,;:!?" }, true],
		[{ punctuation: "" }, true],
		[{ punctuation: "^$*" }, true],
		[{ punctuation: ".,;:!。，；：！" }, false],
	] as const) {
		it(
			`agrees with markdownlint under ${JSON.stringify(settings)}`,
			() => {
				const result = differential(MD026, { config: settings, extra });
				assert.deepStrictEqual(result.divergences, []);
				if (changes) Depth.whenFull(() => assert.notStrictEqual(result.oracleFindings, ORACLE_FINDINGS_DEFAULT));
				else Corpus.pin(result.oracleFindings, ORACLE_FINDINGS_DEFAULT);
			},
			DIFFERENTIAL_TIMEOUT,
		);
	}

	// markdownlint coerces its settings (`Number(x ?? d)`, `!!x`, `String(x || d)`), so a non-canonical value
	// means to the kit what it means there.
	it(
		"reads a non-canonical setting as markdownlint does",
		() => {
			const result = settingsDifferential(
				MD026,
				[{ punctuation: 5 }, { punctuation: null }, { punctuation: ["."] }, { punctuation: true }, { punctuation: 0 }],
				[...extra, ...SETTINGS_PROBES],
			);
			assert.deepStrictEqual(result.divergences, []);
			assert.isAbove(result.oracleFindings, 0);
		},
		DIFFERENTIAL_TIMEOUT,
	);

	it("reports trailing punctuation with its span and a fix that deletes it", () => {
		const source = "# Heading.\n";
		const findings = run(source);
		assert.lengthOf(findings, 1);
		const [finding] = findings;
		assert.strictEqual(finding?.lineNumber, 1);
		assert.deepStrictEqual(finding?.detail, Option.some("Punctuation: '.'"));
		assert.deepStrictEqual(finding?.range, Option.some([10, 1] as const));
		assert.strictEqual(
			MarkdownEdit.applyAll(
				source,
				findings.flatMap((each) => Option.toArray(each.edit)),
			),
			"# Heading\n",
		);
	});
});

// markdownlint's MD026 findings over the corpus (LF and CRLF) and the extras.
const ORACLE_FINDINGS_DEFAULT = 56;
