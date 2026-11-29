// The fields a consumer renders: `summary`, `anchor`, and the workspace-file set
// derived from `locations`. Each rule is checked against the inputs that broke it
// first, so a checker that accepts everything fails here before it passes the catalog.

import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import type { PnpmSetting } from "../../src/settings.js";
import { PnpmSettingsCatalog } from "../../src/settings.js";

const entries: ReadonlyArray<PnpmSetting<unknown>> = Object.values(PnpmSettingsCatalog.entries);

/** The longest summary the catalog promises. */
const SUMMARY_MAX = 120;

/** What makes a summary unfit for a plain-text table, or `undefined` when it is fit. */
const summaryFault = (summary: string): string | undefined => {
	if (summary.length > SUMMARY_MAX) return `longer than ${SUMMARY_MAX}`;
	if (!/^[A-Z@]/.test(summary)) return "does not open with a capital";
	if (!summary.endsWith(".") || summary.endsWith("..")) return "does not end with one period";
	if (/[`<>*[\]]/.test(summary)) return "carries markdown";
	if (/(^|[\s(])_|_($|[\s).,;:])/.test(summary)) return "carries underscore emphasis";
	if (/\be\.g\b|\bi\.e\b|the following/i.test(summary)) return "leans on text it does not carry";
	if (/[.!?]\s/.test(summary)) return "more than one sentence";
	return undefined;
};

describe("summary", () => {
	it("the checker refuses what the descriptions got wrong", () => {
		for (const bad of [
			"When `resolutionMode` is set to `time-based`, dependencies will be resolved the following way.",
			"If set to `true`, all build scripts (e.g.",
			"Controls the way packages are imported (see the [nodeLinker] setting).",
			"Scripts required by `pnpm -r run <script name>`.",
			"Runs scripts. Then it stops.",
			"Runs scripts _quietly_.",
			"Runs scripts",
			`${"X".repeat(SUMMARY_MAX)}.`,
		])
			assert.isDefined(summaryFault(bad), bad);
		// The control: a fit summary, including a path with underscores, passes.
		assert.isUndefined(summaryFault("Hoists dependencies into the hidden node_modules/.pnpm/node_modules directory."));
	});

	it("every entry carries a plain-text one-sentence summary", () => {
		const faults = entries.flatMap((setting) => {
			const fault = summaryFault(setting.summary);
			return fault === undefined ? [] : [`${setting.name}: ${fault}: ${setting.summary}`];
		});
		assert.deepStrictEqual(faults, []);
		assert.isAbove(entries.length, 200);
	});

	it("no summary repeats another", () => {
		const seen = new Map<string, string>();
		for (const setting of entries) {
			assert.isUndefined(seen.get(setting.summary), `${setting.name} repeats ${seen.get(setting.summary)}`);
			seen.set(setting.summary, setting.name);
		}
	});
});

describe("anchor", () => {
	it("a present anchor is a docs page and a heading id, never empty", () => {
		for (const setting of entries) {
			if (Option.isNone(setting.anchor)) continue;
			assert.match(setting.anchor.value, /^[a-z][a-z0-9/-]*#[a-z0-9_-]+$/, setting.name);
		}
	});

	it("only settings no pnpm docs heading names have no anchor", () => {
		const absent = entries.filter((setting) => Option.isNone(setting.anchor)).map((setting) => setting.name);
		// Deprecated or alternative spellings, documented only under the name they alias.
		const aliases = [
			"auditConfig",
			"auditLevel",
			"cleanupUnusedCatalogs",
			"maxSockets",
			"noproxy",
			"packageLock",
			"proxy",
			"remoteSideEffectsCache",
			"updateConfig",
		];
		// Documented only as a command-line flag or in body text, never under a heading of their own.
		const flagsOnly = [
			"aggregateOutput",
			"bail",
			"changedFilesIgnorePattern",
			"configDependencies",
			"editor",
			"gitChecks",
			"gitTagVersion",
			"ignoreWorkspace",
			"mergeGitBranchLockfiles",
			"offline",
			"patchesDir",
			"pending",
			"preferOffline",
			"registry",
			"reporterHidePrefix",
			"reverse",
			"saveCatalogName",
			"savePeer",
			"scope",
			"skipManifestObfuscation",
			"sort",
			"stream",
			"tagVersionPrefix",
			"testPattern",
		];
		assert.sameMembers(absent, [...aliases, ...flagsOnly]);
	});

	it("settings documented beside their feature point at that page", () => {
		const anchor = (name: keyof typeof PnpmSettingsCatalog.entries) =>
			Option.getOrUndefined(PnpmSettingsCatalog.entries[name].anchor);
		assert.strictEqual(anchor("linkWorkspacePackages"), "workspaces#linkworkspacepackages");
		assert.strictEqual(anchor("packages"), "settings#packages");
		assert.strictEqual(anchor("_auth"), "npmrc#_auth");
		assert.strictEqual(anchor("initAuthorEmail"), "cli/init#initauthorname-initauthoremail-initauthorurl");
		assert.strictEqual(anchor("fetchRetries"), "settings/network#fetchretries");
	});
});

describe("workspaceFileSettings", () => {
	it("is exactly the entries pnpm reads from pnpm-workspace.yaml", () => {
		const expected = entries
			.filter((setting) => setting.locations.includes("workspace"))
			.map((setting) => setting.name);
		assert.sameMembers([...PnpmSettingsCatalog.workspaceFileSettings], expected);
		// The control: the set is a strict subset, so a set of every name fails above.
		assert.isBelow(PnpmSettingsCatalog.workspaceFileSettings.size, entries.length);
		assert.isAbove(PnpmSettingsCatalog.workspaceFileSettings.size, 150);
	});

	it("holds the project settings and leaves out the machine-level ones", () => {
		for (const name of ["nodeLinker", "packages", "catalog", "overrides", "allowBuilds"] as const)
			assert.isTrue(PnpmSettingsCatalog.workspaceFileSettings.has(name), name);
		for (const name of ["stateDir", "globalDir", "_auth", "ci", "npmPath", "scope"] as const)
			assert.isFalse(PnpmSettingsCatalog.workspaceFileSettings.has(name), name);
	});

	it("isWorkspaceFileSetting tests a key read from a file", () => {
		assert.deepStrictEqual(
			["nodeLinker", "stateDir", "notASetting", "constructor", "packages"].filter(
				PnpmSettingsCatalog.isWorkspaceFileSetting,
			),
			["nodeLinker", "packages"],
		);
	});
});
