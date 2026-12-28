/**
 * No package has two subpaths that differ only in case: on a case-insensitive file system (macOS, Windows) the files
 * the build writes for them are one. And a converted package gives a module file no key but its own name.
 *
 * @remarks
 * A package's subpaths are its source `exports` keys, plus `./<name>` for each module file `"./*"` would publish:
 * every `.ts` or `.tsx` file directly in `src/`, converted or not. This is deliberately wider than the bundler, which
 * matches only the wildcard's own extension (`"./src/*.ts"` publishes no `.tsx` file), so it errs toward reporting. As
 * the bundler reads them, `index.ts`, declaration files, tests and dotfiles are no modules, a file an explicit key
 * names is published under that key alone, and a key set to `null` publishes nothing. A key holding a `*` is a pattern,
 * not a subpath. `"."` is written out as `index`, so it is compared as `./index`, and `src/Index.ts` collides with it.
 *
 * The rule: two different subpaths, extension left off, that are equal after `toLowerCase()`. The bundler's
 * `exports-case-collision` folds export keys the same way; this gate adds the module files and needs no build.
 *
 * The second rule: in a converted package, an explicit key whose target is a module file directly in `src/`, one that
 * starts with an uppercase letter, is `./<FileName>`. The build publishes such a file under the explicit key alone, so
 * any other key takes away the subpath the file's name promises. The fixtures under `__test__/fixtures/exports-case/`
 * hold the gate to what it must reject.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, it } from "vitest";
import { ROOT, workspace } from "./support/package-counts.js";
import type { KitPackage } from "./support/packages.js";
import { kitPackages } from "./support/packages.js";

const FIXTURES = join(ROOT, "__test__", "fixtures", "exports-case");

/** The groups of different subpaths that are equal in lower case, each in the order given. */
const caseCollisions = (subpaths: ReadonlyArray<string>): ReadonlyArray<ReadonlyArray<string>> => {
	const groups = new Map<string, Set<string>>();
	for (const subpath of subpaths) {
		const folded = (subpath === "." ? "./index" : subpath).toLowerCase();
		groups.set(folded, (groups.get(folded) ?? new Set()).add(subpath));
	}
	return [...groups.values()].filter((group) => group.size > 1).map((group) => [...group]);
};

const stringsIn = (value: unknown): ReadonlyArray<string> =>
	typeof value === "string"
		? [value]
		: typeof value === "object" && value !== null
			? Object.values(value).flatMap(stringsIn)
			: [];

/** The subpaths an `exports` map and the files directly in `src/` publish, or would publish under `"./*"`. */
const subpathsOf = (exports: Record<string, unknown>, files: ReadonlyArray<string>): ReadonlyArray<string> => {
	const keys = Object.keys(exports).filter((key) => !key.includes("*") && exports[key] !== null);
	const owned = new Set(keys.flatMap((key) => stringsIn(exports[key])));
	const modules = files.flatMap((file) => {
		const name = /^(?!\.)(.+)\.tsx?$/.exec(file)?.[1];
		if (name === undefined || name === "index" || /\.(d|test)$/.test(name)) return [];
		if (owned.has(`./src/${file}`) || exports[`./${name}`] === null) return [];
		return [`./${name}`];
	});
	return [...keys, ...modules];
};

/** One sentence for each explicit key that publishes a module file of `src/` under another name than the file's. */
const renamedModules = (pkg: KitPackage): ReadonlyArray<string> =>
	Object.entries((pkg.manifest.exports ?? {}) as Record<string, unknown>).flatMap(([key, value]) => {
		if (!pkg.converted || key.includes("*")) return [];
		return stringsIn(value).flatMap((target) => {
			const [, file, name] = /^\.\/src\/((\p{Lu}[^/]*)\.tsx?)$/u.exec(target) ?? [];
			if (name === undefined || /\.(?:d|test)$/.test(name) || key === `./${name}`) return [];
			return [`${pkg.name}: "${key}" names the module file src/${file}, whose key is "./${name}"`];
		});
	});

/** One sentence for each collision in a package. */
const violations = (pkg: KitPackage): ReadonlyArray<string> => {
	const files = readdirSync(join(pkg.dir, "src"), { withFileTypes: true })
		.filter((entry) => !entry.isDirectory())
		.map((entry) => entry.name)
		.sort();
	const exports = (pkg.manifest.exports ?? {}) as Record<string, unknown>;
	return caseCollisions(subpathsOf(exports, files)).map(
		(group) => `${pkg.name}: ${group.map((subpath) => `"${subpath}"`).join(" and ")} differ only in case`,
	);
};

