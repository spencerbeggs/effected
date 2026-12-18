// Captures what pnpm hands an `updateConfig` hook in a project that sets
// nothing, into __test__/fixtures/pnpm-<major>-hook-input.json. Never shipped.
// It runs a pnpm binary, so it is not part of any test. From the package directory:
//
//   node scripts/capture-hook-input.mts --pnpm <path to a pnpm binary>
//
// What the fixture holds is in __test__/fixtures/pnpm-settings.README.md.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const PACKAGE = resolve(fileURLToPath(new URL("..", import.meta.url)));
const { values: flags } = parseArgs({ options: { pnpm: { type: "string" } } });
if (flags.pnpm === undefined) throw new Error("--pnpm <path to a pnpm binary> is required");
const pnpm = resolve(flags.pnpm);

const root = realpathSync(mkdtempSync(join(tmpdir(), "pnpm-hook-input-")));
try {
	const home = join(root, "home");
	const project = join(root, "project");
	mkdirSync(home);
	mkdirSync(project);
	writeFileSync(join(project, "package.json"), '{ "name": "t", "version": "1.0.0", "private": true }\n');
	writeFileSync(join(project, "pnpm-workspace.yaml"), "");
	const output = join(root, "input.json");
	writeFileSync(
		join(project, ".pnpmfile.cjs"),
		`module.exports = { hooks: { updateConfig(config) { require("fs").writeFileSync(${JSON.stringify(output)}, JSON.stringify(config)); return config; } } };\n`,
	);
	// A bare environment: no PNPM_CONFIG_*, CI or XDG variable, and no global config or .npmrc under HOME.
	const env = { HOME: home, PATH: process.env.PATH ?? "" };
	const version = execFileSync(pnpm, ["--version"], { cwd: root, env, encoding: "utf8" }).trim();
	execFileSync(pnpm, ["install"], { cwd: project, env, stdio: "ignore" });

	const input = JSON.parse(readFileSync(output, "utf8").replaceAll(root, "<root>")) as Record<string, unknown>;
	const major = version.split(".")[0] ?? "";
	const sorted = Object.fromEntries(Object.entries(input).sort(([a], [b]) => (a < b ? -1 : 1)));
	const file = `__test__/fixtures/pnpm-${major}-hook-input.json`;
	writeFileSync(join(PACKAGE, file), `${JSON.stringify({ pnpm: version, input: sorted }, null, "\t")}\n`);
	console.log(`wrote ${file}: ${Object.keys(sorted).length} keys from pnpm ${version}`);
} finally {
	rmSync(root, { recursive: true, force: true });
}
