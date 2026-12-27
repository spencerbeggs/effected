import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import { READS_OTHER_BUILDS, READS_OWN_BUILD, buildsReadBy } from "../lib/scripts/test-builds.js";
import { BUILD_READING_TESTS, SLOW_TESTS, isDepthAware, isE2e, isHostile } from "../lib/scripts/test-tiers.js";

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
 *
 * The `hostile` and `full` tiers build nothing either, so a hostile or depth-aware file must not have the shape, nor
 * import, directly or through other helpers, a module under a `__test__/` that has it.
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
		"packages/bundler/__test__/e2e/annotated-suite.e2e.test.ts",
		"packages/bundler/__test__/e2e/bundled-closure.e2e.test.ts",
		"packages/bundler/__test__/e2e/ci-meta.e2e.test.ts",
		"packages/bundler/__test__/e2e/copy-assets.e2e.test.ts",
		"packages/bundler/__test__/e2e/declarations-modules.e2e.test.ts",
		"packages/bundler/__test__/e2e/exe-only.e2e.test.ts",
		"packages/bundler/__test__/e2e/inferred-any.e2e.test.ts",
		"packages/bundler/__test__/e2e/kit-leaf.e2e.test.ts",
		"packages/bundler/__test__/e2e/parity.e2e.test.ts",
		"packages/bundler/__test__/e2e/pure-calls.e2e.test.ts",
		"packages/bundler/__test__/e2e/runtime-subdir.e2e.test.ts",
		"packages/bundler/__test__/e2e/sibling-inline.e2e.test.ts",
		"packages/bundler/__test__/e2e/wildcard-exports.e2e.test.ts",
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

/** A relative specifier of an import, a re-export, a dynamic import, a `vi.mock` or a `new URL`. */
const RELATIVE = /(?:\bfrom|\bimport|\bvi\.mock\s*\(|\bnew URL\s*\()\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g;

/** The source of a repo-relative module, or `undefined` when there is no such file. */
const fromDisk = (file: string): string | undefined => {
	const path = join(ROOT, file);
	return existsSync(path) && statSync(path).isFile() ? readFileSync(path, "utf8") : undefined;
};

/** `file` and every module under a `__test__/` it reaches by relative imports. */
const withHelpers = (file: string, read: (file: string) => string | undefined = fromDisk): ReadonlyArray<string> => {
	const reached = new Set([file]);
	for (const each of reached) {
		for (const [, specifier] of (read(each) ?? "").matchAll(RELATIVE)) {
			const target = posix.join(posix.dirname(each), specifier as string);
			const found = [target, target.replace(/\.js$/, ".ts"), target.replace(/\.js$/, ".tsx"), `${target}.ts`].find(
				(candidate) => read(candidate) !== undefined,
			);
			if (found !== undefined && /(?:^|\/)__test__\//.test(found)) reached.add(found);
		}
	}
	return [...reached];
};

/** The test files of the tiers that build nothing and are placed by name, the repository root's included. */
const unbuiltTierFiles = (): ReadonlyArray<string> =>
	globSync("{,packages/*/}__test__/**/*.test.{ts,tsx}", { cwd: ROOT })
		.map((file) => file.split("\\").join("/"))
		.filter((file) => !file.includes("/fixtures/") && (isHostile(file) || isDepthAware(file)))
		.sort();

describe("the hostile and full tiers, which build nothing", () => {
	it("follow a helper's helper to a build read, and leave source modules alone", () => {
		const files: Readonly<Record<string, string>> = {
			"packages/p/__test__/a.hostile.test.ts": 'import { b } from "./support/b.js";\nimport "../src/index.js";',
			"packages/p/__test__/support/b.ts": 'export * from "./c.js";',
			"packages/p/__test__/support/c.ts": 'new URL("../../dist/prod/x.js", import.meta.url);',
			"packages/p/src/index.ts": "",
		};
		assert.deepStrictEqual(
			withHelpers("packages/p/__test__/a.hostile.test.ts", (file) => files[file]),
			["packages/p/__test__/a.hostile.test.ts", "packages/p/__test__/support/b.ts", "packages/p/__test__/support/c.ts"],
		);
		assert.isTrue(readsBuild(files["packages/p/__test__/support/c.ts"] as string));
	});

	it("reach the real helpers, so a walk that stopped following imports cannot pass vacuously", () => {
		const reached = unbuiltTierFiles().flatMap((file) => withHelpers(file));
		assert.include(reached, "packages/markdown/__test__/e2e/support/oracle.ts");
	});

	it("read no build, in a test file or in a helper it imports", () => {
		const reads = unbuiltTierFiles().flatMap((file) =>
			withHelpers(file)
				.filter((each) => !NOT_A_BUILD_READ.has(each) && readsBuild(fromDisk(each) as string))
				.map((each) => (each === file ? file : `${file} (through ${each})`)),
		);
		assert.deepStrictEqual(reads, [], "the hostile and full tiers build nothing; move the build read to an e2e file");
	});
});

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