describe("caseCollisions", () => {
	it("groups the keys that differ only in case", () => {
		assert.deepStrictEqual(caseCollisions(["./Glob", "./glob", "./node"]), [["./Glob", "./glob"]]);
		assert.deepStrictEqual(caseCollisions(["./Glob", "./node"]), []);
	});

	it('compares "." as "./index", and a subpath named twice with itself alone', () => {
		assert.deepStrictEqual(caseCollisions([".", "./Index"]), [[".", "./Index"]]);
		assert.deepStrictEqual(caseCollisions(["./Glob", "./Glob"]), []);
	});

	it("compares two module files", () => {
		assert.deepStrictEqual(caseCollisions(subpathsOf({}, ["Foo.ts", "foo.tsx"])), [["./Foo", "./foo"]]);
	});

	it("takes no subpath from the index, a declaration file, a test, a dotfile or another extension", () => {
		const files = ["index.ts", "env.d.ts", "Vault.test.ts", ".Vault.ts", "register.mjs", "Vault.tsx"];
		assert.deepStrictEqual(subpathsOf({}, files), ["./Vault"]);
	});

	it("takes no second subpath from a file an explicit key names", () => {
		assert.deepStrictEqual(subpathsOf({ "./Entry": { import: "./src/entry.ts" } }, ["entry.ts"]), ["./Entry"]);
	});
});

describe("the exports-case check", () => {
	const fixtures = new Map(kitPackages(FIXTURES).map((pkg) => [pkg.name, pkg]));
	const violationsOf = (name: string): ReadonlyArray<string> => {
		const pkg = fixtures.get(name);
		assert.isDefined(pkg, `no fixture package ${name}`);
		return violations(pkg);
	};

	it("holds every fixture package", () => {
		assert.strictEqual(fixtures.size, 6);
	});

	it("accepts a clean package", () => {
		assert.deepStrictEqual(violationsOf("@effected/clean"), []);
	});

	it("accepts what a null key keeps unpublished", () => {
		assert.deepStrictEqual(violationsOf("@effected/nulled"), []);
	});

	it("names two export keys (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/two-keys"), [
			'@effected/two-keys: "./Glob" and "./glob" differ only in case',
		]);
	});

	it("names a module file beside an export key (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/file-and-key"), [
			'@effected/file-and-key: "./Node" and "./node" differ only in case',
		]);
	});

	it('names a module file beside "." (positive control)', () => {
		assert.deepStrictEqual(violationsOf("@effected/root-and-index"), [
			'@effected/root-and-index: "." and "./Index" differ only in case',
		]);
	});
});

describe("the module-key check", () => {
	const fixtures = new Map(kitPackages(FIXTURES).map((pkg) => [pkg.name, pkg]));
	const renamedIn = (name: string): ReadonlyArray<string> => {
		const pkg = fixtures.get(name);
		assert.isDefined(pkg, `no fixture package ${name}`);
		return renamedModules(pkg);
	};

	it("names an explicit key that is not its module file's name (positive control)", () => {
		assert.deepStrictEqual(renamedIn("@effected/renamed-module"), [
			'@effected/renamed-module: "./foo" names the module file src/Foo.ts, whose key is "./Foo"',
			'@effected/renamed-module: "./bar" names the module file src/Bar.ts, whose key is "./Bar"',
		]);
	});

	it("accepts a special entry over a lowercase file", () => {
		assert.deepStrictEqual(renamedIn("@effected/clean"), []);
	});

	it("reads no package that is not converted", () => {
		const pkg = fixtures.get("@effected/renamed-module");
		assert.isDefined(pkg);
		assert.deepStrictEqual(renamedModules({ ...pkg, converted: false }), []);
	});
});

describe("the kit's subpaths", () => {
	const packages = kitPackages();

	it("differ by more than case in every package", () => {
		assert.strictEqual(packages.length, workspace, "the listing must reach every package");
		assert.deepStrictEqual(packages.flatMap(violations), [], "rename one of the two");
		console.log(`exports-case: ${packages.length} packages are held`);
	});

	it("name each module file of a converted package by its own name", () => {
		assert.strictEqual(packages.length, workspace, "the listing must reach every package");
		assert.deepStrictEqual(packages.flatMap(renamedModules), [], "give the file its own name as its key, or none");
	});
});
