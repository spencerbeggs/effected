import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import { READS_OTHER_BUILDS, READS_OWN_BUILD, buildsReadBy } from "../lib/scripts/test-builds.js";
import { BUILD_READING_TESTS, SLOW_TESTS, isE2e, isHostile } from "../lib/scripts/test-tiers.js";

/**
 * A package test that reads built output belongs to a package the pre-test build builds for (#1487).
 *
 * @remarks
 * The lists in `lib/scripts/test-builds.ts` are kept by hand, and a test that comes to read a build they do not
 * name passes locally, where an earlier build left `dist/prod` behind, and fails on a runner's clean checkout.
 * `@effected/git`'s testing-declarations test nearly shipped that way. This scan finds the common shape: a test or
 * helper under `packages/<dir>/__test__/` that anchors a path on its own location (`import.meta`) and names
 * `dist/prod`. Its package must be in `READS_OWN_BUILD` or `READS_OTHER_BUILDS`, or the file must be in
 * `NOT_A_BUILD_READ` with the reason it matches. A read of a built package by module resolution, the way
 * `@effected/commands` reads its own, has no such shape; the measurement in `test-builds.ts` remains the authority.
 * A test file the scan finds must also stay out of the `fast` tier, which builds nothing: it is named `.e2e.test.ts`
 * or listed in `BUILD_READING_TESTS`, unless the slow or hostile tier already takes it.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A path anchored on the file's own location. */
const ANCHORED = /import\.meta\.(?:url|dirname|filename)/;

/** A `dist/prod` path, as one string or as joined segments. */
const DIST_PROD = /dist\/prod|["'`]dist["'`]\s*,\s*["'`]prod["'`]/;

/**
 * Files the scan matches that read no build of a workspace package, each with the reason. Repo-relative.
 *
 * @remarks
 * The bundler's e2e and integration tests build fixture packages into scratch directories and read those builds.
 */
const NOT_A_BUILD_READ: ReadonlyMap<string, string> = new Map([
	...[
		"packages/bundler/__test__/e2e/bundled-closure.e2e.test.ts",
		"packages/bundler/__test__/e2e/ci-meta.e2e.test.ts",
		"packages/bundler/__test__/e2e/copy-assets.e2e.test.ts",
		"packages/bundler/__test__/e2e/exe-only.e2e.test.ts",
		"packages/bundler/__test__/e2e/inferred-any.e2e.test.ts",
		"packages/bundler/__test__/e2e/kit-leaf.e2e.test.ts",
		"packages/bundler/__test__/e2e/parity.e2e.test.ts",
		"packages/bundler/__test__/e2e/runtime-subdir.e2e.test.ts",
		"packages/bundler/__test__/e2e/sibling-inline.e2e.test.ts",
		"packages/bundler/__test__/readme-example.test.ts",
		"packages/bundler/__test__/report/issues-bytes.test.ts",
	].map((file) => [file, "builds a fixture package into a scratch directory and reads that build"] as const),
]);

/** Every test and helper module under a package's `__test__/`, fixtures aside, repo-relative. */
const packageTestModules = (): ReadonlyArray<string> =>
	globSync("packages/*/__test__/**/*.{ts,tsx,mts,cts}", { cwd: ROOT })
		.map((file) => file.split("\\").join("/"))
		.filter((file) => !file.includes("/fixtures/") && !file.includes("/__fixtures__/"))
		.sort();

/** Whether `source` has the shape of a read of built output. */
const readsBuild = (source: string): boolean => ANCHORED.test(source) && DIST_PROD.test(source);

/** The package name of `packages/<dir>`. */
const nameOf = (dir: string): string =>
	(JSON.parse(readFileSync(join(ROOT, "packages", dir, "package.json"), "utf8")) as { name: string }).name;

describe("the tests that read built output", () => {
	const builds = new Set<string>([...READS_OWN_BUILD, ...Object.keys(READS_OTHER_BUILDS)]);
	const matches = packageTestModules().filter((file) => readsBuild(readFileSync(join(ROOT, file), "utf8")));

	it("finds the shape at all, so a regex that stopped matching cannot pass vacuously", () => {
		assert.include(matches, "packages/git/__test__/testing-declarations.test.ts");
		assert.include(matches, "packages/plugin/__test__/entry.test.ts");
	});

	it("belong to a package the pre-test build builds for, or say why they read none", () => {
		const unlisted = matches.filter((file) => {
			if (NOT_A_BUILD_READ.has(file)) return false;
			const dir = file.split("/")[1] as string;
			return !builds.has(nameOf(dir));
		});
		assert.deepStrictEqual(
			unlisted,
			[],
			"these tests read built output from a package lib/scripts/test-builds.ts does not build for; add the package " +
				"to READS_OWN_BUILD (or READS_OTHER_BUILDS), or, when the file reads no workspace build, to NOT_A_BUILD_READ here",
		);
	});

	it("are outside the fast tier, which builds nothing", () => {
		const inFast = matches.filter(
			(file) =>
				/\.test\.tsx?$/.test(file) &&
				!NOT_A_BUILD_READ.has(file) &&
				!(isE2e(file) || isHostile(file) || SLOW_TESTS.includes(file) || BUILD_READING_TESTS.includes(file)),
		);
		assert.deepStrictEqual(inFast, [], "name it .e2e.test.ts, or add it to BUILD_READING_TESTS in test-tiers.ts");
	});

	it("include every file BUILD_READING_TESTS names in a package a local run builds for", () => {
		assert.isAbove(BUILD_READING_TESTS.length, 0);
		const unbuilt = BUILD_READING_TESTS.filter((file) => {
			const [top, dir] = file.split("/") as [string, string];
			return top !== "packages" || buildsReadBy(nameOf(dir)).length === 0;
		});
		assert.deepStrictEqual(unbuilt, []);
	});

	it("exempts only files that exist and still match, so the exemptions cannot go stale", () => {
		for (const file of NOT_A_BUILD_READ.keys()) assert.include(matches, file, `${file} no longer matches`);
	});

	it("would have caught @effected/git missing from READS_OWN_BUILD", () => {
		const without = new Set([...builds].filter((name) => name !== "@effected/git"));
		const caught = matches.filter(
			(file) => !NOT_A_BUILD_READ.has(file) && !without.has(nameOf(file.split("/")[1] as string)),
		);
		assert.deepStrictEqual(caught, [
			"packages/git/__test__/commit-entry.test.ts",
			"packages/git/__test__/conflict-marker.test.ts",
			"packages/git/__test__/testing-declarations.test.ts",
		]);
	});
});
