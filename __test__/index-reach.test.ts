/**
 * A package's main entry, `src/index.ts`, reaches no optional peer and no heavy dependency, so importing the package
 * never needs a dependency the consumer may not have installed, nor loads a large one they did not ask for. A module
 * that reaches one is left out of the index and imported by subpath.
 *
 * @remarks
 * An optional peer is a name `peerDependenciesMeta` marks `optional`, in the package's own manifest or in that of the
 * kit package whose file imports it. The latter is excused when the package, or a kit package earlier on the import
 * chain, requires it. The walk follows relative and `@effected/` imports, `import()` of a literal included, and counts
 * no type-only import. The fixtures under `__test__/fixtures/index-reach/` hold the gate to what it must reject.
 */
import { join, relative } from "node:path";
import { assert, describe, it } from "vitest";
import { ROOT, workspace } from "./support/package-counts.js";
import type { KitPackage } from "./support/packages.js";
import { kitPackages } from "./support/packages.js";
import { deniedReach, subpathOnlyModules } from "./support/reach.js";

const FIXTURES = join(ROOT, "__test__", "fixtures", "index-reach");

/** A dependency a main entry must not reach, and the sentence that says so with a chain to it. */
interface Violation {
	readonly dependency: string;
	readonly message: string;
}

/** Each optional peer and heavy dependency the main entry of `pkg` reaches. */
const violations = (pkg: KitPackage, root: string): ReadonlyArray<Violation> =>
	deniedReach(pkg, join(pkg.dir, "src", "index.ts")).map(({ dependency, kind, via }) => {
		const chain = via.map((file) => relative(root, file));
		// The module the index imports, which is the one to leave out of it.
		const module = chain[1] ?? chain[0];
		return {
			dependency,
			message: `${pkg.name} reaches ${kind} ${dependency} through ${module}: ${chain.join(" -> ")}`,
		};
	});

/**
 * The packages whose main entry reaches a denied dependency today, each with exactly the dependencies it reaches and
 * why. Never add one.
 */
const KNOWN: ReadonlyMap<string, { readonly dependencies: ReadonlyArray<string>; readonly reason: string }> = new Map([
	[
		"bundler",
		{
			dependencies: ["@resvg/resvg-js", "satori", "typescript"],
			reason:
				"src/dts/ compiles TypeScript; src/meta/og-satori.ts loads the two optional peers with import() when an image is drawn",
		},
	],
	[
		"cli",
		{
			dependencies: ["@resvg/resvg-js", "satori", "typescript"],
			reason: "src/commands/action/execute.ts reaches bundler's root through engine's build",
		},
	],
	[
		"plugin",
		{
			dependencies: ["effect"],
			reason:
				"src/index.ts re-exports schemastore's root for a schemastore.config.ts; effect is optional because it is built in",
		},
	],
]);

describe("the index-reach check", () => {
	const packages = kitPackages(FIXTURES);
	const fixtures = new Map(packages.map((pkg) => [pkg.name, pkg]));
	const fixture = (name: string): KitPackage => {
		const pkg = fixtures.get(name);
		assert.isDefined(pkg, `no fixture package ${name}`);
		return pkg;
	};
	const violationsOf = (name: string): ReadonlyArray<string> =>
		violations(fixture(name), FIXTURES).map(({ message }) => message);

	it("holds every fixture package", () => {
		assert.strictEqual(packages.length, 11);
		assert.strictEqual(packages.filter((pkg) => pkg.converted).length, 10);
	});

	it("accepts an index that leaves out the module reaching an optional peer, and lists that module", () => {
		assert.deepStrictEqual(violationsOf("@effected/conforming"), []);
		assert.deepStrictEqual(subpathOnlyModules(fixture("@effected/conforming")), ["Yaml"]);
	});

	it("accepts an optional peer imported for its types alone", () => {
		assert.deepStrictEqual(violationsOf("@effected/type-only"), []);
		assert.deepStrictEqual(subpathOnlyModules(fixture("@effected/type-only")), []);
	});

	it("names a module the index lists that imports an optional peer (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/direct"), [
			"@effected/direct reaches optional peer optional-engine through packages/direct/src/Yaml.ts: " +
				"packages/direct/src/index.ts -> packages/direct/src/Yaml.ts",
		]);
	});

	it("names an optional peer behind an intermediate module (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/through"), [
			"@effected/through reaches optional peer optional-engine through packages/through/src/Walk.ts: " +
				"packages/through/src/index.ts -> packages/through/src/Walk.ts -> packages/through/src/internal/load.ts",
		]);
		assert.deepStrictEqual(subpathOnlyModules(fixture("@effected/through")), ["Walk"]);
	});

	it("names a heavy dependency, in a package not yet converted (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/heavy"), [
			"@effected/heavy reaches heavy dependency typescript through packages/heavy/src/Compile.ts: " +
				"packages/heavy/src/index.ts -> packages/heavy/src/Compile.ts",
		]);
	});

	it("names an optional peer of a sibling kit package reached through its root (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/sibling"), [
			"@effected/sibling reaches optional peer optional-engine through packages/sibling/src/Walk.ts: " +
				"packages/sibling/src/index.ts -> packages/sibling/src/Walk.ts -> packages/direct/src/index.ts -> " +
				"packages/direct/src/Yaml.ts",
		]);
		assert.deepStrictEqual(subpathOnlyModules(fixture("@effected/sibling")), ["Walk"]);
	});

	it("names a sibling's optional peer that only a package off the import chain depends on (positive control)", () => {
		assert.deepStrictEqual(violationsOf("@effected/installed"), [
			"@effected/installed reaches optional peer optional-engine through packages/installed/src/Walk.ts: " +
				"packages/installed/src/index.ts -> packages/installed/src/Walk.ts -> packages/direct/src/index.ts -> " +
				"packages/direct/src/Yaml.ts",
		]);
		assert.deepStrictEqual(subpathOnlyModules(fixture("@effected/installed")), ["Walk"]);
	});

	it("accepts a sibling's optional peer a package earlier on the import chain depends on", () => {
		assert.deepStrictEqual(violationsOf("@effected/relayed"), []);
		assert.deepStrictEqual(subpathOnlyModules(fixture("@effected/relayed")), []);
	});

	it("accepts a sibling's optional peer the package itself requires as a peer", () => {
		assert.deepStrictEqual(violationsOf("@effected/declared"), []);
		assert.deepStrictEqual(subpathOnlyModules(fixture("@effected/declared")), []);
	});
});

describe("the kit's main entries", () => {
	const packages = kitPackages();
	const found = new Map(packages.map((pkg) => [relative(join(ROOT, "packages"), pkg.dir), violations(pkg, ROOT)]));

	it("are every package's", () => {
		assert.strictEqual(packages.length, workspace, "the listing must reach every package");
		console.log(`index-reach: ${found.size} of ${packages.length} main entries are held`);
	});

	it("reach no optional peer and no heavy dependency, but the known ones", () => {
		assert.deepStrictEqual(
			[...found].filter(([directory]) => !KNOWN.has(directory)).flatMap(([, all]) => all.map((each) => each.message)),
			[],
			"leave the module out of src/index.ts, to be imported by subpath",
		);
	});

	it("reach exactly the known violations, so none is added and a fixed one leaves the list", () => {
		for (const [directory, { dependencies }] of KNOWN) {
			const all = found.get(directory) ?? [];
			assert.deepStrictEqual(
				[...new Set(all.map((each) => each.dependency))].sort(),
				[...dependencies].sort(),
				all.map((each) => each.message).join("\n"),
			);
		}
	});
});
