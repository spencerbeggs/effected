// lib/scripts/effect-report.ts reads the compiler's text output. These pin the line shapes it counts.
import { assert, describe, it } from "vitest";
import { parseFindings } from "../lib/scripts/effect-report.js";

describe("parseFindings", () => {
	it("reads the rule from the trailing effect(...) tag", () => {
		const [finding] = parseFindings(
			"jsonl",
			"src/Journal.ts(200,49): error TS377046: The `Self` type parameter should be `JournalService`. effect(classSelfMismatch)",
		);
		assert.deepStrictEqual(finding, {
			package: "jsonl",
			location: "src/Journal.ts(200,49)",
			severity: "error",
			rule: "classSelfMismatch",
			message: "The `Self` type parameter should be `JournalService`.",
		});
	});

	it("takes a multi-line finding's rule from its last line, and files the compiler's own under typescript", () => {
		const findings = parseFindings(
			"github",
			[
				"src/GitTag.ts(142,14): suggestion TS377041: Methods of this Service require `Repo` from every caller.",
				"  The requirement becomes part of the public service surface. effect(leakingRequirements)",
				"src/a.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.",
			].join("\n"),
		);
		assert.deepStrictEqual(
			findings.map(({ severity, rule }) => `${severity} ${rule}`),
			["suggestion leakingRequirements", "error typescript"],
		);
	});

	it("skips everything that is not a diagnostic's first line", () => {
		assert.deepStrictEqual(parseFindings("x", "\nFound 3 errors in 2 files.\n  continuation text\n"), []);
	});
});
