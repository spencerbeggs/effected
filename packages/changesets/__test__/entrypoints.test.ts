import { fileURLToPath } from "node:url";
import { assert, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";
import * as Changesets from "../src/index.js";

it("the root exports exactly the public surface", () => {
	assert.deepStrictEqual(Object.keys(Changesets).sort(), [
		"AmbiguousPackageError",
		"BreakingFloor",
		"BumpType",
		"Changelog",
		"ChangelogError",
		"ChangesetConfig",
		"ChangesetConfigError",
		"ChangesetFile",
		"ChangesetMetadata",
		"ChangesetMove",
		"ChangesetParseError",
		"ChangesetRenderError",
		"ComprehensiveRelease",
		"EpicOutOfBand",
		"FixedOutOfStep",
		"FloorCause",
		"Ledger",
		"LedgerEntry",
		"LedgerError",
		"ManifestEdit",
		"MissingPackageError",
		"ModCompWithPackage",
		"NewChangeset",
		"NewChangesetWithCommit",
		"PackageJSON",
		"ParsedChangeset",
		"PendingChangeset",
		"PendingChangesets",
		"PlannedRelease",
		"PreState",
		"RangeEdit",
		"RegistryVersions",
		"ReleaseCause",
		"ReleaseContext",
		"ReleaseEdits",
		"ReleaseManager",
		"ReleasePlan",
		"ReleaseType",
		"SnapshotPreModeError",
		"SnapshotTemplateError",
		"UnknownPackageError",
		"VersionType",
		"VersioningCheck",
		"VersioningError",
	]);
});

it("the lint entry exports exactly ChangesetLint", async () => {
	const Lint = await import("../src/lint.js");
	assert.deepStrictEqual(Object.keys(Lint), ["ChangesetLint"]);
});

it("the root never reaches the optional markdown peers", () => {
	// Walk the root's relative imports: a consumer of the planner alone does not
	// install @effected/markdown or @effected/markdown-lint.
	const walk = (entry: string) =>
		ModuleGraph.walk(fileURLToPath(new URL(entry, import.meta.url)), { extension: ".ts" });
	const root = walk("../src/index.ts");
	assert.isAbove(root.modules.length, 5);
	assert.include(root.packages, "@effected/semver/Range");
	assert.isFalse(root.packages.some((specifier) => specifier.startsWith("@effected/markdown")));
	assert.include(walk("../src/lint.ts").packages, "@effected/markdown-lint");
});
