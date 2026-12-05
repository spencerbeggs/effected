// @module-tag hostile
// How YamlLint.fix grows when its fixes change the value. `fix` composes its output again and, when the value
// moved, halves the fix set to find the fixes responsible: every trial is one more composition of the whole text.
// `lint-fix-values.test.ts` holds what it answers.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { YamlLint, YamlLintConfig } from "../src/index.js";

const config = YamlLintConfig.make({
	rules: { ...YamlLintConfig.default.rules, "document-start": "error", "document-end": "error" },
});

describe("YamlLint.fix on fixes that change the value", () => {
	// One document per repetition, each with one colon fix that merges two keys. Singling out every one of them
	// would take a trial per fix, each a composition of the whole stream: quadratic. The trial budget keeps it
	// linear.
	it("withholds a long run of value-changing fixes in time linear in the input", () => {
		Growth.assertOrder(
			(count) => {
				const text = " - :\na  :\n---\n".repeat(count);
				return () => YamlLint.fixReport(text, YamlLint.builtins, config);
			},
			{ from: 200, order: 1 },
		);
	});

	// A single culprit among safe fixes takes about log2(n) trials, so four times the input reads near five or six
	// times the work and quadratic near sixteen: the bound sits between.
	it("finds one value-changing fix among many safe ones in time below quadratic", () => {
		Growth.assertOrder(
			(count) => {
				const text = `${"k:   v\n---\n".repeat(count)} - :\na  :\n---\n${"k:   v\n---\n".repeat(count)}`;
				return () => YamlLint.fixReport(text, YamlLint.builtins, config);
			},
			{ from: 250, order: 1, bound: 12 },
		);
	});
});
