import { existsSync, globSync } from "node:fs";
import { dirname, join, matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import type { Tier } from "../lib/scripts/test-tiers.js";
import {
	BUILD_READING_TESTS,
	DEPTH_SUFFIXES,
	E2E_GLOB,
	HOSTILE_SUFFIX,
	NEEDS_FRESH_PROCESS,
	OKF_TESTS,
	SLOW_TESTS,
	TIERS,
	isE2e,
	isHostile,
	isolatesFiles,
	parseDepth,
	parseTier,
	projectFiles,
	projectSelection,
	testFilesOf,
	validateLists,
} from "../lib/scripts/test-tiers.js";

/**
 * The run each `EFFECTED_TEST_TIER` selects, derived from file names and three named lists (#1415).
 *
 * @remarks
 * `vitest.config.ts` only wires these functions to the projects it lists, so the rules are pinned here:
 * which files a tier includes or excludes, which projects it drops, and which mistakes stop the config loading.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("the tier and depth variables", () => {
	it("names the six tiers and the suffixes that place a file", () => {
		assert.deepStrictEqual([...TIERS], ["fast", "e2e", "okf", "slow", "hostile", "full"]);
		assert.strictEqual(HOSTILE_SUFFIX, ".hostile.test.ts");
		assert.deepStrictEqual([...DEPTH_SUFFIXES], [".parity.test.ts", ".corpus.test.ts", ".property.test.ts"]);
	});

	it("reads an unset tier as none", () => {
		assert.strictEqual(parseTier(undefined), undefined);
		assert.strictEqual(parseTier("hostile"), "hostile");
	});

	it("refuses an unknown tier and an unknown depth", () => {
		assert.throws(() => parseTier("timing"), /EFFECTED_TEST_TIER must be one of fast, e2e, okf, slow, hostile, full/);
		// A workflow expression that expands to nothing must not read as a local run, which drops the slow exclusion.
		assert.throws(() => parseTier(""), /EFFECTED_TEST_TIER/);
		assert.throws(() => parseDepth("Full"), /EFFECTED_TEST_DEPTH/);
		// A workflow expression that expands to nothing must not read as a full run.
		assert.throws(() => parseDepth(""), /EFFECTED_TEST_DEPTH/);
		assert.strictEqual(parseDepth(undefined), "sample");
		assert.strictEqual(parseDepth("full"), "full");
	});
});

describe("validateLists", () => {
	const exists = (path: string): boolean => path !== "packages/a/__test__/gone.test.ts";
	const none = { slow: [], buildReading: [], okf: [], exists };
	const gone = "packages/a/__test__/gone.test.ts";
	const hostile = "packages/a/__test__/a.hostile.test.ts";
	const file = "packages/a/__test__/s.test.ts";

	it("accepts lists whose files exist", () => {
		validateLists({
			slow: ["packages/a/__test__/s.test.ts"],
			buildReading: ["packages/a/__test__/b.test.ts"],
			okf: ["packages/a/__test__/o.test.ts"],
			exists,
		});
	});

	it("refuses a path that is missing, in any list", () => {
		for (const list of ["slow", "buildReading", "okf"] as const) {
			assert.throws(() => validateLists({ ...none, [list]: [gone] }), /do not exist[\s\S]*gone\.test\.ts/, list);
		}
	});

	// The suffix already places a hostile file; listed too, it would run in two tiers.
	it("refuses a hostile file in any list", () => {
		for (const list of ["slow", "buildReading", "okf"] as const) {
			assert.throws(() => validateLists({ ...none, [list]: [hostile] }), /hostile/, list);
		}
	});

	// A file in two lists would run in two tiers, or, taken out by both, in none.
	it("refuses a file that is in two lists", () => {
		for (const [one, two] of [
			["slow", "buildReading"],
			["slow", "okf"],
			["buildReading", "okf"],
		] as const) {
			assert.throws(
				() => validateLists({ ...none, [one]: [file], [two]: [file] }),
				/more than one list[\s\S]*s\.test\.ts/,
				`${one} and ${two}`,
			);
		}
	});

	it("accepts the real lists, which name files that exist", () => {
		validateLists({
			slow: SLOW_TESTS,
			buildReading: BUILD_READING_TESTS,
			okf: OKF_TESTS,
			exists: (path) => existsSync(join(ROOT, path)),
		});
	});
});

describe("isE2e", () => {
	it("places a file by its suffix, a .tsx file too", () => {
		assert.isTrue(isE2e("a/__test__/e2e/x.e2e.test.ts"));
		assert.isTrue(isE2e("a/__test__/e2e/x.e2e.test.tsx"));
		assert.isFalse(isE2e("a/__test__/x.int.test.ts"));
		assert.isFalse(isE2e("a/__test__/e2e/utils/e2e.ts"));
	});
});

describe("isolatesFiles", () => {
	// Starting a process for every test file was 38% of the pull request run's worker time (#1415): a thousand
	// files each loading the same modules. Files of one project now share a process in the runs with a coverage
	// gate to hold, unless the project's tests assert on what a fresh process has or has not loaded.
	it("shares a process between a project's files in the fast tier and in a run with no tier", () => {
		for (const tier of ["fast", "e2e", "okf", undefined] as const) {
			assert.isFalse(isolatesFiles(tier, "@effected/glob"), String(tier));
		}
	});

	it("keeps a file to its own process in the projects that need a fresh one", () => {
		assert.isAbove(NEEDS_FRESH_PROCESS.size, 0);
		for (const project of NEEDS_FRESH_PROCESS) {
			for (const tier of ["fast", "e2e", "okf", undefined] as const)
				assert.isTrue(isolatesFiles(tier, project), project);
		}
	});

	// A growth check reads the CPU time of its process, so nothing else may run in that process; the slow tier's
	// e2es spawn and pack; the full tier is rare and long. None of them is worth the risk for the time.
	it("keeps a file to its own process in the hostile, slow and full tiers", () => {
		for (const tier of ["hostile", "slow", "full"] as const) {
			assert.isTrue(isolatesFiles(tier, "@effected/glob"), tier);
		}
	});
});

describe("projectSelection", () => {
	const files = [
		"/r/p/__test__/a.test.ts",
		"/r/p/__test__/a.hostile.test.ts",
		"/r/p/__test__/a.parity.test.ts",
		"/r/p/__test__/s.e2e.test.ts",
		"/r/p/__test__/v.e2e.test.tsx",
		"/r/p/__test__/t.e2e.test.ts",
		"/r/p/__test__/b.test.ts",
		"/r/p/__test__/o.test.ts",
	];
	const slow = ["/r/p/__test__/s.e2e.test.ts"];
	const buildReading = ["/r/p/__test__/b.test.ts"];
	const okf = ["/r/p/__test__/o.test.ts"];
	const select = (tier: Tier | undefined, of: ReadonlyArray<string> = files) =>
		projectSelection({ tier, slow, buildReading, okf, files: of });
	const bare = (tier: Tier) =>
		projectSelection({ tier, slow: [], buildReading: [], okf: [], files: ["/r/p/__test__/a.test.ts"] });

	it("with no tier, excludes hostile files only", () => {
		assert.deepStrictEqual(select(undefined), { exclude: ["**/*.hostile.test.{ts,tsx}"] });
	});

	it("fast also excludes the slow, e2e, build-reading and okf files", () => {
		assert.deepStrictEqual(select("fast"), {
			exclude: ["**/*.hostile.test.{ts,tsx}", E2E_GLOB, ...slow, ...buildReading, ...okf],
		});
	});

	it("e2e includes the e2e and build-reading files that are not slow, and drops a project with none", () => {
		assert.deepStrictEqual(select("e2e"), {
			include: ["/r/p/__test__/v.e2e.test.tsx", "/r/p/__test__/t.e2e.test.ts", "/r/p/__test__/b.test.ts"],
		});
		assert.isNull(bare("e2e"));
		assert.isNull(select("e2e", slow));
	});

	it("okf includes the okf files alone, and drops a project with none", () => {
		assert.deepStrictEqual(select("okf"), { include: okf });
		assert.isNull(bare("okf"));
	});

	it("slow includes only the slow files and drops a project with none", () => {
		assert.deepStrictEqual(select("slow"), { include: slow });
		assert.isNull(bare("slow"));
	});

	it("hostile includes the hostile-suffix files and drops a project with none", () => {
		assert.deepStrictEqual(select("hostile"), { include: ["/r/p/__test__/a.hostile.test.ts"] });
		assert.isNull(bare("hostile"));
	});

	it("full includes the depth-aware files at full depth and drops a project with none", () => {
		assert.deepStrictEqual(select("full"), {
			include: ["/r/p/__test__/a.parity.test.ts"],
			env: { EFFECTED_TEST_DEPTH: "full" },
		});
		assert.isNull(bare("full"));
	});

	it("places a .tsx file by the same suffixes", () => {
		assert.deepStrictEqual(select("full", ["/r/p/__test__/v.property.test.tsx"]), {
			include: ["/r/p/__test__/v.property.test.tsx"],
			env: { EFFECTED_TEST_DEPTH: "full" },
		});
	});
});

