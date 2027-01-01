/**
 * A converted package's special entries, `./node`, `./bun` and `./testing`, each list one folder of `src/`, and what
 * sits behind them is reached through them alone.
 *
 * @remarks
 * The rules are {@link specialEntryProblems}'s. The fixtures under `__test__/fixtures/special-entries/` hold the gate to
 * what it must reject: each breaks one rule and no other.
 */
import { join } from "node:path";
import { assert, describe, it } from "vitest";
import { ROOT } from "./support/package-counts.js";
import { kitPackages } from "./support/packages.js";
import { KEPT_ENTRIES, specialEntryProblems, staleKeptEntries } from "./support/special-entries.js";

const FIXTURES = join(ROOT, "__test__", "fixtures", "special-entries");

describe("the special-entry check", () => {
	const fixtures = new Map(kitPackages(FIXTURES).map((pkg) => [pkg.name, pkg]));
	const fixture = (name: string) => {
		const pkg = fixtures.get(name);
		assert.isDefined(pkg, `no fixture package ${name}`);
		return pkg;
	};
	const problemsOf = (name: string): ReadonlyArray<string> => {
		const pkg = fixture(name);
		assert.isTrue(pkg.converted, `${name} must count as converted`);
		return specialEntryProblems(pkg);
	};

	it("a package with all three entries passes", () => {
		assert.deepStrictEqual(problemsOf("conforming"), []);
	});

	it("an unconverted package is not read", () => {
		const pkg = fixture("unconverted");
		assert.isFalse(pkg.converted);
		assert.deepStrictEqual(specialEntryProblems(pkg), []);
	});

	it("names an entry that points at another file (positive control)", () => {
		assert.deepStrictEqual(problemsOf("wrong-target"), ['wrong-target: "./testing" must be "./src/testing.ts"']);
	});

	it("names the line of an entry that is no namespace export (positive control)", () => {
		assert.deepStrictEqual(problemsOf("other-line"), [
			'other-line: src/testing.ts line 3 is not an "export * as" line',
		]);
	});

	it("names a module the entry leaves out (positive control)", () => {
		assert.deepStrictEqual(problemsOf("unlisted"), [
			"unlisted: src/node.ts does not list Http2",
			"unlisted: src/node.ts does not list NodeWalk",
			"unlisted: src/node.ts does not list View",
		]);
	});

	it("names a listed module that has no file (positive control)", () => {
		assert.deepStrictEqual(problemsOf("missing-file"), ["missing-file: src/node.ts lists NodeWalk, which has no file"]);
	});

	it("names a node module with the name of a main module (positive control)", () => {
		assert.deepStrictEqual(problemsOf("main-name-node"), [
			"main-name-node: src/node/Git.ts has the name of a main module; give it the Node prefix",
		]);
	});

	it("names a bun module with the name of a main module (positive control)", () => {
		assert.deepStrictEqual(problemsOf("main-name-bun"), [
			"main-name-bun: src/bun/Git.ts has the name of a main module; give it the Bun prefix",
		]);
	});

	it("names a node module bun has no twin of (positive control)", () => {
		assert.deepStrictEqual(problemsOf("no-twin"), ["no-twin: ./bun has no twin of NodeWalk"]);
	});

	it("names what an entry's folder holds beside its modules and internal/ (positive control)", () => {
		assert.deepStrictEqual(problemsOf("folder-names"), [
			"folder-names: src/node/Node.Extra.ts is no module file; name it in PascalCase with a .ts or .tsx extension, or move it to src/node/internal/",
			"folder-names: src/node/NodeWalk.mts is no module file; name it in PascalCase with a .ts or .tsx extension, or move it to src/node/internal/",
			"folder-names: src/node/git.ts is no module file; name it in PascalCase with a .ts or .tsx extension, or move it to src/node/internal/",
			"folder-names: src/node/sub/ is a folder; src/node/ holds its modules and internal/ alone",
		]);
	});

	it("names a main module that imports from behind an entry (positive control)", () => {
		assert.deepStrictEqual(problemsOf("main-reach"), [
			"main-reach: src/Git.ts imports ./node/NodeGit.js, which is behind a special entry",
		]);
	});

	it("names a main module that imports from behind ./bun (positive control)", () => {
		assert.deepStrictEqual(problemsOf("bun-reach"), [
			"bun-reach: src/Git.ts imports ./bun/BunGit.js, which is behind a special entry",
		]);
	});

	it("names a helper folder that imports from behind an entry (positive control)", () => {
		assert.deepStrictEqual(problemsOf("helper-reach"), [
			"helper-reach: src/shared/all.ts imports ../testing/Fake.js, which is behind a special entry",
		]);
	});

	it("names a reach into an entry's folder or file the manifest has no key for (positive control)", () => {
		assert.deepStrictEqual(problemsOf("no-key"), [
			"no-key: src/Git.ts imports ./testing/Fake.js, which is behind a special entry",
			"no-key: src/Git.ts imports ./node.js, which is behind a special entry",
		]);
	});

	it("names an import of an entry through the package's own name (positive control)", () => {
		assert.deepStrictEqual(problemsOf("@effected/own-name"), [
			"@effected/own-name: src/Git.ts imports @effected/own-name/testing, which is behind a special entry",
		]);
	});

	it("names an internal module that loads from behind an entry (positive control)", () => {
		assert.deepStrictEqual(problemsOf("internal-reach"), [
			"internal-reach: src/internal/deep/load.ts imports ../../testing/TestGit.js, which is behind a special entry",
		]);
	});

	it("names a main module that imports an entry file (positive control)", () => {
		assert.deepStrictEqual(problemsOf("main-entry-reach"), [
			"main-entry-reach: src/Git.ts imports ./node.js, which is behind a special entry",
		]);
	});

	it("names an internal module that imports an entry file (positive control)", () => {
		assert.deepStrictEqual(problemsOf("internal-entry-reach"), [
			"internal-entry-reach: src/internal/load.ts imports ../testing.js, which is behind a special entry",
		]);
	});

	it("names another key that publishes a file behind ./testing (positive control)", () => {
		assert.deepStrictEqual(problemsOf("other-key-testing"), [
			'other-key-testing: "./doubles" publishes a file behind ./testing',
		]);
	});

	it("names another key that publishes a file behind ./node (positive control)", () => {
		assert.deepStrictEqual(problemsOf("other-key-node"), ['other-key-node: "./x" publishes a file behind ./node']);
	});

	it("names another key that publishes an entry's own file (positive control)", () => {
		assert.deepStrictEqual(problemsOf("other-key-entry-file"), [
			'other-key-entry-file: "./doubles" publishes the file of ./testing; only that key may',
		]);
	});

	it("an entry's own key is not another key", () => {
		assert.deepStrictEqual(problemsOf("node-key-alone"), []);
	});

	it("names a node- or bun-prefixed key no exception names (positive control)", () => {
		assert.deepStrictEqual(problemsOf("prefixed-key"), [
			'prefixed-key: "./node-sync" is an entry beside ./node; put its modules behind ./node',
			'prefixed-key: "./node-bounded" is an entry beside ./node; put its modules behind ./node',
			'prefixed-key: "./bun-sync" is an entry beside ./bun; put its modules behind ./bun',
		]);
	});

	it("an exception covers its own package's key alone", () => {
		assert.deepStrictEqual(
			specialEntryProblems(fixture("prefixed-key"), {
				"prefixed-key": { "./node-sync": "a reason" },
				other: { "./node-bounded": "a reason" },
			}),
			[
				'prefixed-key: "./node-bounded" is an entry beside ./node; put its modules behind ./node',
				'prefixed-key: "./bun-sync" is an entry beside ./bun; put its modules behind ./bun',
			],
		);
	});

	it("names an exception that no converted package uses (positive control)", () => {
		assert.deepStrictEqual(
			staleKeptEntries([...fixtures.values()], {
				"prefixed-key": { "./node-sync": "used", "./node-gone": "no such key", "./node-closed": "a closed key" },
				unconverted: { "./node-sync": "not converted" },
				absent: { "./node-sync": "no such package" },
			}),
			["prefixed-key ./node-gone", "prefixed-key ./node-closed", "unconverted ./node-sync", "absent ./node-sync"],
		);
	});
});

describe("the kit's converted packages", () => {
	it("hold their special entries to their folders and their names", () => {
		assert.deepStrictEqual(
			kitPackages().flatMap((pkg) => specialEntryProblems(pkg)),
			[],
		);
	});

	it("keep one prefixed entry, commands' ./node-bounded, and still use it", () => {
		assert.deepStrictEqual(
			Object.entries(KEPT_ENTRIES).map(([name, keys]) => [name, Object.keys(keys)]),
			[["@effected/commands", ["./node-bounded"]]],
		);
		assert.deepStrictEqual(staleKeptEntries(kitPackages()), []);
	});
});
