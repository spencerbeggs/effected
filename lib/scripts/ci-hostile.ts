/**
 * `pnpm ci:test:hostile`: runs the `hostile` test tier and prints the growth checks nearest their bounds.
 *
 * @remarks
 * A pass says nothing of a check's margin, and the margin differs by machine, so the table
 * (`lib/scripts/growth-report.ts`) is printed after every run, passed or failed, and added to the job summary when the
 * runner has one. The arguments the script is given, such as a runner's `--shard=1/2`, reach Vitest, and the exit code
 * is Vitest's: a report that cannot be read is said and never changes it.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { summarize } from "./growth-report.js";

/** The Vitest run, as arguments to `pnpm exec`, with the variables it adds to the environment. */
export interface HostileStep {
	readonly args: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string>>;
}

/**
 * Runs the tier through `run`, which returns its exit code, hands the growth table to `print`, and returns that exit
 * code. The measurements go to a temporary file, removed before this returns.
 */
export const runHostile = (
	vitestArgs: ReadonlyArray<string>,
	run: (step: HostileStep) => number,
	print: (table: string) => void,
): number => {
	const dir = mkdtempSync(join(tmpdir(), "effected-growth-"));
	try {
		const report = join(dir, "growth.jsonl");
		const status = run({
			args: ["vitest", "run", ...vitestArgs],
			env: { CI: "true", EFFECTED_TEST_TIER: "hostile", EFFECTED_GROWTH_REPORT: report },
		});
		try {
			// A run that measured nothing wrote no file.
			print(summarize(existsSync(report) ? readFileSync(report, "utf8") : ""));
		} catch (error) {
			// A run killed mid-write leaves a line that does not parse.
			print(`The growth report could not be read: ${error instanceof Error ? error.message : String(error)}\n`);
		}
		return status;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
	process.exitCode = runHostile(
		process.argv.slice(2),
		({ args, env }) => {
			const ran = spawnSync("pnpm", ["exec", ...args], { stdio: "inherit", env: { ...process.env, ...env } });
			return ran.status ?? 1;
		},
		(table) => {
			process.stdout.write(table);
			const summary = process.env.GITHUB_STEP_SUMMARY;
			if (summary) appendFileSync(summary, table);
		},
	);
}
