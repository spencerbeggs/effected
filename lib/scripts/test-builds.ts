/**
 * Which packages a test run builds before it runs, and the command that builds them (#1415, #1487).
 *
 * @remarks
 * Workspace links resolve to source, so a test sees a sibling's edit with nothing built. Only a test that reads
 * built output needs a build, and only of the package it reads. The fast tier once built the plugin and everything
 * it depends on, 41 packages and six minutes on a runner, for tests that read twelve.
 *
 * `READS_OWN_BUILD` and `READS_OTHER_BUILDS` were measured, not reasoned: with every `dist/prod` removed and the
 * pre-test build off, the fast tier failed in exactly these packages, and with only these built it, the hostile tier
 * and the full tier pass. To measure it again, remove the build output, run a tier with `EFFECTED_TEST_NO_BUILD=1`,
 * and read what fails. A runner starts from a clean checkout, so a test that comes to read a build these lists do
 * not name fails there. `__test__/reads-own-build.test.ts` catches the common shape of that omission: a package test
 * that builds a path into `dist/prod` from its own location, in a package these lists do not name.
 *
 * A run builds only for the projects it selects: `vitest.setup.ts` passes the selected test files, so a type error
 * mid-edit in one listed package no longer fails the build, and so the run, for a package with no edge to it. Run as
 * a script, for CI, it builds a tier's whole list through turbo: `tsx lib/scripts/test-builds.ts fast`.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Tier } from "./test-tiers.js";
import { parseTier } from "./test-tiers.js";

/** The packages with a test, in some tier, that reads the package's own built output. */
export const READS_OWN_BUILD = [
	"@effected/cli",
	"@effected/cli-kit",
	"@effected/commands",
	"@effected/config-file",
	// Its testing-declarations test reads the built `./testing` declarations.
	"@effected/git",
	"@effected/kit",
	"@effected/markdown-lint",
	"@effected/mcp",
	"@effected/npm",
	"@effected/plugin",
	"@effected/pnpm",
	"@effected/pnpm-plugin-effected",
] as const;

/** The projects with a test that reads another package's built output, and the packages it reads. */
export const READS_OTHER_BUILDS: Readonly<Record<string, ReadonlyArray<string>>> = {
	// The plugin's entry test loads the engine's built build entry; the engine's own tests read no build.
	"@effected/plugin": ["@effected/engine"],
};

/**
 * The plugin with everything it depends on: the slow tier's packed-install e2e packs and installs them all.
 * Named, never the whole workspace, because the agent plugin's build rewrites the committed `plugin/builds` trees
 * and a test run must not rewrite committed files (#1084).
 */
const PACKED_INSTALL_CLOSURE = "@effected/plugin...";

/** The test file the packed-install closure is built for, repo-relative. */
export const PACKED_INSTALL_E2E = "packages/plugin/__test__/e2e/packed-install.e2e.test.ts";

/** What a run selects: the projects its test files belong to, and whether the packed-install e2e is among them. */
export interface Selection {
	readonly projects: ReadonlyArray<string>;
	readonly packedInstall: boolean;
}

/** The packages a project's tests read built output from: its own when it is listed, and the others it reads. */
export const buildsReadBy = (project: string): ReadonlyArray<string> => [
	...((READS_OWN_BUILD as ReadonlyArray<string>).includes(project) ? [project] : []),
	...(READS_OTHER_BUILDS[project] ?? []),
];

/** Every package some test reads built output from, each once. */
const everyBuildRead = (): ReadonlyArray<string> => [
	...new Set([...READS_OWN_BUILD, ...Object.values(READS_OTHER_BUILDS).flat()]),
];

/**
 * The `turbo run build` filters for `tier`, scoped to `selection` when one is given.
 *
 * @remarks
 * With no selection, which is the CI script's case, the tier's whole list: the slow tier, and a run with no tier,
 * which includes the slow files, add the packed-install closure. With a selection, only the packages its projects
 * read, and the closure only when the packed-install e2e is selected. An empty result means nothing to build.
 */
export const buildFilters = (tier: Tier | undefined, selection?: Selection): ReadonlyArray<string> => {
	const packages =
		selection === undefined ? everyBuildRead() : [...new Set(selection.projects.flatMap((p) => buildsReadBy(p)))];
	const own = packages.map((name) => `--filter=${name}`);
	const closure = selection === undefined ? tier === "slow" || tier === undefined : selection.packedInstall;
	return closure ? [`--filter=${PACKED_INSTALL_CLOSURE}`, ...own] : own;
};

/** The whole build command for `tier` and `selection`, as arguments to `pnpm exec`. */
export const buildCommand = (tier: Tier | undefined, selection?: Selection): ReadonlyArray<string> => [
	"turbo",
	"run",
	"build",
	...buildFilters(tier, selection),
	"--output-logs=errors-only",
	"--log-prefix=none",
];

/** Reads the `name` of the package in `dir`, or `undefined` when it has no readable manifest. */
const packageNameFromDisk = (dir: string): string | undefined => {
	try {
		return (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string }).name;
	} catch {
		return undefined;
	}
};

/**
 * The selection the absolute test `files` make: each file under `packages/<dir>/` selects that package's project.
 * A root test selects nothing to build.
 */
export const selectionOf = (
	files: ReadonlyArray<string>,
	root: string,
	nameOf: (dir: string) => string | undefined = packageNameFromDisk,
): Selection => {
	const projects = new Set<string>();
	const packedInstall = resolve(root, PACKED_INSTALL_E2E);
	let selectsPackedInstall = false;
	for (const file of files) {
		if (resolve(file) === packedInstall) selectsPackedInstall = true;
		const [top, dir] = relative(root, resolve(file)).split(sep);
		if (top !== "packages" || dir === undefined) continue;
		const name = nameOf(join(root, "packages", dir));
		if (name !== undefined) projects.add(name);
	}
	return { projects: [...projects].sort(), packedInstall: selectsPackedInstall };
};

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
	try {
		const tier = parseTier(process.argv[2]);
		const built = spawnSync("pnpm", ["exec", ...buildCommand(tier)], { stdio: "inherit" });
		process.exitCode = built.status ?? 1;
	} catch (error) {
		process.stderr.write(`test-builds: ${error instanceof Error ? error.message : String(error)}\n`);
		process.exitCode = 1;
	}
}
