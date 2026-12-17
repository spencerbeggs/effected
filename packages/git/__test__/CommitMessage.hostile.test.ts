// @module-tag hostile
// How CommitMessage.parse and the conventional ruleset grow on hostile input: a pull request's message is untrusted,
// and a Worker validating it has a CPU budget. `CommitMessage.test.ts` and `CommitRules.test.ts` hold the answers.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { CommitMessage } from "../src/CommitMessage.js";
import { CommitRules } from "../src/CommitRules.js";

const RULES = CommitRules.conventional({ signedOffBy: { identity: "A <a@b>" } });

// Each shape stresses one scan: the trailer block's backward walk and the per-footer rules, the blank-line
// bookkeeping across comment runs, the header's scope search, continuations, and one enormous line.
const SHAPES: ReadonlyArray<readonly [string, (count: number) => string]> = [
	["many footers", (count) => `fix: x\n\n${"Signed-off-by: B <b@c>\n".repeat(count)}`],
	["footers with continuations", (count) => `fix: x\n\nRefs: a\n${"  more\n".repeat(count)}`],
	["blank and comment runs", (count) => `fix: x\n${"\n# c\n\n".repeat(count)}body\n`],
	["body lines", (count) => `fix: x\n\n${"word word word\n".repeat(count)}`],
	["unclosed scope", (count) => `feat${"(".repeat(count)}`],
	["one long line", (count) => `fix: ${"a".repeat(count * 20)}`],
	["token-like prose", (count) => `fix: x\n\n${"Abc-def ghi jkl\n".repeat(count)}Signed-off-by: A <a@b>`],
];

describe("CommitMessage hardening — hostile input stays linear", () => {
	for (const [label, make] of SHAPES) {
		it(`${label}: parse and run in time linear in the message's length`, () => {
			Growth.assertOrder(
				(count) => {
					const raw = make(count);
					return () => CommitRules.run(RULES, CommitMessage.parse(raw));
				},
				{ from: 2_000, order: 1, label },
			);
		});
	}
});
