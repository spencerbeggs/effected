import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, it } from "vitest";
import { ROOT, numbers, publishable } from "./support/package-counts.js";

/**
 * The publishable package count the Project concept, `okf/project.md`, states agrees with `packages/` on disk.
 *
 * @remarks
 * It reads this repository's `okf/` bundle, so the `okf` tier runs it (`OKF_TESTS` in `lib/scripts/test-tiers.ts`).
 */
describe("stated package counts", () => {
	it("the Project concept states the publishable count", () => {
		// The control: a broken scan would make the comparison below vacuous.
		assert.isAbove(publishable, 50);
		const text = readFileSync(join(ROOT, "okf/project.md"), "utf8");
		assert.deepStrictEqual(numbers(text, /roster is \*\*(\d+) packages\*\*/g), [publishable]);
	});
});
