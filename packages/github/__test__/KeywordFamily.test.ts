import { assert, describe, it } from "@effect/vitest";
import * as IssueReferences from "../src/IssueReferences.js";

// Pure functions get pure tests, with no layer at all.

describe("KeywordFamily.keywordFamily", () => {
	it("maps all twelve keywords — the projection is exhaustive", () => {
		// One row per keyword, spelled out: the test restates the table so a
		// drifted entry in the source record fails loudly, keyword by keyword.
		const expected: ReadonlyArray<
			readonly [IssueReferences.ClosingKeyword | IssueReferences.ReferenceKeyword, IssueReferences.KeywordFamily]
		> = [
			["close", "close"],
			["closes", "close"],
			["closed", "close"],
			["fix", "fix"],
			["fixes", "fix"],
			["fixed", "fix"],
			["resolve", "resolve"],
			["resolves", "resolve"],
			["resolved", "resolve"],
			["ref", "ref"],
			["refs", "ref"],
			["references", "ref"],
		];
		assert.deepStrictEqual(
			expected.map(([keyword]) => keyword),
			[...IssueReferences.closingKeywords, ...IssueReferences.referenceKeywords],
		);
		for (const [keyword, family] of expected) {
			assert.strictEqual(IssueReferences.keywordFamily(keyword), family, keyword);
		}
	});

	it("collapses each closing conjugation to its stem", () => {
		for (const keyword of IssueReferences.closingKeywords) {
			const family = IssueReferences.keywordFamily(keyword);
			assert.isTrue(keyword.startsWith(family), keyword);
			assert.notStrictEqual(family, "ref", keyword);
		}
	});

	it("maps every reference keyword to the ref family", () => {
		for (const keyword of IssueReferences.referenceKeywords) {
			assert.strictEqual(IssueReferences.keywordFamily(keyword), "ref", keyword);
		}
	});
});
