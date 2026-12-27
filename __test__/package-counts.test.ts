import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, it } from "vitest";
import { ROOT, numbers, publishable, workspace } from "./support/package-counts.js";

/**
 * The package counts the root `CLAUDE.md` states agree with `packages/` on disk.
 *
 * @remarks
 * The file states the counts as prose, and a new package used to leave them stale until someone noticed. The Project
 * concept's count is held by `package-counts-okf.test.ts`, which the `okf` tier runs. The `effected-packages` skill's
 * own counts are pinned by `plugin/__test__/effected-packages-index.bats`.
 */
describe("stated package counts", () => {
	it("reads a plausible workspace", () => {
		// The control: a broken scan would make every comparison below vacuous.
		assert.isAbove(workspace, 50);
		assert.isAbove(publishable, 50);
		assert.isBelow(publishable, workspace, "@effected/testing never publishes");
	});

	it("the root CLAUDE.md states the workspace and publishable counts", () => {
		const text = readFileSync(join(ROOT, "CLAUDE.md"), "utf8");
		assert.deepStrictEqual(numbers(text, /the (\d+) workspace packages/g), [workspace]);
		assert.deepStrictEqual(numbers(text, /the (\d+) publishable ones/g), [publishable]);
		assert.deepStrictEqual(numbers(text, /roster of all (\d+)/g), [publishable]);
	});
});
