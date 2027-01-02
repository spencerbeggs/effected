/**
 * The vitest tiers, derived from test file names and three named lists (#1415).
 *
 * @remarks
 * `EFFECTED_TEST_TIER` selects a run and `EFFECTED_TEST_DEPTH` selects how much input a depth-aware test reads.
 * `vitest.config.ts` wires these functions to the projects it lists; the rules live here so they can be tested.
 *
 * - No tier (a local run): every file but the hostile ones, which need the runner to themselves.
 * - `fast` (`ci:test`): the same, minus the slow, e2e, build-reading and okf files. It needs no workspace build.
 * - `e2e` (`ci:test:e2e`): every `*.e2e.test.{ts,tsx}` file and the {@link BUILD_READING_TESTS}, minus the slow ones.
 * - `okf` (`ci:okf`, beside the bundle's validation): only the files that read this repository's own `okf/`.
 * - `slow`: only the slow files.
 * - `hostile`: only the hostile files, which the config runs one file at a time.
 * - `full`: only the depth-aware files, at full depth.
 *
 * Every test file is in exactly one of `fast`, `e2e`, `okf`, `slow` and `hostile`, which `__test__/test-tiers.test.ts`
 * pins over the real files. Files leave a tier through each project's `include` and `exclude`, never by a tag filter.
 */
import { globSync } from "node:fs";
import { join } from "node:path";

/** The tiers `EFFECTED_TEST_TIER` names. */
export const TIERS = ["fast", "e2e", "okf", "slow", "hostile", "full"] as const;

/** A run `EFFECTED_TEST_TIER` selects. */
export type Tier = (typeof TIERS)[number];

/** The suffix of a hostile test file: adversarial inputs and growth checks. */
export const HOSTILE_SUFFIX = ".hostile.test.ts";

/** The suffixes of a depth-aware test file: one whose sample and full runs differ. */
export const DEPTH_SUFFIXES = [".parity.test.ts", ".corpus.test.ts", ".property.test.ts"] as const;

/** The glob that takes e2e files out of a run. */
export const E2E_GLOB = "**/*.e2e.test.{ts,tsx}";

/**
 * The slow tier: packed-install e2es, reload tests, bundle tests and sweeps that dominate CI time by their nature.
 *
 * @remarks
 * A file earns a place here by taking about 20 s or more on a CI runner, as the heavy ones below did in the Effect
 * 4.1.5 PR's run (#1382). A hostile file never belongs here: its `.hostile.test.ts` suffix already places it.
 * Paths are repo-relative, and the config refuses to load when one no longer exists, so a rename cannot drop a file
 * from every tier. The same holds for the two lists below.
 */
