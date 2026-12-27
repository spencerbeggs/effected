/**
 * `pnpm ci:okf`: validates this repository's `okf/` bundle and runs the `okf` test tier.
 *
 * @remarks
 * A script and not a `&&` chain: both steps run whatever the first says, and the arguments the script is given, such as
 * a runner's `--shard=1/2`, reach Vitest wherever the chain would have put them.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** One command of the run, as arguments to `pnpm exec`, with the variables it adds to the environment. */
export interface OkfStep {
	readonly args: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string>>;
}

/** Runs both steps through `run`, which returns a step's exit code, and returns the script's exit code. */
export const runOkf = (vitestArgs: ReadonlyArray<string>, run: (step: OkfStep) => number): number => {
	const statuses = [
		run({ args: ["okfit", "validate"], env: {} }),
		run({ args: ["vitest", "run", ...vitestArgs], env: { CI: "true", EFFECTED_TEST_TIER: "okf" } }),
	];
	return statuses.every((status) => status === 0) ? 0 : 1;
};

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
	process.exitCode = runOkf(process.argv.slice(2), ({ args, env }) => {
		const ran = spawnSync("pnpm", ["exec", ...args], { stdio: "inherit", env: { ...process.env, ...env } });
		return ran.status ?? 1;
	});
}
