import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import {
	PACKED_INSTALL_E2E,
	READS_OTHER_BUILDS,
	READS_OWN_BUILD,
	buildFilters,
	buildsReadBy,
	selectionOf,
} from "../lib/scripts/test-builds.js";

/**
 * Which packages a test tier builds before it runs (#1415).
 *
 * @remarks
 * Workspace links resolve to source, so most tests need nothing built. The list here was measured, not reasoned:
 * with every `dist/prod` removed and the pre-test build off, the fast tier failed in exactly these packages, and
 * with only these built it, the hostile tier and the full tier pass. The slow tier's packed-install e2e packs the
 * plugin with everything it depends on, so it alone needs that whole closure.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const workspaceNames = new Set(
	readdirSync(join(ROOT, "packages")).flatMap((dir) => {
		try {
			return [(JSON.parse(readFileSync(join(ROOT, "packages", dir, "package.json"), "utf8")) as { name: string }).name];
		} catch {
			return [];
		}
	}),
);

describe("the packages a test tier builds", () => {
	const everyRead = [...new Set([...READS_OWN_BUILD, ...Object.values(READS_OTHER_BUILDS).flat()])];

	it("names only workspace packages, each once", () => {
		assert.isAbove(READS_OWN_BUILD.length, 0);
		assert.strictEqual(new Set(READS_OWN_BUILD).size, READS_OWN_BUILD.length);
		for (const name of READS_OWN_BUILD) assert.isTrue(workspaceNames.has(name), `${name} is not a workspace package`);
		for (const [project, reads] of Object.entries(READS_OTHER_BUILDS)) {
			assert.isTrue(workspaceNames.has(project), `${project} is not a workspace package`);
			assert.strictEqual(new Set(reads).size, reads.length, project);
			for (const name of reads) assert.isTrue(workspaceNames.has(name), `${name} is not a workspace package`);
		}
	});

	it("builds the listed packages alone for the fast, hostile and full tiers", () => {
		const expected = everyRead.map((name) => `--filter=${name}`);
		for (const tier of ["fast", "hostile", "full"] as const) {
			assert.deepStrictEqual(buildFilters(tier), expected, tier);
		}
		// No dependency closure: a `...` filter is what made the fast tier build 41 packages.
		assert.isFalse(buildFilters("fast").some((filter) => filter.includes("...")));
	});

	it("adds the plugin's whole closure for the slow tier, and for a run with no tier, which includes it", () => {
		for (const tier of ["slow", undefined] as const) {
			const filters = buildFilters(tier);
			assert.include(filters, "--filter=@effected/plugin...");
			for (const name of everyRead) assert.include(filters, `--filter=${name}`);
		}
	});

	// The published agent plugin's build rewrites the committed plugin/builds trees; a test run must never do that.
	it("never builds the agent plugin", () => {
		for (const tier of ["fast", "slow", "hostile", "full", undefined] as const) {
			assert.isFalse(buildFilters(tier).some((filter) => filter.includes("ai-plugins")));
		}
	});

	it("never builds the agent plugin for a selection either", () => {
		// The tracking package is no packages/ directory, so it is named here: selecting it must still build nothing of it.
		const selection = { projects: [...workspaceNames, "@effected/ai-plugins"], packedInstall: true };
		for (const tier of ["fast", "slow", "hostile", "full", undefined] as const) {
			assert.isFalse(buildFilters(tier, selection).some((filter) => filter.includes("ai-plugins")));
		}
	});
});

describe("the packages a selected run builds (#1487)", () => {
	const root = "/repo";
	const names: Readonly<Record<string, string>> = {
		"/repo/packages/git": "@effected/git",
		"/repo/packages/semver": "@effected/semver",
		"/repo/packages/plugin": "@effected/plugin",
		"/repo/packages/engine": "@effected/engine",
	};
	const nameOf = (dir: string): string | undefined => names[dir];

	it("selects the project of each file under packages/, once, and nothing for a root test", () => {
		const selection = selectionOf(
			[
				"/repo/packages/git/__test__/Git.test.ts",
				"/repo/packages/git/__test__/deep/a.test.ts",
				"/repo/packages/semver/__test__/Range.test.ts",
				"/repo/__test__/test-tiers.test.ts",
			],
			root,
			nameOf,
		);
		assert.deepStrictEqual(selection, { projects: ["@effected/git", "@effected/semver"], packedInstall: false });
	});

	it("marks the packed-install e2e when it is selected", () => {
		assert.isTrue(selectionOf([join(root, PACKED_INSTALL_E2E)], root, nameOf).packedInstall);
	});

	it("builds only what the selected projects read, so a listed sibling outside the run is never built", () => {
		const filters = buildFilters(undefined, { projects: ["@effected/git", "@effected/semver"], packedInstall: false });
		assert.deepStrictEqual(filters, ["--filter=@effected/git"]);
	});

	it("builds nothing for a selection that reads no build, in every tier", () => {
		for (const tier of ["fast", "slow", "hostile", "full", undefined] as const) {
			assert.deepStrictEqual(buildFilters(tier, { projects: ["@effected/semver"], packedInstall: false }), [], tier);
			assert.deepStrictEqual(buildFilters(tier, { projects: [], packedInstall: false }), [], tier);
		}
	});

	it("builds another package's output for the project that reads it, and not for that package's own run", () => {
		assert.deepStrictEqual(buildsReadBy("@effected/plugin"), ["@effected/plugin", "@effected/engine"]);
		assert.deepStrictEqual(buildsReadBy("@effected/engine"), []);
		assert.deepStrictEqual(buildFilters("fast", { projects: ["@effected/engine"], packedInstall: false }), []);
	});

	it("adds the packed-install closure only when the packed-install e2e is selected", () => {
		const plugin = { projects: ["@effected/plugin"], packedInstall: false };
		assert.notInclude(buildFilters(undefined, plugin), "--filter=@effected/plugin...");
		assert.include(buildFilters("slow", { ...plugin, packedInstall: true }), "--filter=@effected/plugin...");
	});
});
