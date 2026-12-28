/**
 * A converted package's `src/index.ts` is its module list: one `export * as X from "./X.js"` line per module, with
 * every module file `"./*"` publishes in it, and its manifest closes `./internal/*` and publishes nothing under
 * `src/internal/` by another key.
 *
 * @remarks
 * A package is converted when its source `package.json` has the `"./*"` export. A module file the index leaves out is
 * one a consumer reaches by subpath and no reader of the index finds. `subpathOnlyModules` names the modules that are left
 * out on purpose. A published file whose name is no namespace name can never be listed, so it fails. A `"./*"` value
 * other than `./src/*.ts` or `./src/*.tsx` lists no module the gate can read, so it fails too. The order of the
 * lines is the formatter's, and is not checked. The fixtures under `__test__/fixtures/module-index/` hold the gate to what it must reject.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as Result from "effect/Result";
import { assert, describe, it } from "vitest";
import { ROOT, workspace } from "./support/package-counts.js";
import type { KitPackage } from "./support/packages.js";
import { MODULE_NAME, exportTargets, indexModules, kitPackages } from "./support/packages.js";
import { publishedModules, subpathOnlyModules } from "./support/reach.js";
import { workingFiles } from "./support/tracked-files.js";

const FIXTURES = join(ROOT, "__test__", "fixtures", "module-index");

/** What is wrong with a converted package's module list, one message each. */
const moduleListProblems = (pkg: KitPackage): ReadonlyArray<string> => {
	const src = join(pkg.dir, "src");
	const problems: Array<string> = [];
	const exports = pkg.manifest.exports as Readonly<Record<string, unknown>>;
	// No module can be listed from a wildcard the gate cannot read, so this problem is returned alone.
	const wildcard = exports["./*"];
	if (typeof wildcard !== "string") {
		return [`${pkg.name}: "./*" must be a string, "./src/*.ts" or "./src/*.tsx"`];
	}
	if (wildcard !== "./src/*.ts" && wildcard !== "./src/*.tsx") {
		return [`${pkg.name}: "./*" must be "./src/*.ts" or "./src/*.tsx", not "${wildcard}"`];
	}
	if (exports["./internal/*"] !== null) problems.push(`${pkg.name}: package.json must export "./internal/*": null`);
	for (const [key, value] of Object.entries(exports)) {
		// A more specific key wins over the null one, so closing `./internal/*` does not close a file another key names.
		if (exportTargets(value).some((target) => target.startsWith("./src/internal/"))) {
			problems.push(`${pkg.name}: "${key}" publishes a file of src/internal/`);
		}
	}

	const index = indexModules(readFileSync(join(src, "index.ts"), "utf8"));
	if (Result.isFailure(index)) {
		problems.push(`${pkg.name}: src/index.ts holds a line that is no namespace export: ${index.failure}`);
		return problems;
	}
	const modules = index.success;
	const listed = new Set([...modules, ...subpathOnlyModules(pkg)]);
	for (const { name, file } of publishedModules(pkg)) {
		if (!MODULE_NAME.test(name)) {
			problems.push(
				`${pkg.name}: src/${file} is published, but its name is no namespace name; rename it in PascalCase`,
			);
		} else if (!listed.has(name)) {
			problems.push(`${pkg.name}: src/${file} is missing from src/index.ts`);
		}
	}
	return problems;
};

describe("indexModules", () => {
	it("reads the modules of a namespace-only index", () => {
		assert.deepStrictEqual(
			indexModules('export * as AtomicFile from "./AtomicFile.js";\nexport * as Walk from "./Walk.js";\n'),
			Result.succeed(["AtomicFile", "Walk"]),
		);
	});

	it("refuses a flat export", () => {
		assert.isTrue(Result.isFailure(indexModules('export { write } from "./AtomicFile.js";\n')));
	});

	it("refuses a namespace named differently from its file", () => {
		assert.isTrue(Result.isFailure(indexModules('export * as Files from "./AtomicFile.js";\n')));
	});

	it("refuses a lowercase namespace", () => {
		const line = 'export * as testing from "./testing.js";';
		assert.deepStrictEqual(indexModules(`${line}\n`), Result.fail(line));
	});

	it("refuses a namespace that reaches into internal", () => {
		assert.isTrue(Result.isFailure(indexModules('export * as Run from "./internal/Run.js";\n')));
	});

	it("accepts a leading comment block, line comments and blank lines", () => {
		assert.deepStrictEqual(
			indexModules(
				'/**\n * The package.\n *\n * @packageDocumentation\n */\n\n// Walking.\nexport * as Walk from "./Walk.js";\n\n',
			),
			Result.succeed(["Walk"]),
		);
	});

	it("refuses every other statement, naming the first offending line", () => {
		const good = 'export * as Walk from "./Walk.js";\n';
		for (const line of [
			'export type * as Types from "./Types.js";',
			'export * from "./Walk.js";',
			'import * as Walk from "./Walk.js";',
			'import "./Walk.js";',
			'export type { Walk } from "./Walk.js";',
			"export const a = 1;",
			'const a = "/*";',
			'export * as Walk from "./Walk.js"; export const a = 1;',
		]) {
			assert.deepStrictEqual(indexModules(`${good}${line}\nexport const later = 2;\n`), Result.fail(line), line);
		}
	});
});

