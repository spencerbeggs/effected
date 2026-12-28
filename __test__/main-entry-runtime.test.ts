/**
 * A package's main entry, `src/index.ts`, loads in any JavaScript runtime: nothing it reaches at run time is a Node or
 * Bun module or a platform package. Runtime-specific code sits behind a `/node` or `/bun` subpath.
 *
 * @remarks
 * The walk follows relative imports and, through another kit package's root, that package's `src/index.ts`. The
 * fixtures under `__test__/fixtures/main-entry-runtime/` hold the gate to what it must reject, and those under
 * `__test__/fixtures/reach/` hold the walk to what counts as reach.
 */
import { builtinModules } from "node:module";
import { join, relative } from "node:path";
import { assert, describe, it } from "vitest";
import { ROOT, workspace } from "./support/package-counts.js";
import type { KitPackage } from "./support/packages.js";
import { kitPackages } from "./support/packages.js";
import { reach } from "./support/reach.js";

const REACH_FIXTURES = join(ROOT, "__test__", "fixtures", "reach");
const GATE_FIXTURES = join(ROOT, "__test__", "fixtures", "main-entry-runtime");

/** The entries allowed to load runtime-specific modules. `cli-kit/ui` is a subpath, so cli-kit's main entry is held. */
const EXEMPT: ReadonlySet<string> = new Set([
	"github-actions",
	"cli-kit/ui",
	"cli",
	"mcp",
	"engine",
	"bundler",
	"plugin",
	"testing",
]);

/** The packages whose main entry reaches a denied module today, each with a chain that reaches it. Never add one. */
const KNOWN: ReadonlyMap<string, string> = new Map([
	["app", "src/AppCache.ts -> store's root -> store's src/Cache.ts imports @effect/sql-sqlite-node"],
	["changesets", "src/PendingChangesets.ts imports node:fs; src/ReleasePlan.ts also reaches workspaces' root"],
	["store", "src/Cache.ts imports @effect/sql-sqlite-node"],
	["workspaces", "src/ConfigDependencyHooks.ts imports node:url, and its internal/configDependencyFetch.ts node:os"],
]);

/** Runtime-specific packages, denied with or without a subpath. */
const PLATFORM_PACKAGES = [
	"@effect/platform-node",
	"@effect/platform-node-shared",
	"@effect/platform-bun",
	"@effect/sql-sqlite-node",
];

const BUILTINS: ReadonlySet<string> = new Set(builtinModules);

const isDenied = (specifier: string): boolean =>
	specifier.startsWith("node:") ||
	specifier === "bun" ||
	specifier.startsWith("bun:") ||
	BUILTINS.has(specifier.split("/")[0] ?? "") ||
	PLATFORM_PACKAGES.some((name) => specifier === name || specifier.startsWith(`${name}/`));

/** One message for each denied module the main entry of `pkg` reaches, with the shortest chain to it. */
const violations = (pkg: KitPackage, root: string): ReadonlyArray<string> =>
	reach(join(pkg.dir, "src", "index.ts"), { followKitRoots: true, root })
		.filter(({ specifier }) => isDenied(specifier))
		.map(
			({ specifier, via }) =>
				`${pkg.name} reaches ${specifier}: ${via.map((file) => relative(root, file)).join(" -> ")}`,
		);

const directoryOf = (pkg: KitPackage): string => relative(join(pkg.dir, ".."), pkg.dir);

