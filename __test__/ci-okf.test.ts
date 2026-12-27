import { assert, describe, it } from "vitest";
import type { OkfStep } from "../lib/scripts/ci-okf.js";
import { runOkf } from "../lib/scripts/ci-okf.js";

/**
 * What `pnpm ci:okf` runs: the bundle's validation and the tests that read it.
 *
 * @remarks
 * Both run whatever the first one says, so one pull request run reports both, and either failing fails the script.
 */
const run = (statuses: ReadonlyArray<number>, args: ReadonlyArray<string> = []) => {
	const steps: Array<OkfStep> = [];
	const status = runOkf(args, (step) => {
		steps.push(step);
		return statuses[steps.length - 1] ?? 0;
	});
	return { status, steps };
};

describe("ci:okf", () => {
	it("validates the bundle, then runs the okf tier", () => {
		assert.deepStrictEqual(run([]).steps, [
			{ args: ["okfit", "validate"], env: {} },
			{ args: ["vitest", "run"], env: { CI: "true", EFFECTED_TEST_TIER: "okf" } },
		]);
	});

	// `pnpm run ci:okf --shard=1/1` appends the flag to the script's own command line.
	it("hands the arguments it was given to vitest alone", () => {
		const { steps } = run([], ["--shard=1/1"]);
		assert.deepStrictEqual(
			steps.map((step) => step.args),
			[
				["okfit", "validate"],
				["vitest", "run", "--shard=1/1"],
			],
		);
	});

	it("runs both and fails when either fails", () => {
		for (const statuses of [
			[1, 0],
			[0, 1],
			[1, 1],
		]) {
			const { status, steps } = run(statuses);
			assert.strictEqual(status, 1, statuses.join(","));
			assert.strictEqual(steps.length, 2, statuses.join(","));
		}
		assert.strictEqual(run([0, 0]).status, 0);
	});
});
