import { existsSync, writeFileSync } from "node:fs";
import { assert, describe, it } from "vitest";
import type { HostileStep } from "../lib/scripts/ci-hostile.js";
import { runHostile } from "../lib/scripts/ci-hostile.js";

/**
 * What `pnpm ci:test:hostile` runs: the hostile tier, then the table of the growth checks nearest their bounds.
 *
 * @remarks
 * The table is printed whether the tier passed or failed, and the exit code is Vitest's.
 */
const measurement = JSON.stringify({
	site: "packages/x/__test__/x.hostile.test.ts:1",
	from: 1,
	factor: 4,
	bound: 10,
	ratio: 4,
	smallMs: 1,
	largeMs: 4,
});

const run = (status: number, report: string | undefined, args: ReadonlyArray<string> = []) => {
	const steps: Array<HostileStep> = [];
	const printed: Array<string> = [];
	const exit = runHostile(
		args,
		(step) => {
			steps.push(step);
			if (report !== undefined) writeFileSync(step.env.EFFECTED_GROWTH_REPORT as string, report);
			return status;
		},
		(table) => printed.push(table),
	);
	return { exit, steps, table: printed.join("") };
};

describe("ci:test:hostile", () => {
	it("runs the hostile tier with a report file, and removes it", () => {
		const [step, ...rest] = run(0, `${measurement}\n`).steps;
		assert.strictEqual(rest.length, 0);
		assert.deepStrictEqual(step?.args, ["vitest", "run"]);
		assert.strictEqual(step?.env.CI, "true");
		assert.strictEqual(step?.env.EFFECTED_TEST_TIER, "hostile");
		assert.isFalse(existsSync(step?.env.EFFECTED_GROWTH_REPORT as string));
	});

	it("hands the arguments it was given to vitest", () => {
		assert.deepStrictEqual(run(0, undefined, ["--shard=2/2"]).steps[0]?.args, ["vitest", "run", "--shard=2/2"]);
	});

	it("prints the table and returns vitest's exit code, passed or failed", () => {
		for (const status of [0, 1, 7]) {
			const { exit, table } = run(status, `${measurement}\n`);
			assert.strictEqual(exit, status);
			assert.include(table, "packages/x/__test__/x.hostile.test.ts:1");
		}
	});

	it("says so when nothing was measured or the report cannot be read, and keeps the exit code", () => {
		assert.include(run(0, undefined).table, "No growth measurements were recorded.");
		const cut = run(3, '{"site":');
		assert.strictEqual(cut.exit, 3);
		assert.include(cut.table, "The growth report could not be read");
	});
});
