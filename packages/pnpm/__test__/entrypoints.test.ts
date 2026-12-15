import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

interface Reach {
	/** Every module reached through relative specifiers. */
	readonly modules: ReadonlyArray<string>;
	/** Every package specifier those modules load. */
	readonly packages: ReadonlyArray<string>;
}

/**
 * Every module reachable from `entry` through relative specifiers, and the
 * package specifiers they load. Over source, a `.js` specifier maps to its
 * `.ts` file; over a build, it is the file.
 */
const reachedFrom = (entry: string, read?: (file: string) => string, source = true): Reach =>
	ModuleGraph.walk(entry, {
		...(source ? { extension: ".ts" as const } : {}),
		...(read === undefined ? {} : { read }),
	});

/**
 * Whether a walk reaches the catalog: a module of the settings entry, or any
 * `@effected/pnpm/<subpath>` self-import, which resolves outside the walk.
 */
const reachesCatalog = ({ modules, packages }: Reach, root: string): boolean =>
	modules.some(
		(file) =>
			file === join(root, "settings.ts") ||
			file === join(root, "settings.js") ||
			file.startsWith(`${join(root, "settings")}/`),
	) || packages.some((name) => name.startsWith("@effected/pnpm/"));

const BUILT = fileURLToPath(new URL("../dist/prod/npm/pkg/", import.meta.url));

describe("@effected/pnpm root entry", () => {
	it("exports the pnpm-only modules moved in from npm, workspaces and lockfiles", async () => {
		assert.deepStrictEqual(Object.keys(await import("../src/index.js")).sort(), [
			"Epic",
			"OverrideKey",
			"OverrideKeyError",
			"PartialReleaseAgeGate",
			"PeerDependencyRules",
			"PnpmEnvDocument",
			"PnpmExtension",
			"PnpmLockDocument",
			"PnpmMatcher",
			"PnpmNpmConfig",
			"PnpmPackageMap",
			"PnpmPackageMapError",
			"PnpmSettings",
			"PnpmSettingsError",
			"PnpmWorkspaceFile",
			"PnpmWorkspaceFileError",
			"ReleaseAgeGate",
			"VersioningConfig",
		]);
	});

	it("the root entry never reaches the settings catalog", () => {
		const reached = reachedFrom(join(SRC, "index.ts"));
		assert.isTrue(reached.modules.includes(join(SRC, "PnpmSettings.ts")), "the control: the root graph was walked");
		assert.isFalse(reachesCatalog(reached, SRC), [...reached.modules, ...reached.packages].join(", "));
	});

	it("the built root entry never reaches the settings catalog", () => {
		const reached = reachedFrom(join(BUILT, "index.js"), undefined, false);
		assert.isTrue(reached.modules.includes(join(BUILT, "PnpmSettings.js")), "the control: the built graph was walked");
		assert.isFalse(reachesCatalog(reached, BUILT), [...reached.modules, ...reached.packages].join(", "));
	});

	it("the ./settings entry reaches the catalog, in source and built", () => {
		// The positive controls: the same walks find the catalog where it ships.
		assert.isTrue(reachesCatalog(reachedFrom(join(SRC, "settings.ts")), SRC));
		assert.isTrue(reachesCatalog(reachedFrom(join(BUILT, "settings.js"), undefined, false), BUILT));
	});

	it("mutation control: a transitive import or a self-import is found, one in a comment is not", () => {
		const files: Record<string, string> = {
			"/pkg/src/index.ts": '// import "./settings/PnpmSettingsCatalog.js"\nexport { A } from "./a.js";',
			"/pkg/src/a.ts": 'export { B } from "./settings/PnpmSettingsCatalog.js";',
			"/pkg/src/settings/PnpmSettingsCatalog.ts": "export const B = 1;",
		};
		const read = ModuleGraph.files(files);
		assert.isTrue(reachesCatalog(reachedFrom("/pkg/src/index.ts", read), "/pkg/src"));
		files["/pkg/src/a.ts"] = 'export { B } from "@effected/pnpm/settings";';
		assert.isTrue(reachesCatalog(reachedFrom("/pkg/src/index.ts", read), "/pkg/src"));
		files["/pkg/src/a.ts"] = 'export { B } from "@effected/pnpm";';
		assert.isFalse(reachesCatalog(reachedFrom("/pkg/src/index.ts", read), "/pkg/src"));
	});
});
