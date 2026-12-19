// The shapes pnpm 12 corrected relative to the older descriptors, each held to
// what pnpm 12.30.1's config crate deserializes. Every check decodes a value
// pnpm accepts AND one it refuses, so a schema that accepted everything fails.

import { assert, describe, it } from "@effect/vitest";
import { Equal, Option, Schema } from "effect";
import { PeerDependencyRules, VersioningConfig } from "../../src/index.js";
import type { PnpmSettingName } from "../../src/settings.js";
import { PnpmSettingsCatalog } from "../../src/settings.js";
import inventory from "../fixtures/pnpm-12-settings.json" with { type: "json" };

const accepts = (schema: Schema.Codec<unknown, unknown>, value: unknown): boolean =>
	Schema.decodeUnknownResult(schema)(value)._tag === "Success";

describe("the pnpm 12 shapes", () => {
	it("nodeLinker accepts a linker name and a linker object tagged by type", () => {
		const { schema } = PnpmSettingsCatalog.entries.nodeLinker;
		for (const value of [
			"isolated",
			"hoisted",
			"pnp",
			"loaded",
			{ type: "isolated" },
			{ type: "isolated", hoist: false },
			{ type: "isolated", hoist: null },
			{ type: "isolated", hoist: { public: [], private: ["*"] } },
			{ type: "hoisted", hoistingLimits: "workspaces" },
			{ type: "pnp" },
			{ type: "loaded" },
			{ type: "loaded", excluded: ["vitest"] },
		])
			assert.isTrue(accepts(schema, value), JSON.stringify(value));
		for (const value of [
			"flat",
			{ type: "flat" },
			{ hoist: true },
			{ type: "loaded", extra: true },
			// Options belong to one linker: pnpm rejects an option its linker does not take.
			{ type: "hoisted", hoist: true },
			{ type: "isolated", excluded: [] },
			{ type: "isolated", hoist: { public: [], shamefully: true } },
			{ type: "hoisted", hoistingLimits: "everything" },
		])
			assert.isFalse(accepts(schema, value), JSON.stringify(value));
	});

	it("catalog accepts the map and the entries section, and refuses a package beside the section", () => {
		const { schema } = PnpmSettingsCatalog.entries.catalog;
		for (const value of [
			{ react: "^18.2.0" },
			// Without a nested map, `entries` and `unused` are packages.
			{ entries: "^1.0.0", unused: "^2.0.0" },
			{ entries: {} },
			{ entries: { react: "^18.2.0" }, mode: "prefer", defaultSaveTarget: "tools", unused: "prune" },
		])
			assert.isTrue(accepts(schema, value), JSON.stringify(value));
		for (const value of [
			{ entries: { react: "^18.2.0" }, vue: "^3.0.0" },
			{ entries: {}, mode: "loose" },
			{ entries: {}, unused: "warn" },
			{ react: 18 },
		])
			assert.isFalse(accepts(schema, value), JSON.stringify(value));
	});

	it("patchedDependencies accepts the map and the rules section, as pnpm tells them apart", () => {
		const { schema } = PnpmSettingsCatalog.entries.patchedDependencies;
		for (const value of [
			{ "is-odd": "p.patch" },
			{ "is-odd": { path: "p.patch", unused: "warn", fixes: ["GHSA-aaaa-bbbb-cccc"] } },
			{ rules: { "is-odd": "p.patch" }, unused: "ignore" },
			{ rules: { "is-odd": { path: "p.patch" } } },
			// Packages named for the section's keys.
			{ rules: "p.patch", unused: "q.patch" },
		])
			assert.isTrue(accepts(schema, value), JSON.stringify(value));
		for (const value of [
			{ unused: "warn" },
			{ rules: { "is-odd": "p.patch" }, "is-even": "q.patch" },
			{ rules: { "is-odd": "p.patch" }, unused: "never" },
			{ "is-odd": { unused: "warn" } },
			{ "is-odd": { path: "p.patch", extra: true } },
		])
			assert.isFalse(accepts(schema, value), JSON.stringify(value));
	});

	it("ghReleaseTools takes aqua's field names and refuses any other", () => {
		const { schema } = PnpmSettingsCatalog.entries.ghReleaseTools;
		const tool = { asset: "w-{{.OS}}", append_ext: false, files: [{ name: "w" }], overrides: [{ goos: "windows" }] };
		assert.isTrue(accepts(schema, { "acme/widget": tool }));
		assert.isFalse(accepts(schema, { "acme/widget": { appendExt: false } }));
		assert.isFalse(accepts(schema, { "acme/widget": { overrides: [{ goos: "plan9" }] } }));
	});

	it("the pnpm 12.26 to 12.30 keys of older sections are read", () => {
		const { sideEffectsCache, skills, versioning, hoistingLimits } = PnpmSettingsCatalog.entries;
		assert.isTrue(accepts(sideEffectsCache.schema, { key: { env: ["CC"], excludeNodeVersion: true } }));
		assert.isFalse(accepts(sideEffectsCache.schema, { key: { nope: 1 } }));
		assert.isFalse(accepts(skills.schema, { gitignore: "perhaps" }));
		assert.deepStrictEqual(
			Schema.decodeUnknownSync(versioning.schema)({ publishedPrivatePackages: ["a"] }).publishedPrivatePackages,
			["a"],
		);
		for (const limit of ["none", "projects", "workspaces", "dependencies"])
			assert.isTrue(accepts(hoistingLimits.schema, limit), limit);
	});

	it("overrides accepts the map and the rules section, its keys OverrideKey selectors either way", () => {
		const { schema } = PnpmSettingsCatalog.entries.overrides;
		for (const value of [
			{ rules: "1.0.0", unused: "2.0.0" },
			{ rules: {} },
			{ rules: { foo: "1.0.0", "bar@^1>baz": "-" }, unused: "ignore" },
		])
			assert.isTrue(accepts(schema, value), JSON.stringify(value));
		for (const value of [
			{ rules: { foo: "1.0.0" }, bar: "2.0.0" },
			{ rules: {}, unused: "prune" },
			{ rules: { "a>b>c": "1.0.0" } },
		])
			assert.isFalse(accepts(schema, value), JSON.stringify(value));
	});

	it("permissions accepts the map and the rules section, as pnpm tells them apart", () => {
		const { schema } = PnpmSettingsCatalog.entries.permissions;
		for (const value of [
			{ esbuild: { build: true }, "@scope/tool": { skills: ["lint"] } },
			{ rules: { esbuild: { build: true } }, unused: "warn" },
			{ rules: {} },
			// An empty `rules` beside a package is a package named `rules`.
			{ rules: {}, esbuild: { build: false } },
		])
			assert.isTrue(accepts(schema, value), JSON.stringify(value));
		for (const value of [
			{ rules: { esbuild: { build: true } }, sharp: { build: true } },
			{ unused: "warn", esbuild: { build: true } },
			{ rules: {}, unused: "prune" },
		])
			assert.isFalse(accepts(schema, value), JSON.stringify(value));
	});

	it("editor is tri-state, and no workspace file may set it", () => {
		const { locations, schema } = PnpmSettingsCatalog.entries.editor;
		assert.isTrue(accepts(schema, "code --wait"));
		assert.sameMembers([...locations], ["global", "env"]);
		assert.isFalse(PnpmSettingsCatalog.isWorkspaceFileSetting("editor"));
	});

	it("lockfile accepts a boolean and its object form", () => {
		const { schema } = PnpmSettingsCatalog.entries.lockfile;
		for (const value of [true, false, {}, { format: "v13", includeResolutionSettings: true, integrityTarget: "tar" }])
			assert.isTrue(accepts(schema, value), JSON.stringify(value));
		for (const value of ["yes-please", { format: "v10" }, { integrityTarget: "sha" }, { frmat: "v9" }])
			assert.isFalse(accepts(schema, value), JSON.stringify(value));
	});

	it("sideEffectsCache accepts a boolean and its object form", () => {
		const { schema } = PnpmSettingsCatalog.entries.sideEffectsCache;
		for (const value of [true, { read: true, write: false }, { exclude: ["esbuild"] }])
			assert.isTrue(accepts(schema, value), JSON.stringify(value));
		for (const value of [{ read: "sometimes" }, { exclude: "esbuild" }, 3])
			assert.isFalse(accepts(schema, value), JSON.stringify(value));
	});

	it("auditConfig is { ignoreGhsas }, open to other keys as pnpm's struct is", () => {
		const { schema } = PnpmSettingsCatalog.entries.auditConfig;
		assert.isTrue(accepts(schema, { ignoreGhsas: ["GHSA-xxxx-yyyy-zzzz"] }));
		assert.isTrue(accepts(schema, { ignoreGhsas: ["GHSA-xxxx-yyyy-zzzz"], ignoreCves: ["CVE-2026-1"] }));
		assert.isTrue(accepts(schema, {}));
		assert.isFalse(accepts(schema, { ignoreGhsas: "GHSA-x" }));
	});

	it("the unsigned and signed integer codecs follow pnpm 12 on -0", () => {
		assert.isFalse(accepts(PnpmSettingsCatalog.entries.fetchRetries.schema, -0));
		assert.isTrue(accepts(PnpmSettingsCatalog.entries.fetchRetries.schema, 0));
		assert.isTrue(accepts(PnpmSettingsCatalog.entries.fetchRetries.schema, "7"));
		assert.deepStrictEqual(Schema.decodeUnknownSync(PnpmSettingsCatalog.entries.childConcurrency.schema)(-0), 0);
		assert.isTrue(Object.is(Schema.decodeUnknownSync(PnpmSettingsCatalog.entries.childConcurrency.schema)(-0), 0));
	});

	it("updateConfig carries every key pnpm reads", () => {
		const { schema } = PnpmSettingsCatalog.entries.updateConfig;
		const full = {
			ignoreDependencies: ["a"],
			changeset: true,
			githubActions: false,
			githubActionsServer: "https://ghe.example",
		};
		assert.deepStrictEqual(Schema.decodeUnknownSync(schema)(full), full);
		assert.isFalse(accepts(schema, { changeset: "yes-please" }));
	});

	it("every tri-state setting accepts null and its value, and still refuses a wrong type", () => {
		const triStates = inventory.settings.filter((entry) => entry.triState === true).map((entry) => entry.name);
		assert.sameMembers(triStates, ["editor", "hoistPattern", "nodeOptions", "publicHoistPattern", "scriptShell"]);
		for (const name of triStates) {
			const { schema } = PnpmSettingsCatalog.entries[name as PnpmSettingName] as {
				readonly schema: Schema.Codec<unknown, unknown>;
			};
			assert.isTrue(accepts(schema, null), name);
			assert.isFalse(accepts(schema, 42), name);
		}
		assert.isTrue(accepts(PnpmSettingsCatalog.entries.hoistPattern.schema, ["*eslint*"]));
		assert.isTrue(accepts(PnpmSettingsCatalog.entries.scriptShell.schema, "/bin/bash"));
		// The control: a setting that is not tri-state refuses null.
		assert.isFalse(accepts(PnpmSettingsCatalog.entries.hoist.schema, null));
	});

	it("none of the seven phantom settings exist", () => {
		for (const name of [
			"allowNonAppliedPatches",
			"ignoreDepScripts",
			"ignorePatchFailures",
			"managePackageManagerVersions",
			"packageManagerStrict",
			"packageManagerStrictVersion",
			"useNodeVersion",
		])
			assert.notProperty(PnpmSettingsCatalog.entries, name);
	});

	it("the five build settings pnpm 12 never applies are absent", () => {
		assert.sameMembers(inventory.inert, [
			"executionEnv",
			"ignoredBuiltDependencies",
			"neverBuiltDependencies",
			"onlyBuiltDependencies",
			"onlyBuiltDependenciesFile",
		]);
		for (const name of inventory.inert) assert.notProperty(PnpmSettingsCatalog.entries, name);
		// The control: the setting that replaced them is offered.
		assert.property(PnpmSettingsCatalog.entries, "allowBuilds");
	});

	it("versioning and peerDependencyRules are the package's own schemas", () => {
		const versioning = Schema.decodeUnknownSync(PnpmSettingsCatalog.entries.versioning.schema)({
			fixed: [["a", "b"]],
			includePrivatePackages: false,
		});
		assert.instanceOf(versioning, VersioningConfig);
		assert.strictEqual(versioning.includePrivatePackages, false);
		assert.isFalse(accepts(PnpmSettingsCatalog.entries.versioning.schema, { includePrivatePackages: "no" }));
		const rules = Schema.decodeUnknownSync(PnpmSettingsCatalog.entries.peerDependencyRules.schema)({
			ignoreMissing: ["react"],
		});
		assert.instanceOf(rules, PeerDependencyRules);
	});

	it("overrides keys are OverrideKey selectors", () => {
		const { schema } = PnpmSettingsCatalog.entries.overrides;
		assert.isTrue(accepts(schema, { foo: "1.0.0", "bar@^1>baz": "-", "@scope/qux": "$qux" }));
		assert.isFalse(accepts(schema, { "a>b>c": "1.0.0" }));
		assert.isFalse(accepts(schema, { foo: 1 }));
	});

	it("documented scalar defaults agree with pnpm's docs", () => {
		// A docs default of exactly **true**, **false** or a bare number (optionally with a parenthetical gloss) is a fact the catalog must repeat.
		let checked = 0;
		const mismatches: string[] = [];
		for (const entry of inventory.settings) {
			const match = entry.docsDefault?.match(/^\*\*(true|false|\d+)(?: \(.*\))?\*\*$/);
			if (match?.[1] === undefined) continue;
			const setting = PnpmSettingsCatalog.entries[entry.name as PnpmSettingName];
			const expected = match[1] === "true" ? true : match[1] === "false" ? false : Number(match[1]);
			if (entry.name === "update") continue; // documents `update.changeset`'s default under the section heading
			if (!Equal.equals(setting.default, Option.some(expected))) mismatches.push(`${entry.name}: ${entry.docsDefault}`);
			checked++;
		}
		assert.deepStrictEqual(mismatches, []);
		assert.isAbove(checked, 60);
	});

	it("every kind is one of the descriptor kinds", () => {
		const kinds = new Set([
			"boolean",
			"number",
			"string",
			"enum",
			"union",
			"stringArray",
			"stringRecord",
			"booleanRecord",
			"unknownRecord",
			"stringArrayRecord",
			"stringRecordRecord",
			"object",
		]);
		for (const setting of Object.values(PnpmSettingsCatalog.entries))
			assert.isTrue(kinds.has(setting.kind), `${setting.name}: ${setting.kind}`);
	});

	it("catalogs is a record of string records, and says so in its kind", () => {
		const { kind, schema } = PnpmSettingsCatalog.entries.catalogs;
		assert.strictEqual(kind, "stringRecordRecord");
		assert.isTrue(accepts(schema, { react17: { react: "^17.0.2" }, next: {} }));
		for (const value of [{ react17: { react: 17 } }, { react17: "^17.0.2" }, ["react"]])
			assert.isFalse(accepts(schema, value), JSON.stringify(value));
	});
});