export const SLOW_TESTS: ReadonlyArray<string> = [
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

/**
 * The test files not named `.e2e.test.ts` that read a workspace package's built output, which the `e2e` tier runs.
 *
 * @remarks
 * Measured, not reasoned: with every `packages/<name>/dist` removed and `EFFECTED_TEST_NO_BUILD=1`, the `fast` tier must
 * pass. A test that comes to read a build and is not listed here fails `ci:test` on a runner's clean checkout.
 */
export const BUILD_READING_TESTS: ReadonlyArray<string> = [
	"__test__/bundle-budgets.test.ts",
	"packages/cli-kit/__test__/declarations.test.ts",
	"packages/commands/__test__/entrypoints.test.ts",
	"packages/commands/__test__/integration/built-package.int.test.ts",
	"packages/config-file/__test__/subpaths.test.ts",
	"packages/crypto/__test__/integration/built-package.int.test.ts",
	"packages/env/__test__/integration/built-package.int.test.ts",
	"packages/facts/__test__/integration/built-package.int.test.ts",
	"packages/files/__test__/integration/built-package.int.test.ts",
	"packages/git/__test__/commit-entry.test.ts",
	"packages/git/__test__/conflict-marker.test.ts",
	"packages/git/__test__/testing-declarations.test.ts",
	"packages/github/__test__/integration/built-package.int.test.ts",
	"packages/github-commands/__test__/integration/built-package.int.test.ts",
	"packages/glob/__test__/integration/built-package.int.test.ts",
	"packages/http/__test__/integration/built-package.int.test.ts",
	"packages/images/__test__/integration/built-package.int.test.ts",
	"packages/jsonc/__test__/integration/built-package.int.test.ts",
	"packages/jsonl/__test__/integration/built-package.int.test.ts",
	"packages/jwt/__test__/integration/built-package.int.test.ts",
	"packages/kit/__test__/entrypoints.test.ts",
	"packages/lsp/__test__/integration/built-package.int.test.ts",
	"packages/manifest/__test__/integration/built-package.int.test.ts",
	"packages/markdown/__test__/integration/built-package.int.test.ts",
	"packages/markdown/__test__/lint/subpaths.test.ts",
	"packages/markdown/__test__/subpaths.test.ts",
	"packages/memfs/__test__/integration/built-package.int.test.ts",
	"packages/npm/__test__/node-declarations.test.ts",
	"packages/oauth/__test__/integration/built-package.int.test.ts",
	"packages/plugin/__test__/bin-launch.test.ts",
	"packages/plugin/__test__/built-config.test.ts",
	"packages/plugin/__test__/entry.test.ts",
	"packages/plugin/__test__/re-exports.test.ts",
	"packages/plugin/__test__/tsconfig-presets.test.ts",
	"packages/pnpm-plugin-effected/__test__/catalog.test.ts",
	"packages/pnpm/__test__/entrypoints.test.ts",
	"packages/pnpm/__test__/settings/declarations.test.ts",
	"packages/runtimes/__test__/integration/built-package.int.test.ts",
	"packages/s3/__test__/integration/built-package.int.test.ts",
	"packages/schema-org/__test__/integration/built-package.int.test.ts",
	"packages/schemastore/__test__/integration/built-package.int.test.ts",
	"packages/semver/__test__/integration/built-package.int.test.ts",
	"packages/shell/__test__/integration/built-package.int.test.ts",
	"packages/source/__test__/integration/built-package.int.test.ts",
	"packages/spdx/__test__/integration/built-package.int.test.ts",
	"packages/store/__test__/integration/built-package.int.test.ts",
	"packages/templates/__test__/integration/built-package.int.test.ts",
	"packages/walker/__test__/integration/built-package.int.test.ts",
	"packages/webhooks/__test__/integration/built-package.int.test.ts",
	"packages/telemetry/__test__/integration/built-package.int.test.ts",
	"packages/toml/__test__/integration/built-package.int.test.ts",
	"packages/workspaces/__test__/schema-entry.test.ts",
	"packages/yaml/__test__/integration/built-package.int.test.ts",
];

/**
 * The test files that read this repository's own `okf/` directory from disk, which only the `okf` tier runs.
 *
 * @remarks
 * To find one that is missing, run the `fast` and `e2e` tiers with `okf/` moved aside and read what fails.
 */
export const OKF_TESTS: ReadonlyArray<string> = ["__test__/package-counts-okf.test.ts"];

/** The glob that takes hostile files out of a run. */
export const HOSTILE_GLOB = "**/*.hostile.test.{ts,tsx}";

/** Whether `file` ends in `suffix`, or in its `.tsx` form. */
const hasSuffix = (file: string, suffix: string): boolean => file.endsWith(suffix) || file.endsWith(`${suffix}x`);

/** Whether `file` is a hostile test file. */
export const isHostile = (file: string): boolean => hasSuffix(file, HOSTILE_SUFFIX);

/** Whether `file` is an e2e test file. */
export const isE2e = (file: string): boolean => /\.e2e\.test\.tsx?$/.test(file);

/** Whether `file` is a depth-aware test file. */
export const isDepthAware = (file: string): boolean => DEPTH_SUFFIXES.some((suffix) => hasSuffix(file, suffix));

/**
 * The tier in `raw`: none when unset, and anything unknown throws, the empty string too.
 *
 * @remarks
 * The empty string is refused for the reason {@link parseDepth} refuses it: a workflow expression that expands to
 * nothing must not read as a local run, which would drop the slow exclusion without saying so (#1424).
 */
export const parseTier = (raw: string | undefined): Tier | undefined => {
	if (raw === undefined) return undefined;
	if ((TIERS as ReadonlyArray<string>).includes(raw)) return raw as Tier;
	throw new Error(`EFFECTED_TEST_TIER must be one of ${TIERS.join(", ")} or unset, got ${JSON.stringify(raw)}`);
};

/** The depth in `raw`: `sample` when unset, and anything but `sample` or `full` throws, the empty string too. */
export const parseDepth = (raw: string | undefined): "sample" | "full" => {
	if (raw === undefined || raw === "sample") return "sample";
	if (raw === "full") return "full";
	throw new Error(`EFFECTED_TEST_DEPTH must be "sample" or "full", or unset for "sample"; got ${JSON.stringify(raw)}`);
};

/**
 * Refuses lists that would drop a file from every tier or run it in two.
 *
 * @throws When a listed path does not exist, is a hostile file, or is in more than one list.
 */
export const validateLists = (input: {
	readonly slow: ReadonlyArray<string>;
	readonly buildReading: ReadonlyArray<string>;
	readonly okf: ReadonlyArray<string>;
	readonly exists: (path: string) => boolean;
}): void => {
	const listed = [...input.slow, ...input.buildReading, ...input.okf];
	const refuse = (message: string, files: ReadonlyArray<string>): void => {
		if (files.length > 0) throw new Error(`${message}:\n  ${files.join("\n  ")}`);
	};
	refuse(
		"the test tier lists (lib/scripts/test-tiers.ts) name files that do not exist",
		listed.filter((file) => !input.exists(file)),
	);
	refuse("the test tier lists name hostile files, which their suffix already places", listed.filter(isHostile));
	refuse(
		"a file is in more than one list of SLOW_TESTS, BUILD_READING_TESTS and OKF_TESTS",
		listed.filter((file, index) => listed.indexOf(file) !== index),
	);
};

/**
 * The projects whose test files each need a process of their own, because they assert on what a fresh process has
 * or has not loaded.
 *
 * @remarks
 * Measured, as the build list is: with file isolation off, the fast tier failed in exactly these two. cli-kit's UI
 * tests assert that Ink is not loaded until a screen needs it, which is only true of a process that has not loaded
 * it for an earlier file; the bundler's tests hold module state the same way. git's untrusted-mode suites replace
 * the allow-list module with `vi.mock` (`packages/git/__test__/allowListSeam.ts`) so the second layer can be shown
 * against real git with no switch in production code, and a module mock applies only in a process that has not loaded
 * the real module for an earlier file. To measure it again, run the fast tier with `--no-isolate` and read what fails.
 */
export const NEEDS_FRESH_PROCESS: ReadonlySet<string> = new Set([
	"@effected/bundler",
	"@effected/cli-kit",
	"@effected/git",
]);

/**
 * Whether each of `project`'s test files gets a process of its own under `tier`.
 *
 * @remarks
 * A process per file is the safe default and the costly one: every file loads the same modules again. In the fast
 * tier and in a run with no tier, a project's files share a process unless the project needs a fresh one. The
 * hostile tier always isolates, since a growth check reads the CPU time of its own process, and so do the slow and
 * full tiers, where the time is not worth the risk.
 */
export const isolatesFiles = (tier: Tier | undefined, project: string): boolean =>
	tier === "hostile" || tier === "slow" || tier === "full" || NEEDS_FRESH_PROCESS.has(project);

/** What one project runs under a tier. */
export interface ProjectSelection {
	readonly include?: ReadonlyArray<string>;
	readonly exclude?: ReadonlyArray<string>;
	readonly env?: Readonly<Record<string, string>>;
}

/**
 * What one project runs under `tier`, or `null` to drop the project from the run.
 *
 * @param input - `slow`, `buildReading` and `okf` are the listed files the project owns, and `files` every test file
 * it has; all spelled the same way, absolute or repo-relative.
 */
export const projectSelection = (input: {
	readonly tier: Tier | undefined;
	readonly slow: ReadonlyArray<string>;
	readonly buildReading: ReadonlyArray<string>;
	readonly okf: ReadonlyArray<string>;
	readonly files: ReadonlyArray<string>;
}): ProjectSelection | null => {
	/** `include` over the project's `files`, or `null` when there is nothing to include. */
	const only = (include: ReadonlyArray<string>): ProjectSelection | null => (include.length === 0 ? null : { include });
	switch (input.tier) {
		case undefined:
			return { exclude: [HOSTILE_GLOB] };
		case "fast":
			return { exclude: [HOSTILE_GLOB, E2E_GLOB, ...input.slow, ...input.buildReading, ...input.okf] };
		case "e2e":
			return only(
				input.files.filter(
					(file) =>
						(isE2e(file) || input.buildReading.includes(file)) &&
						!input.slow.includes(file) &&
						!input.okf.includes(file),
				),
			);
		case "okf":
			return only(input.okf);
		case "slow":
			return only(input.slow);
		case "hostile":
			return only(input.files.filter(isHostile));
		case "full": {
			const selection = only(input.files.filter(isDepthAware));
			return selection === null ? null : { ...selection, env: { EFFECTED_TEST_DEPTH: "full" } };
		}
	}
};

/**
 * Every test file the project in `dir` has, repo-relative; `dir` is `""` for the repository root.
 *
 * @remarks
 * The files vitest collects for a project: under `<dir>/__test__/`, outside its top-level `fixtures`, `snapshots` and
 * `utils` directories and outside `node_modules` and `dist`.
 */
export const testFilesOf = (root: string, dir: string): ReadonlyArray<string> => {
	const base = dir === "" ? "__test__" : `${dir}/__test__`;
	return globSync(`${base}/**/*.{test,spec}.{ts,tsx,js,jsx}`, { cwd: root })
		.map((file) => file.split("\\").join("/"))
		.filter(
			(file) => !/^(?:fixtures|snapshots|utils)\/|(?:^|\/)(?:node_modules|dist)\//.test(file.slice(base.length + 1)),
		)
		.sort();
};

/** What a project's `include` and `exclude` are under a tier, and the variables the tier adds. */
export interface ProjectFiles {
	readonly include: ReadonlyArray<string>;
	readonly exclude: ReadonlyArray<string>;
	readonly env?: Readonly<Record<string, string>>;
}

/**
 * The files of the project in `dir` under `tier`, or `null` when it has no test file or the tier leaves it nothing to
 * run. `dir` is repo-relative, `""` for the repository root.
 *
 * @remarks
 * The one place a project's `include` and `exclude` are built: `vitest.config.ts` hands them to Vitest, adding only
 * Vitest's own default excludes, and `__test__/test-tiers.test.ts` reads them over the real files. A listed file is
 * spelled absolute and a glob relative to `root`. Tests live in `__test__/`, never beside the source, and `fixtures`,
 * `snapshots` and `utils` under it hold no tests of their own: a fixture may be a `.test.ts` file another test reads.
 */
export const projectFiles = (input: {
	readonly tier: Tier | undefined;
	readonly root: string;
	readonly dir: string;
}): ProjectFiles | null => {
	const { tier, root, dir } = input;
	const base = dir === "" ? "" : `${dir}/`;
	const absolute = (file: string): string => join(root, file);
	/** The files of `list` the project owns: under its directory, or the root's own `__test__/`. */
	const ownedBy = (list: ReadonlyArray<string>): ReadonlyArray<string> =>
		list.filter((file) => file.startsWith(dir === "" ? "__test__/" : base)).map(absolute);
	const files = testFilesOf(root, dir).map(absolute);
	if (files.length === 0) return null;
	const selection = projectSelection({
		tier,
		slow: ownedBy(SLOW_TESTS),
		buildReading: ownedBy(BUILD_READING_TESTS),
		okf: ownedBy(OKF_TESTS),
		files,
	});
	if (selection === null) return null;
	return {
		include: selection.include ?? [`${base}__test__/**/*.{test,spec}.{ts,tsx,js,jsx}`],
		exclude: [
			`${base}__test__/{fixtures,snapshots,utils}/**`,
			`${base}{src,__test__}/**/dist/**`,
			...(selection.exclude ?? []),
		],
		...(selection.env === undefined ? {} : { env: selection.env }),
	};
};
