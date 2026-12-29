/**
 * Every `@effected/<pkg>[/<subpath>]` specifier in a package's `src/` names something that package publishes, so an
 * installed copy resolves what the workspace link resolves.
 *
 * @remarks
 * The rules are {@link kitSpecifierProblems}'s. Every package is read, converted or not, in every source file, so an
 * import behind `./node` or `./testing` is held as one in the main entry is. A type-only import counts: it stays in the
 * published declarations. No package names another that is never published, but for the named exceptions. The fixtures
 * under `__test__/fixtures/kit-specifiers/` hold the gate to what it must reject.
 */
import { join } from "node:path";
import { assert, describe, it } from "vitest";
import { ROOT, workspace } from "./support/package-counts.js";
import { kitPackages } from "./support/packages.js";
import { kitSpecifierProblems, writtenSpecifiers } from "./support/reach.js";

const FIXTURES = join(ROOT, "__test__", "fixtures", "kit-specifiers");

describe("writtenSpecifiers", () => {
	it("reads every form of an import, the erased ones included", () => {
		assert.deepStrictEqual(
			writtenSpecifiers(
				[
					'import "a";',
					'import b from "b";',
					'import type { C } from "c";',
					'export type * from "d";',
					'export * as E from "e";',
					'const f = import("f");',
					'type G = import("g").G;',
					'type H = typeof import("h");',
					'import i = require("i");',
					'import type J = require("j");',
					'// import "k";',
					"const l = 'import \"l\"';",
				].join("\n"),
			),
			["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"],
		);
	});
});

describe("the kit-specifier check", () => {
	const fixtures = new Map(kitPackages(FIXTURES).map((pkg) => [pkg.name, pkg]));
	const problemsOf = (name: string): ReadonlyArray<string> => {
		const pkg = fixtures.get(`@effected/${name}`);
		assert.isDefined(pkg, `no fixture package ${name}`);
		return kitSpecifierProblems(pkg);
	};

	it("accepts a root, a module subpath and a special entry", () => {
		assert.deepStrictEqual(problemsOf("conforming"), []);
	});

	it("names a module behind a special entry, imported outside the main entry (positive control)", () => {
		assert.deepStrictEqual(problemsOf("behind-entry"), [
			"@effected/behind-entry: src/node/load.ts imports @effected/provider/node/NodeWalk, which its package does not publish",
		]);
	});

	it("names a specifier imported for its types alone (positive control)", () => {
		assert.deepStrictEqual(problemsOf("types-alone"), [
			"@effected/types-alone: src/index.ts imports @effected/provider/internal/secret, which its package does not publish",
			"@effected/types-alone: src/index.ts imports @effected/provider/node/NodeWalk, which its package does not publish",
		]);
	});

	it("names a specifier that resolves to nothing (positive control)", () => {
		assert.deepStrictEqual(problemsOf("unresolved"), [
			"@effected/unresolved: src/index.ts imports @effected/provider/Gone, which resolves to nothing",
			"@effected/unresolved: src/index.ts imports @effected/absent, which resolves to nothing",
		]);
	});

	it("names an import of a package that is never published (positive control)", () => {
		assert.deepStrictEqual(problemsOf("private-import"), [
			"@effected/private-import: src/Git.ts imports @effected/testing/Depth, but @effected/testing is not published",
		]);
	});

	it("holds an unconverted package to it too (positive control)", () => {
		assert.deepStrictEqual(problemsOf("unconverted-private"), [
			"@effected/unconverted-private: src/index.ts imports @effected/testing/Depth, but @effected/testing is not published",
		]);
	});

	it("excepts exactly the plugin's import of the test kit (positive control)", () => {
		assert.deepStrictEqual(problemsOf("plugin"), [
			"@effected/plugin: src/index.ts imports @effected/secret, but @effected/secret is not published",
		]);
	});

	it("resolves a conditions object through import, then default", () => {
		assert.deepStrictEqual(problemsOf("conditions"), []);
	});
});

describe("the kit's own imports of the kit", () => {
	it("name only what the target package publishes", () => {
		const packages = kitPackages();
		assert.strictEqual(packages.length, workspace, "the listing must reach every package");
		assert.deepStrictEqual(
			packages.flatMap(kitSpecifierProblems),
			[],
			"import the namespace from the package's entry: a module behind ./node has no subpath of its own",
		);
	});
});