describe("reach", () => {
	const reached = (tree: string) =>
		reach(join(REACH_FIXTURES, tree, "index.ts"), { followKitRoots: false }).map(({ specifier, via }) => ({
			specifier,
			via: via.map((file) => relative(join(REACH_FIXTURES, tree), file)),
		}));

	it("names a specifier with the files that lead to it", () => {
		assert.deepStrictEqual(reached("relative"), [{ specifier: "node:fs", via: ["index.ts", "a.ts"] }]);
	});

	it("does not count a type-only import, a type query, a comment or a string", () => {
		assert.deepStrictEqual(reached("type-only"), []);
	});

	it("counts a dynamic import", () => {
		assert.deepStrictEqual(reached("lazy"), [{ specifier: "node:fs", via: ["index.ts"] }]);
	});

	it("reports a package specifier", () => {
		assert.deepStrictEqual(reached("sqlite"), [{ specifier: "@effect/sql-sqlite-node", via: ["index.ts"] }]);
	});

	it("gives the shortest chain", () => {
		assert.deepStrictEqual(reached("shortest"), [{ specifier: "node:fs", via: ["index.ts", "short.ts"] }]);
	});

	it("throws on a relative import that names no file, so a broken link never reads as clean", () => {
		assert.throws(() => reached("broken"), /gone\.js/);
	});
});

describe("the denied modules", () => {
	it("are Node and Bun builtins and the platform packages", () => {
		for (const specifier of [
			"node:fs",
			"node:test",
			"fs",
			"fs/promises",
			"bun",
			"bun:sqlite",
			"@effect/platform-node",
			"@effect/platform-node/NodeRuntime",
			"@effect/platform-node-shared/NodeStream",
			"@effect/platform-bun",
			"@effect/sql-sqlite-node",
		]) {
			assert.isTrue(isDenied(specifier), specifier);
		}
		for (const specifier of ["effect", "effect/Path", "@effect/platform-nodes", "fsevents", "@effected/fs"]) {
			assert.isFalse(isDenied(specifier), specifier);
		}
	});
});

describe("the main-entry check", () => {
	const fixtures = new Map(kitPackages(GATE_FIXTURES).map((pkg) => [pkg.name, pkg]));
	const violationsOf = (name: string): ReadonlyArray<string> => {
		const pkg = fixtures.get(name);
		assert.isDefined(pkg, `no fixture package ${name}`);
		return violations(pkg, GATE_FIXTURES);
	};

	it("holds every fixture package", () => {
		assert.strictEqual(fixtures.size, 5);
	});

	it("accepts a clean package", () => {
		assert.deepStrictEqual(violationsOf("@effected/clean"), []);
	});

	it("accepts a package that imports a Node module's types alone", () => {
		assert.deepStrictEqual(violationsOf("@effected/types"), []);
	});

	it("names a main entry that imports a Node module (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/direct"), [
			"@effected/direct reaches node:fs: packages/direct/src/index.ts",
		]);
	});

	it("names a Node module behind two internal modules (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/deep"), [
			"@effected/deep reaches node:fs: packages/deep/src/index.ts -> packages/deep/src/outer.ts -> packages/deep/src/internal/inner.ts",
		]);
	});

	it("names a Node module behind another kit package's root (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/through"), [
			"@effected/through reaches node:fs: packages/through/src/index.ts -> packages/direct/src/index.ts",
		]);
	});
});

describe("the kit's main entries", () => {
	const packages = kitPackages();
	const held = packages.filter((pkg) => !EXEMPT.has(directoryOf(pkg)));
	const found = new Map(held.map((pkg) => [directoryOf(pkg), violations(pkg, ROOT)]));

	it("are every package's but the exempt ones", () => {
		assert.strictEqual(packages.length, workspace, "the listing must reach every package");
		// Seven of the eight exempt entries are main entries; `cli-kit/ui` is not one.
		assert.strictEqual(held.length, workspace - 7);
		console.log(`main-entry-runtime: ${held.length} of ${packages.length} main entries are held`);
	});

	it("reach no Node or Bun module and no platform package, but the known ones", () => {
		assert.deepStrictEqual(
			[...found].filter(([directory]) => !KNOWN.has(directory)).flatMap(([, messages]) => messages),
			[],
			"move the runtime-specific code behind a /node or /bun subpath",
		);
	});

	it("still have every known violation, so a fixed one leaves the list", () => {
		assert.deepStrictEqual(
			[...KNOWN.keys()].filter((directory) => (found.get(directory)?.length ?? 0) === 0),
			[],
		);
	});
});
