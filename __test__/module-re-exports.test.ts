/**
 * In a converted package a module file re-exports only named parts of its own `src/internal/`, so every other name is
 * declared where it is published.
 *
 * @remarks
 * The rules are {@link reExportProblems}'s. The fixtures under `__test__/fixtures/module-re-exports/` hold the gate to
 * what it must reject: each breaks one rule and no other.
 */
import { join } from "node:path";
import { assert, describe, it } from "vitest";
import { ROOT } from "./support/package-counts.js";
import { kitPackages } from "./support/packages.js";
import { reExportProblems } from "./support/re-exports.js";

const FIXTURES = join(ROOT, "__test__", "fixtures", "module-re-exports");

describe("the re-export check", () => {
	const fixtures = new Map(kitPackages(FIXTURES).map((pkg) => [pkg.name, pkg]));
	const fixture = (name: string) => {
		const pkg = fixtures.get(name);
		assert.isDefined(pkg, `no fixture package ${name}`);
		return pkg;
	};
	const problemsOf = (name: string): ReadonlyArray<string> => {
		const pkg = fixture(name);
		assert.isTrue(pkg.converted, `${name} must count as converted`);
		return reExportProblems(pkg);
	};
	const outside = (name: string, file: string, specifier: string) =>
		`${name}: ${file} re-exports from ${specifier}; a module re-exports only named parts from ./internal/`;

	it("a module that re-exports named parts of internal passes", () => {
		assert.deepStrictEqual(problemsOf("conforming"), []);
	});

	it("an unconverted package is not read", () => {
		const pkg = fixture("unconverted");
		assert.isFalse(pkg.converted);
		assert.deepStrictEqual(reExportProblems(pkg), []);
	});

	it("names a re-export of another module (positive control)", () => {
		assert.deepStrictEqual(problemsOf("outside-internal"), [outside("outside-internal", "src/Git.ts", "./Walk.js")]);
	});

	it("names a re-export of another package (positive control)", () => {
		assert.deepStrictEqual(problemsOf("outside-package"), [outside("outside-package", "src/Git.ts", "effect/Effect")]);
	});

	it("names a path that leaves internal again (positive control)", () => {
		assert.deepStrictEqual(problemsOf("internal-escape"), [
			outside("internal-escape", "src/Git.ts", "./internal/../Walk.js"),
		]);
	});

	it("reads the modules of a special entry's folder (positive control)", () => {
		assert.deepStrictEqual(problemsOf("node-folder"), [outside("node-folder", "src/node/NodeGit.ts", "../Git.js")]);
	});

	it("names an import that is exported again (positive control)", () => {
		assert.deepStrictEqual(problemsOf("import-then-export"), [
			outside("import-then-export", "src/Git.ts", "./Walk.js"),
		]);
	});

	it("names a star re-export (positive control)", () => {
		assert.deepStrictEqual(problemsOf("star"), ["star: src/Git.ts has a star re-export; only an entry file may"]);
	});

	it("names a namespace re-export (positive control)", () => {
		assert.deepStrictEqual(problemsOf("star-as"), [
			"star-as: src/Git.tsx has a star re-export; only an entry file may",
		]);
	});

	it("names a namespace import that is exported again (positive control)", () => {
		assert.deepStrictEqual(problemsOf("namespace-again"), [
			"namespace-again: src/Git.ts has a star re-export; only an entry file may",
		]);
	});

	it("names a re-export in an internal file (positive control)", () => {
		assert.deepStrictEqual(problemsOf("internal-re-export"), [
			"internal-re-export: src/internal/deep/more.ts re-exports; internal files only declare",
		]);
	});

	it("names an import an internal file exports again (positive control)", () => {
		assert.deepStrictEqual(problemsOf("internal-import-export"), [
			"internal-import-export: src/internal/more.ts re-exports; internal files only declare",
		]);
	});

	it("names a re-export directly in internal (positive control)", () => {
		assert.deepStrictEqual(problemsOf("internal-direct"), [
			"internal-direct: src/internal/more.ts re-exports; internal files only declare",
		]);
	});

	it("names a re-export in a file that is no module and no entry (positive control)", () => {
		const helper = (file: string) => `helper-barrel: ${file} re-exports; it is neither a module nor an entry file`;
		assert.deepStrictEqual(problemsOf("helper-barrel"), [
			helper("src/helper.ts"),
			helper("src/node/internal/more.ts"),
			helper("src/shared/all.ts"),
		]);
	});

	it("reads a file a lowercase key names, unless it is a special entry file (positive control)", () => {
		assert.deepStrictEqual(problemsOf("entry-files"), [
			outside("entry-files", "src/Git.ts", "./all.js"),
			"entry-files: src/all.ts re-exports; it is neither a module nor an entry file",
		]);
	});

	it("names a barrel a lowercase key publishes (positive control)", () => {
		assert.deepStrictEqual(problemsOf("shared-barrel"), [
			"shared-barrel: src/shared/all.ts re-exports; it is neither a module nor an entry file",
		]);
	});

	it("names an exported import alias of a namespace (positive control)", () => {
		assert.deepStrictEqual(problemsOf("export-import"), [
			"export-import: src/Git.ts has a star re-export; only an entry file may",
		]);
	});

	it("names a namespace taken apart into exports (positive control)", () => {
		assert.deepStrictEqual(problemsOf("destructured"), [outside("destructured", "src/Git.ts", "./Walk.js")]);
	});

	it("names an imported namespace exported as the default (positive control)", () => {
		assert.deepStrictEqual(problemsOf("default-export"), [
			"default-export: src/Git.ts has a star re-export; only an entry file may",
		]);
	});

	it("counts one declaration under two spellings of its file as one (positive control)", () => {
		assert.deepStrictEqual(problemsOf("two-spellings"), [
			"two-spellings: WriteError is re-exported by src/Git.ts and src/Walk.ts; a name has one home",
		]);
	});

	it("names a name with two homes (positive control)", () => {
		assert.deepStrictEqual(problemsOf("two-homes"), [
			"two-homes: WriteError is re-exported by src/Git.ts and src/Walk.ts; a name has one home",
		]);
	});

	it("two declarations of one name each have a home", () => {
		assert.deepStrictEqual(problemsOf("two-declarations"), []);
	});

	it("names a declaration with two homes under two names (positive control)", () => {
		assert.deepStrictEqual(problemsOf("renamed-home"), [
			"renamed-home: WriteError is re-exported by src/Git.ts and src/Walk.ts; a name has one home",
		]);
	});
});

describe("the kit's converted packages", () => {
	it("re-export only named parts of their own internal folders", () => {
		assert.deepStrictEqual(kitPackages().flatMap(reExportProblems), []);
	});
});