/** Every test file in the repository, under the directory of the project that owns it, repo-relative. */
const realProjects = [
	"",
	...globSync("packages/*/package.json", { cwd: ROOT }).map((manifest) => dirname(manifest).split("\\").join("/")),
].map((dir) => ({ dir, files: testFilesOf(ROOT, dir) }));
const real = realProjects.flatMap((project) => project.files);

/**
 * The files `tier` runs: each project's `include` less its `exclude`, both built by the function `vitest.config.ts`
 * builds its projects with.
 */
const ran = (tier: Tier | undefined): ReadonlySet<string> =>
	new Set(
		realProjects.flatMap(({ dir, files }) => {
			const project = projectFiles({ tier, root: ROOT, dir });
			if (project === null) return [];
			// A pattern is absolute, for a listed file, or relative to the root, for a glob.
			const matches = (file: string, pattern: string): boolean =>
				matchesGlob(file, pattern) || matchesGlob(join(ROOT, file), pattern);
			return files.filter(
				(file) =>
					project.include.some((pattern) => matches(file, pattern)) &&
					!project.exclude.some((pattern) => matches(file, pattern)),
			);
		}),
	);

describe("the real test files of the repository", () => {
	it("finds them, so a glob that stopped matching cannot pass vacuously", () => {
		assert.isAbove(real.length, 1000);
		for (const file of [...SLOW_TESTS, ...BUILD_READING_TESTS, ...OKF_TESTS]) assert.include(real, file);
	});

	// What CI runs on a pull request and its release: a file in no tier is silently untested, in two it runs twice.
	it("runs each file in exactly one of fast, e2e, okf, slow and hostile", () => {
		const tiers = (["fast", "e2e", "okf", "slow", "hostile"] as const).map((tier) => [tier, ran(tier)] as const);
		const wrong = real.flatMap((file) => {
			const on = tiers.filter(([, files]) => files.has(file)).map(([tier]) => tier);
			return on.length === 1 ? [] : [`${file}: ${on.join(", ") || "none"}`];
		});
		assert.deepStrictEqual(wrong, []);
	});

	it("runs every file but the hostile ones in a run with no tier", () => {
		const local = ran(undefined);
		assert.deepStrictEqual(
			real.filter((file) => local.has(file) === isHostile(file)),
			[],
		);
	});
});
