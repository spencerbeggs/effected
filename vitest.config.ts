import { existsSync, globSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { AgentPlugin } from "@vitest-agent/plugin";
import type { TestProjectInlineConfiguration } from "vitest/config";
import { configDefaults, defineConfig } from "vitest/config";
import { isolatesFiles, parseDepth, parseTier, projectSelection, validateLists } from "./lib/scripts/test-tiers.js";

/**
 * The slow tier: packed-install e2es, reload tests, bundle tests and sweeps that dominate CI time by their nature.
 *
 * @remarks
 * `EFFECTED_TEST_TIER` splits the suite, and `lib/scripts/test-tiers.ts` holds the rules. `fast` (what `ci:test`
 * runs, with coverage and its thresholds) excludes these files and the hostile ones from each project's own
 * `include` and `exclude` rather than through a tag filter, so the run still counts as a full run and keeps its
 * coverage thresholds. `slow`
 * (`ci:test:slow`) and `hostile` (`ci:test:hostile`), each a job of `.github/workflows/slow-tests.yml` with
 * coverage off, run only these and only the hostile files. `full` (`ci:test:full`) runs only the depth-aware files at full depth. Unset, every local
 * run, runs everything but the hostile files.
 *
 * A file earns a place here by taking about 20 s or more on a CI runner, as the heavy ones below did in the Effect
 * 4.1.5 PR's run (#1382). A hostile file never belongs here: its `.hostile.test.ts` suffix already places it.
 * Paths are repo-relative, and the config refuses to load when one no longer exists, so a rename cannot drop a file
 * from both tiers.
 */
const SLOW_TESTS: ReadonlyArray<string> = [
	"packages/bundler/__test__/meta/api-extractor.int.test.ts",
	"packages/bundler/__test__/meta/generate.bundle.test.ts",
	"packages/cli/__test__/e2e/package-build.e2e.test.ts",
	"packages/commands/__test__/RunOnce.model.test.ts",
	"packages/engine/__test__/schema/ConfigLoader.reload.test.ts",
	"packages/mcp/__test__/schema-tools.reload.test.ts",
	"packages/plugin/__test__/e2e/packed-install.e2e.test.ts",
	"packages/walker/__test__/PatternBoundsSweep.test.ts",
	"packages/workspaces/__test__/e2e/PackedInstall.e2e.test.ts",
];

const root = fileURLToPath(new URL(".", import.meta.url));
validateLists({ slow: SLOW_TESTS, exists: (file) => existsSync(join(root, file)) });
// Read here so a mistyped depth stops every run, including one whose files never read it.
parseDepth(process.env.EFFECTED_TEST_DEPTH);
const tier = parseTier(process.env.EFFECTED_TEST_TIER);

/** The files of `list` a project owns, absolute: under its directory, or the root's own `__test__/`. */
const ownedBy = (list: ReadonlyArray<string>, projectPath: string): ReadonlyArray<string> => {
	const rel = relative(root, projectPath);
	const prefix = rel === "" ? `__test__${sep}` : `${rel}${sep}`;
	return list.filter((file) => file.split("/").join(sep).startsWith(prefix)).map((file) => join(root, file));
};

/** Every test file a project has, absolute. Tests live in `__test__/`, in a package and at the root alike. */
const testFilesOf = (projectPath: string): ReadonlyArray<string> =>
	globSync("__test__/**/*.test.{ts,tsx}", { cwd: projectPath }).map((file) => join(projectPath, file));

/**
 * The directories that are a project: the repo root, every `packages/*` and the scratchpad.
 *
 * @remarks
 * Read from disk so a new package is a project the moment it has a test file, with no entry to add here. The
 * scratchpad is a local-only probe venue: a normal project on a dev machine, invisible to CI.
 */
const projectDirs: ReadonlyArray<string> = [
	"",
	...readdirSync(join(root, "packages"), { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => `packages/${entry.name}`)
		.sort(),
	...(process.env.CI ? [] : ["scratchpad"]),
];

/**
 * One directory's project, or `null` when it has no test file or the tier leaves it nothing to run.
 *
 * @remarks
 * The project is named for the directory's `package.json`. Its tests are `__test__/**`, never beside the source, and
 * `fixtures`, `snapshots` and `utils` under it hold no tests of its own: a fixture may be a `.test.ts` file another
 * test reads. A tag does not come from a file's name: a file carries one because it says so, with a `@module-tag`
 * line, and `__test__/test-kinds.test.ts` holds each suffix to its tag.
 */
const project = (dir: string): TestProjectInlineConfiguration | null => {
	const path = join(root, dir);
	const manifest = join(path, "package.json");
	if (!existsSync(manifest)) return null;
	const files = testFilesOf(path);
	if (files.length === 0) return null;
	const name = (JSON.parse(readFileSync(manifest, "utf8")) as { readonly name: string }).name;
	const selection = projectSelection({ tier, slow: ownedBy(SLOW_TESTS, path), files });
	if (selection === null) return null;
	const base = dir === "" ? "" : `${dir}/`;
	return {
		extends: true,
		test: {
			name,
			environment: "node",
			include: selection.include ? [...selection.include] : [`${base}__test__/**/*.{test,spec}.{ts,tsx,js,jsx}`],
			exclude: [
				...configDefaults.exclude,
				`${base}__test__/{fixtures,snapshots,utils}/**`,
				`${base}{src,__test__}/**/dist/**`,
				...(selection.exclude ?? []),
			],
			// A project's files share a process where that is safe and worth it: starting one per file was 38% of the
			// pull request run's worker time (#1415). Which runs and which projects is in lib/scripts/test-tiers.ts.
			isolate: isolatesFiles(tier, name),
			env: {
				...selection.env,
				// pnpm sets this for the bootstrap, resolved from each process's cwd, so a child a test starts in a scratch
				// directory dies on it. A test that runs sibling source in a child loads tsx itself.
				NODE_OPTIONS: "",
				// Linked source has no bundler define, and its 0.0.0 fallback makes the version comparison skip itself.
				__PACKAGE_VERSION__: "0.0.0-source",
			},
			// @effected/cli-kit registers its own snapshot serializer the way a consumer does: through the config, by the
			// module whose default export it is, never with expect.addSnapshotSerializer (effected#909).
			...(name === "@effected/cli-kit"
				? {
						snapshotSerializers: [
							fileURLToPath(new URL("packages/cli-kit/src/ui-testing-serializer.ts", import.meta.url)),
						],
					}
				: {}),
		},
	};
};

const projects = projectDirs.map(project).filter((each) => each !== null);

export default defineConfig({
	plugins: [
		AgentPlugin({
			console: {
				human: "stream",
				agent: "agent",
			},
			// What a run is measured against. A missed target is its own verdict and never fails a run; the floor that
			// does is `coverage.thresholds` below.
			coverageTargets: { lines: 70, functions: 70, statements: 70, branches: 65 },
			// CI runners are ephemeral: nothing reads the SQLite history there, and persisting it plus the
			// follow-on scan cost about 24 s per run (vitest-agent#568). `persist` is opt-out by design and
			// never reads CI itself, so the decision lives here. Console summary, job summary, coverage
			// analysis and the exit code are unchanged; VITEST_AGENT_PERSIST still overrides either way.
			...(process.env.CI ? { persist: false } : {}),
		}),
	],
	test: {
		projects,
		// `unit`, `int` (a minute a test) and `e2e` (two minutes, two retries in CI) are the plugin's; the rest are the
		// kit's file kinds. A hostile file's growth checks repeat a workload until it can be timed, so its tag gives each
		// test a minute: the bound is the ratio, and the timeout only stops a reintroduced exponential from hanging the
		// run.
		tags: [
			...AgentPlugin.TAGS,
			{ name: "hostile", timeout: 60_000 },
			{ name: "parity" },
			{ name: "corpus" },
			{ name: "property" },
		],
		pool: "forks",
		// The hostile tier measures growth ratios: one file at a time, so no other file shares the runner (#1387).
		// And V8 optimizes on the main thread. On its own thread it leaves the check timing code that is not optimized
		// yet, and its CPU time counts in the check's: linear parses read up to 16x at 4x the size on Linux, and under
		// 8x without it, where quadratic work reads 16x either way (#1688). The larger young generation keeps the
		// collector from copying the large size's live objects over and over, which costs a linear parse twice as much
		// per character at the large size as at the small one.
		...(tier === "hostile"
			? { fileParallelism: false, execArgv: ["--no-concurrent-recompilation", "--max-semi-space-size=128"] }
			: {}),
		// Resolved against THIS file, not the cwd. A bare relative path here
		// resolves against wherever vitest was invoked, so a run from inside a
		// package that points `--config` here dies with
		// `Failed to load url .../packages/<pkg>/vitest.setup.ts`
		// — an error that reads as a missing file you were meant to create,
		// whose tempting "fix" is to create a per-package setup and fork it
		// permanently (effected#455).
		//
		// Vitest does NOT walk up to this config: run from inside a package it
		// uses that directory as its root with no repo config. Measured from
		// inside `packages/lockfiles`:
		//   vitest run                               -> that package only, default reporter, exit 0
		//   vitest run --project @effected/lockfiles -> "No projects matched the filter", exit 1
		//   vitest run packages/lockfiles            -> "No test files found", exit 1
		// From the repo root, `--project <name>` selects one project, and a
		// POSITIONAL filter is a substring of each test file's path (`ckfiles`
		// selects lockfiles). Run from the root; prefer `--project <name>`.
		globalSetup: [fileURLToPath(new URL("vitest.setup.ts", import.meta.url))],
		// Off unless a script passes `--coverage`: `ci:test` and `test:coverage` do. The thresholds are a hard floor on
		// any run that collects coverage.
		coverage: {
			provider: "v8",
			thresholds: { lines: 50, functions: 50, statements: 50, branches: 50 },
			// Our own sources only. Without an include, the coverage-target scan listed dependency files
			// (node_modules/.pnpm/...) as "below target" (effected#945).
			include: ["packages/*/src/**/*.{ts,tsx,mts,cts}", "lib/scripts/**/*.ts"],
			// The catalog plugin's source imports rolldown-pnpm-config's build-only virtual modules,
			// so no test can load it; its suite exercises the built pnpmfile instead.
			// The private test kit is test support that never publishes, and `Growth`'s only tests run in the hostile
			// tier with coverage off, so measured here it read as uncovered source (#1428).
			exclude: ["scratchpad/**", "packages/pnpm-plugin-effected/src/**", "packages/testing/src/**"],
		},
	},
});
