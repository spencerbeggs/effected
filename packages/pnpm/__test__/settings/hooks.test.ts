// What an `updateConfig` hook's return does, as observed by running pnpm
// 12.30.1 and 13.0.0-alpha.0 against a hook returning each value and reading
// the effect (an audit's exit code, an update skipped, a build rerun).

import { assert, describe, it } from "@effect/vitest";
import { Option, Schema } from "effect";
import type { PnpmSetting, PnpmSettingHook } from "../../src/settings.js";
import { PnpmSettingsCatalog } from "../../src/settings.js";
import input12 from "../fixtures/pnpm-12-hook-input.json" with { type: "json" };
import input13 from "../fixtures/pnpm-13-hook-input.json" with { type: "json" };

const accepts = (hook: PnpmSettingHook, value: unknown): boolean =>
	Option.isSome(hook.schema) && Schema.is(Schema.toType(hook.schema.value))(value);

describe("hook", () => {
	it("the section settings take their file shape on both majors", () => {
		for (const major of [12, 13] as const) {
			const entries = PnpmSettingsCatalog.byMajor[major];
			for (const [setting, value] of [
				[entries.audit, { level: "critical", ignore: ["GHSA-aaaa-bbbb-cccc"] }],
				[entries.update, { ignoreDeps: ["is-odd"] }],
				[entries.sideEffectsCache, { write: false, key: { env: ["FOO"] } }],
				[entries.overrides, { unused: "ignore", rules: { "is-number": "7.0.0" } }],
			] as const) {
				assert.strictEqual(setting.hook.read, "value", setting.name);
				assert.isTrue(accepts(setting.hook, value), setting.name);
			}
			assert.isFalse(accepts(entries.audit.hook, { level: "nope" }));
		}
	});

	it("named catalogs are flat on both majors, though pnpm 13's file takes a section", () => {
		const section = { x: { entries: { "is-odd": "3.0.1" }, unused: "prune" } };
		for (const major of [12, 13] as const) {
			const { hook } = PnpmSettingsCatalog.byMajor[major].catalogs;
			assert.isTrue(accepts(hook, { default: { "is-odd": "3.0.1" } }));
			assert.isFalse(accepts(hook, section));
		}
		assert.isTrue(Schema.is(PnpmSettingsCatalog.byMajor[13].catalogs.schema)(section));
	});

	it("only the options of a returned default catalog are read", () => {
		for (const major of [12, 13] as const)
			assert.strictEqual(PnpmSettingsCatalog.byMajor[major].catalog.hook.read, "options");
	});

	it("names exactly the settings a hook cannot set", () => {
		const never = Object.values(PnpmSettingsCatalog.entries)
			.filter((setting) => setting.hook.read === "never")
			.map((setting) => setting.name)
			.sort();
		assert.deepStrictEqual(never, [
			"_auth",
			"globalPackagesConfig",
			"macosBackup",
			"npmPath",
			"npmrcAuthFile",
			"packages",
			"symlinkedLockfileTargetDirs",
		]);
		for (const setting of Object.values(PnpmSettingsCatalog.entries))
			assert.strictEqual(Option.isNone(setting.hook.schema), setting.hook.read === "never", setting.name);
	});
});

describe("hook.unset", () => {
	const captured: Readonly<Record<12 | 13, Readonly<Record<string, unknown>>>> = {
		12: input12.input,
		13: input13.input,
	};
	/** In the input under a setting's name on neither major, and not a setting. */
	const VIEWS = [
		"authConfig",
		"configByUri",
		"configDir",
		"dir",
		"extraBinPaths",
		"extraEnv",
		"globalPkgDir",
		"registriesByScope",
		"sideEffectsCacheRead",
		"sideEffectsCacheWrite",
		"useGitBranchLockfile",
		"workspaceDir",
		"workspacePackagePatterns",
	];

	for (const major of [12, 13] as const) {
		const entries: Readonly<Record<string, PnpmSetting<unknown>>> = PnpmSettingsCatalog.byMajor[major];
		const input = captured[major];

		it(`is what pnpm ${major} handed a hook in a project that sets nothing`, () => {
			assert.isAbove(Object.keys(input).length, 140);
			for (const { name, hook } of Object.values(entries)) {
				const present = Object.hasOwn(input, name);
				assert.strictEqual(hook.unset.kind === "absent", !present, `${name} on ${major}`);
				if (hook.unset.kind === "fixed") assert.deepStrictEqual(hook.unset.value, input[name], `${name} on ${major}`);
			}
		});

		it(`accounts for every key of pnpm ${major}'s input`, () => {
			const others = Object.keys(input).filter((name) => !Object.hasOwn(entries, name));
			assert.deepStrictEqual(others.sort(), VIEWS);
		});

		it(`derives only from settings pnpm ${major} reads`, () => {
			for (const { name, hook } of Object.values(entries))
				for (const other of hook.unset.derivedFrom) {
					const setting = other.split(".", 1)[0] as string;
					assert.isTrue(Object.hasOwn(entries, setting), `${name} from ${other}`);
					assert.notStrictEqual(setting, name);
				}
		});
	}

	it("differs between the majors where pnpm's default does", () => {
		const { 12: on12, 13: on13 } = PnpmSettingsCatalog.byMajor;
		assert.deepStrictEqual(on12.autoDedupe.hook.unset, { kind: "fixed", value: false, derivedFrom: [] });
		assert.deepStrictEqual(on13.autoDedupe.hook.unset, { kind: "fixed", value: true, derivedFrom: [] });
		assert.strictEqual(on12.virtualStoreType.hook.unset.kind, "absent");
		assert.strictEqual(on13.virtualStoreType.hook.unset.kind, "fixed");
		assert.deepStrictEqual(on12.catalogPrune.hook.unset.derivedFrom, ["catalog.unused", "cleanupUnusedCatalogs"]);
	});

	it("names the key of a section that has the effect, and one the section holds", () => {
		const entries: Readonly<Record<string, PnpmSetting<unknown>>> = PnpmSettingsCatalog.byMajor[12];
		const paths = new Set(
			Object.values(entries).flatMap(({ hook }) => hook.unset.derivedFrom.filter((from) => from.includes("."))),
		);
		// One value for each path, which pnpm 12.30.1 was seen to carry into the setting derived from it.
		const samples: Readonly<Record<string, unknown>> = {
			"auditConfig.ignoreGhsas": { ignoreGhsas: ["GHSA-aaaa-bbbb-cccc"] },
			"catalog.defaultSaveTarget": { entries: {}, defaultSaveTarget: "x" },
			"catalog.mode": { entries: {}, mode: "strict" },
			"catalog.unused": { entries: {}, unused: "prune" },
			"nodePackageMap.mode": { mode: "load" },
			"nodePackageMap.type": { type: "loose" },
			"overrides.unused": { rules: {}, unused: "ignore" },
			"patchedDependencies.unused": { rules: {}, unused: "ignore" },
			"registries.default": { default: "https://registry.example.com/" },
		};
		assert.deepStrictEqual([...paths].sort(), Object.keys(samples).sort());
		for (const [path, value] of Object.entries(samples)) {
			const [setting = "", key = ""] = path.split(".");
			assert.isTrue(Object.hasOwn(value as object, key), path);
			assert.isTrue(Schema.is(Schema.toType(entries[setting]?.schema as Schema.Top))(value), path);
		}
	});
});
