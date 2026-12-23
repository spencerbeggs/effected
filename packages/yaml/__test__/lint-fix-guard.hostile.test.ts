// @module-tag hostile
// How YamlLint.fix grows when its fixes change the value. `fix` composes its output again and, when the value
// moved, halves the fix set to find the fixes responsible: every trial is one more composition of the whole text.
// `lint-fix-values.test.ts` holds what it answers.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import type { YamlRule } from "../src/index.js";
import { YamlEdit, YamlLint, YamlLintConfig, YamlLintDiagnostic } from "../src/index.js";

const config = YamlLintConfig.make({
	rules: { ...YamlLintConfig.default.rules, "document-start": "error", "document-end": "error" },
});

// A rule whose fix renames one scalar: a change of value by design.
const rename: YamlRule = {
	id: "truthy",
	check: (ctx) =>
		ctx.tokens
			.filter((token) => token.kind === "scalar" && token.text === "OLD")
			.map(
				(token) =>
					new YamlLintDiagnostic({
						rule: "truthy",
						severity: "error",
						message: "OLD is not allowed",
						offset: token.offset,
						length: token.length,
						line: token.line,
						character: token.character,
						fix: YamlEdit.make({ offset: token.offset, length: token.length, content: "NEW" }),
					}),
			),
};
const rules = [...YamlLint.builtins.filter((rule) => rule.id !== "truthy"), rename];

describe("YamlLint.fix on fixes that change the value", () => {
	// One document per repetition, each with one fix that changes a value. Singling out every one of them
	// would take a trial per fix, each a composition of the whole stream: quadratic. The trial budget keeps it
	// linear.
	it("withholds a long run of value-changing fixes in time linear in the input", () => {
		Growth.assertOrder(
			(count) => {
				const text = "a: OLD\n---\n".repeat(count);
				return () => YamlLint.fixReport(text, rules, config);
			},
			{ from: 200, order: 1 },
		);
	});

	// A single culprit among safe fixes takes about log2(n) trials, so four times the input reads near five or six
	// times the work and quadratic near sixteen: the bound sits between.
	it("finds one value-changing fix among many safe ones in time below quadratic", () => {
		Growth.assertOrder(
			(count) => {
				const text = `${"k:   v\n---\n".repeat(count)}a: OLD\n---\n${"k:   v\n---\n".repeat(count)}`;
				return () => YamlLint.fixReport(text, rules, config);
			},
			{ from: 250, order: 1, bound: 12 },
		);
	});
});
