/**
 * A package's main entry, `src/index.ts`, loads in any JavaScript runtime: nothing it reaches at run time is a Node or
 * Bun module or a platform package. Runtime-specific code sits behind a `/node` or `/bun` subpath.
 *
 * @remarks
 * The walk follows relative imports and every `@effected/<pkg>[/<subpath>]` import, through the target package's
 * source `exports`. Third-party packages are not followed, so one that loads Node modules passes unless
 * `NODE_ONLY_PACKAGES` names it. A bare `require("x")` call is not read: in ESM it needs `node:module`, which is
 * denied. The fixtures under `__test__/fixtures/main-entry-runtime/` hold the gate to what it must reject, and those under
 * `__test__/fixtures/reach/` hold the walk to what counts as reach.
 */
import { existsSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, relative } from "node:path";
import { assert, describe, it } from "vitest";
import { ROOT, workspace } from "./support/package-counts.js";
import type { KitPackage } from "./support/packages.js";
import { kitPackages } from "./support/packages.js";
import { reach } from "./support/reach.js";

const REACH_FIXTURES = join(ROOT, "__test__", "fixtures", "reach");
const GATE_FIXTURES = join(ROOT, "__test__", "fixtures", "main-entry-runtime");

/**
 * The main entries allowed to load runtime-specific modules, by path under `packages/`, each with why.
 *
 * @remarks
 * Only main entries are walked, so only they are listed. `cli-kit/src/ui.ts`, the `./ui` entry, renders to a Node
 * terminal; it needs no exemption, and cli-kit's main entry stays held.
 */
const EXEMPT: ReadonlyMap<string, string> = new Map([
	["github-actions/src/index.ts", "a GitHub Action runs on Node"],
	["cli/src/index.ts", "a tool package, which runs on Node"],
	["mcp/src/index.ts", "a tool package, which runs on Node"],
	["engine/src/index.ts", "a tool package, which runs on Node"],
	["bundler/src/index.ts", "a tool package, which runs on Node"],
	["plugin/src/index.ts", "a tool package, which runs on Node"],
	["testing/src/index.ts", "private test support, never published"],
]);

/**
 * The packages whose main entry reaches a denied module today, each with exactly the denied specifiers it reaches and
 * a chain that reaches them. Never add one.
 */
const KNOWN: ReadonlyMap<string, { readonly specifiers: ReadonlyArray<string>; readonly reason: string }> = new Map([
	[
		"app",
		{
			specifiers: ["@effect/sql-sqlite-node/SqliteClient"],
			reason: "src/AppCache.ts -> store's root -> store's src/Cache.ts",
		},
	],
	[
		"changesets",
		{
			specifiers: ["node:fs", "node:fs/promises", "node:os", "node:path", "node:url"],
			reason: "src/PendingChangesets.ts imports node:fs; src/ReleasePlan.ts also reaches workspaces' root",
		},
	],
	[
		"sbom",
		{
			specifiers: ["@sigstore/sign"],
			reason: "src/SigstoreSigner.ts",
		},
	],
	["store", { specifiers: ["@effect/sql-sqlite-node/SqliteClient"], reason: "src/Cache.ts" }],
	[
		"workspaces",
		{
			specifiers: ["node:fs/promises", "node:os", "node:path", "node:url"],
			reason: "src/ConfigDependencyHooks.ts and its internal/configDependencyFetch.ts",
		},
	],
]);

/** Runtime-specific packages, denied with or without a subpath. */
const PLATFORM_PACKAGES = [
	"@effect/platform-node",
	"@effect/platform-node-shared",
	"@effect/platform-bun",
	"@effect/sql-sqlite-node",
];

/** Third-party packages known to load Node modules, denied with or without a subpath. */
const NODE_ONLY_PACKAGES = [
	// Its build requires `crypto`, `os` and `http2`.
	"@sigstore/sign",
];

const BUILTINS: ReadonlySet<string> = new Set(builtinModules);

const isDenied = (specifier: string): boolean =>
	specifier.startsWith("node:") ||
	specifier === "bun" ||
	specifier.startsWith("bun:") ||
	BUILTINS.has(specifier) ||
	[...PLATFORM_PACKAGES, ...NODE_ONLY_PACKAGES].some((name) => specifier === name || specifier.startsWith(`${name}/`));

/** A specifier a main entry must not reach, and the sentence that says so with the shortest chain to it. */
interface Violation {
	readonly specifier: string;
	readonly message: string;
}

/** Each denied module, and each kit module its package does not export, that the main entry of `pkg` reaches. */
const violations = (pkg: KitPackage, root: string): ReadonlyArray<Violation> =>
	reach(join(pkg.dir, "src", "index.ts"), { followKit: true, root })
		.filter(({ specifier, refused }) => refused || isDenied(specifier))
		.map(({ specifier, via, refused }) => ({
			specifier,
			message: `${pkg.name} reaches ${specifier}${refused ? ", which its package does not export" : ""}: ${via
				.map((file) => relative(root, file))
				.join(" -> ")}`,
		}));