describe("the module-list check", () => {
	const fixtures = new Map(kitPackages(FIXTURES).map((pkg) => [pkg.name, pkg]));
	const problemsOf = (name: string): ReadonlyArray<string> => {
		const pkg = fixtures.get(name);
		assert.isDefined(pkg, `no fixture package ${name}`);
		assert.isTrue(pkg.converted, `${name} must count as converted`);
		return moduleListProblems(pkg);
	};

	it("accepts a conforming package", () => {
		assert.deepStrictEqual(problemsOf("conforming"), []);
	});

	it("accepts an index that leaves out a module reaching an optional peer", () => {
		assert.deepStrictEqual(problemsOf("subpath-only"), []);
	});

	it("names a module file the index leaves out (positive control)", () => {
		assert.deepStrictEqual(problemsOf("missing-module"), ["missing-module: src/Walk.ts is missing from src/index.ts"]);
	});

	it("names a manifest that leaves internal modules open (positive control)", () => {
		assert.deepStrictEqual(problemsOf("open-internal"), [
			'open-internal: package.json must export "./internal/*": null',
		]);
	});

	it("names each key that publishes a file of internal (positive control)", () => {
		assert.deepStrictEqual(problemsOf("reopened-internal"), [
			'reopened-internal: "./parts" publishes a file of src/internal/',
			'reopened-internal: "./internal/parts" publishes a file of src/internal/',
			'reopened-internal: "./internal/deep/*" publishes a file of src/internal/',
		]);
	});

	it("accepts the formatter's order, which is not the code-unit one", () => {
		assert.deepStrictEqual(problemsOf("formatter-order"), []);
	});

	it("names a published file whose name is no namespace name (positive control)", () => {
		assert.deepStrictEqual(problemsOf("unindexable"), [
			"unindexable: src/Blob-Store.ts is published, but its name is no namespace name; rename it in PascalCase",
			"unindexable: src/Blob.cache.ts is published, but its name is no namespace name; rename it in PascalCase",
			"unindexable: src/Blob_Store.ts is published, but its name is no namespace name; rename it in PascalCase",
		]);
	});

	it("names a .tsx module the index leaves out when the wildcard publishes .tsx files (positive control)", () => {
		assert.deepStrictEqual(problemsOf("tsx-modules"), ["tsx-modules: src/View.tsx is missing from src/index.ts"]);
	});

	it("a wildcard that names a folder is refused", () => {
		assert.deepStrictEqual(problemsOf("folder-wildcard"), [
			'folder-wildcard: "./*" must be "./src/*.ts" or "./src/*.tsx", not "./src/modules/*.ts"',
		]);
	});

	it("a wildcard with conditions is refused", () => {
		assert.deepStrictEqual(problemsOf("conditional-wildcard"), [
			'conditional-wildcard: "./*" must be a string, "./src/*.ts" or "./src/*.tsx"',
		]);
	});

	it("a tsx wildcard is read", () => {
		assert.deepStrictEqual(problemsOf("tsx-wildcard"), []);
	});

	it("does not ask for a file the wildcard does not publish", () => {
		assert.deepStrictEqual(problemsOf("unpublished"), []);
	});

	it("names a line of the index that is no namespace export (positive control)", () => {
		assert.deepStrictEqual(problemsOf("flat-export"), [
			'flat-export: src/index.ts holds a line that is no namespace export: export { walk } from "./Walk.js";',
		]);
	});
});

describe("the kit's converted packages", () => {
	const packages = kitPackages();
	const converted = packages.filter((pkg) => pkg.converted);

	it("are every package whose manifest has the ./* export", () => {
		assert.strictEqual(packages.length, workspace, "the listing must reach every package");
		const wildcard = workingFiles(ROOT, [":(glob)packages/*/package.json"]).filter((file) => {
			const manifest = JSON.parse(readFileSync(join(ROOT, file), "utf8")) as { readonly exports?: unknown };
			return typeof manifest.exports === "object" && manifest.exports !== null && "./*" in manifest.exports;
		});
		assert.strictEqual(converted.length, wildcard.length);
		console.log(`module-index: ${converted.length} of ${packages.length} packages are converted`);
	});

	it("list their modules in src/index.ts and close ./internal/*", () => {
		assert.deepStrictEqual(converted.flatMap(moduleListProblems), []);
	});
});