describe("reach", () => {
	const reached = (tree: string) =>
		reach(join(REACH_FIXTURES, tree, "index.ts"), { followKit: false }).map(({ specifier, via }) => ({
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

	it("counts an import() whose promise is chained", () => {
		assert.deepStrictEqual(reached("thenable"), [
			{ specifier: "node:fs", via: ["index.ts"] },
			{ specifier: "node:os", via: ["index.ts"] },
		]);
	});

	it("counts an import() of a plain template literal, and one with import options", () => {
		assert.deepStrictEqual(reached("template"), [{ specifier: "node:fs", via: ["index.ts"] }]);
		assert.deepStrictEqual(reached("import-options"), [{ specifier: "node:fs", via: ["index.ts"] }]);
	});

	it("counts `import x = require()`, unless it imports types", () => {
		assert.deepStrictEqual(reached("import-equals"), [
			{ specifier: "node:fs", via: ["index.ts"] },
			{ specifier: "node:path", via: ["index.ts"] },
		]);
	});

	it("throws on a kit import that resolves to nothing", () => {
		const follow = (tree: string) => () =>
			reach(join(REACH_FIXTURES, tree, "index.ts"), { followKit: true, root: GATE_FIXTURES });
		assert.throws(follow("kit-absent"), /@effected\/absent/);
		assert.throws(follow("kit-missing-module"), /@effected\/provider\/Gone/);
	});

	it("breaks a tie between export patterns by the longer key, as Node does", () => {
		const tree = join(REACH_FIXTURES, "pattern-tie");
		assert.deepStrictEqual(
			reach(join(tree, "index.ts"), { followKit: true, root: tree }).flatMap(({ specifier }) =>
				specifier.startsWith("node:") ? [specifier] : [],
			),
			["node:fs", "node:os"],
		);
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
			"@sigstore/sign",
			"path/posix",
			"util/types",
		]) {
			assert.isTrue(isDenied(specifier), specifier);
		}
		for (const specifier of [
			"effect",
			"effect/Path",
			"@effect/platform-nodes",
			"fsevents",
			"@effected/fs",
			"@sigstore/bundle",
			"events-emitter/x",
		]) {
			assert.isFalse(isDenied(specifier), specifier);
		}
	});
});

describe("the main-entry check", () => {
	const fixtures = new Map(kitPackages(GATE_FIXTURES).map((pkg) => [pkg.name, pkg]));
	const violationsOf = (name: string): ReadonlyArray<string> => {
		const pkg = fixtures.get(name);
		assert.isDefined(pkg, `no fixture package ${name}`);
		return violations(pkg, GATE_FIXTURES).map(({ message }) => message);
	};

	it("holds every fixture package", () => {
		assert.strictEqual(fixtures.size, 10);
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

	it("names a Node module behind another kit package's named subpath (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/via-subpath"), [
			"@effected/via-subpath reaches node:fs: packages/via-subpath/src/index.ts -> packages/provider/src/node.ts",
		]);
	});

	it('names a Node module behind another kit package\'s "./*" module (positive control)', () => {
		assert.deepStrictEqual(violationsOf("@effected/via-module"), [
			"@effected/via-module reaches node:path: packages/via-module/src/index.ts -> packages/provider/src/Walk.ts",
		]);
	});

	it("names a kit module its package does not export (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/via-internal"), [
			"@effected/via-internal reaches @effected/provider/internal/secret, which its package does not export: packages/via-internal/src/index.ts",
		]);
	});

	it('names a kit file "./*" resolves in the workspace and the build does not publish (positive control)', () => {
		assert.deepStrictEqual(violationsOf("@effected/via-nested"), [
			"@effected/via-nested reaches @effected/provider/sub/Nested, which its package does not export: packages/via-nested/src/index.ts",
			"@effected/via-nested reaches @effected/provider/lower, which its package does not export: packages/via-nested/src/index.ts",
		]);
	});
});

describe("the kit's main entries", () => {
	const packages = kitPackages();
	const entryOf = (pkg: KitPackage): string => relative(join(ROOT, "packages"), join(pkg.dir, "src", "index.ts"));
	const held = packages.filter((pkg) => !EXEMPT.has(entryOf(pkg)));
	const found = new Map(held.map((pkg) => [relative(join(ROOT, "packages"), pkg.dir), violations(pkg, ROOT)]));

	it("are every package's but the exempt ones", () => {
		assert.strictEqual(packages.length, workspace, "the listing must reach every package");
		assert.deepStrictEqual(
			[...EXEMPT.keys()].filter((entry) => !existsSync(join(ROOT, "packages", entry))),
			[],
			"an exempt entry names no file",
		);
		assert.strictEqual(EXEMPT.size, 7);
		assert.strictEqual(held.length, workspace - 7);
		console.log(`main-entry-runtime: ${held.length} of ${packages.length} main entries are held`);
	});

	it("reach no Node or Bun module and no platform package, but the known ones", () => {
		assert.deepStrictEqual(
			[...found].filter(([directory]) => !KNOWN.has(directory)).flatMap(([, all]) => all.map((each) => each.message)),
			[],
			"move the runtime-specific code behind a /node or /bun subpath",
		);
	});

	it("reach exactly the known violations, so none is added and a fixed one leaves the list", () => {
		for (const [directory, { specifiers }] of KNOWN) {
			const all = found.get(directory) ?? [];
			assert.deepStrictEqual(
				all.map((each) => each.specifier).sort(),
				[...specifiers].sort(),
				all.map((each) => each.message).join("\n"),
			);
		}
	});
});
