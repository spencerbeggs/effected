import { assert, describe, it } from "@effect/vitest";
import * as SemVer from "@effected/semver/SemVer";
import { Option, Result, Schema } from "effect";
import type { PnpmMajor, PnpmSetting } from "../../src/settings.js";
import { PnpmSettingsCatalog } from "../../src/settings.js";

const convert = PnpmSettingsCatalog.convertDeprecated;
const MAJORS = [12, 13] as const;

/** Convert for `major` and check every setting left is one that major accepts, or is reported. */
const convertValid = (settings: Readonly<Record<string, unknown>>, major: PnpmMajor) => {
	const result = convert(settings, major);
	const entries: Readonly<Record<string, PnpmSetting<unknown>>> = PnpmSettingsCatalog.byMajor[major];
	const reported = new Set(result.unconverted.map((entry) => entry.setting));
	for (const [name, value] of Object.entries(result.settings)) {
		if (reported.has(name)) continue;
		const entry = entries[name];
		assert.isDefined(entry, `${name} is not read by pnpm ${major}`);
		if (entry !== undefined)
			assert.strictEqual(Schema.decodeUnknownResult(entry.schema)(value)._tag, "Success", `${name} on ${major}`);
	}
	return result;
};

describe("convertDeprecated", () => {
	it("moves each deprecated spelling to its successor, alike for both majors", () => {
		for (const major of MAJORS) {
			const result = convertValid(
				{
					auditLevel: "high",
					auditConfig: { ignoreGhsas: ["GHSA-aaaa-bbbb-cccc"] },
					updateConfig: { ignoreDependencies: ["webpack"], changeset: true },
					enableGlobalVirtualStore: true,
					nodeExperimentalPackageMap: false,
					nodePackageMapType: "loose",
					sideEffectsCacheReadonly: true,
					warnUnusedOverrides: false,
					overrides: { foo: "1.0.0" },
					nodeLinker: "isolated",
				},
				major,
			);
			assert.deepStrictEqual(result.settings, {
				audit: { level: "high", ignore: ["GHSA-aaaa-bbbb-cccc"] },
				update: { ignoreDeps: ["webpack"], changeset: true },
				virtualStoreType: "global",
				nodePackageMap: { mode: "off", type: "loose" },
				sideEffectsCache: { read: true, write: false },
				overrides: { rules: { foo: "1.0.0" }, unused: "ignore" },
				nodeLinker: "isolated",
			});
			assert.deepStrictEqual(result.unconverted, []);
			assert.isTrue(result.converted.every((entry) => entry.outcome === "moved"));
		}
	});

	it("a successor the document already sets wins, as it does in pnpm", () => {
		const result = convert(
			{
				auditLevel: "low",
				audit: { level: "high" },
				updateConfig: { ignoreDependencies: ["a"], changeset: true },
				update: { ignoreDeps: ["b"] },
				warnUnusedOverrides: true,
				overrides: { rules: {}, unused: "ignore" },
				enableGlobalVirtualStore: true,
				virtualStoreType: "project",
				sideEffectsCacheReadonly: true,
				sideEffectsCache: { exclude: ["x"] },
			},
			12,
		);
		assert.deepStrictEqual(result.settings, {
			audit: { level: "high" },
			// pnpm 12 ignores the whole of `updateConfig` beside `update`, `changeset` included.
			update: { ignoreDeps: ["b"] },
			overrides: { rules: {}, unused: "ignore" },
			virtualStoreType: "project",
			sideEffectsCache: { exclude: ["x"] },
		});
		assert.isTrue(result.converted.every((entry) => entry.outcome === "superseded"));
	});

	it("sideEffectsCacheReadonly reads the cache even where sideEffectsCache is false", () => {
		const result = convert({ sideEffectsCache: false, sideEffectsCacheReadonly: "yes" }, 12);
		assert.deepStrictEqual(result.settings, { sideEffectsCache: { read: true, write: false } });
		assert.deepStrictEqual(convert({ sideEffectsCache: false, sideEffectsCacheReadonly: false }, 12).settings, {
			sideEffectsCache: false,
		});
	});

	describe("catalogPrune", () => {
		const catalog = { "is-odd": "3.0.1" };
		const catalogs = { x: { "is-even": "1.0.0" } };

		it("pnpm 12 prunes every catalog by catalog.unused", () => {
			assert.deepStrictEqual(convertValid({ catalogPrune: true, catalog, catalogs }, 12).settings, {
				catalog: { entries: catalog, unused: "prune" },
				catalogs,
			});
			assert.deepStrictEqual(convertValid({ cleanupUnusedCatalogs: true, catalogs }, 12).settings, {
				catalog: { entries: {}, unused: "prune" },
				catalogs,
			});
		});

		it("pnpm 13 prunes each catalog by its own policy", () => {
			const result = convertValid({ catalogPrune: true, catalog, catalogs }, 13);
			assert.deepStrictEqual(result.settings, {
				catalog: { entries: catalog, unused: "prune" },
				catalogs: { x: { entries: catalogs.x, unused: "prune" } },
			});
			assert.deepStrictEqual(result.converted, [
				{ setting: "catalogPrune", outcome: "moved", to: ["catalog.unused", "catalogs.x.unused"] },
			]);
		});

		it("the default catalog's own policy still speaks for the named ones", () => {
			const result = convertValid(
				{ catalogPrune: true, catalog: { entries: catalog, unused: "ignore" }, catalogs },
				13,
			);
			assert.deepStrictEqual(result.settings.catalogs, { x: { entries: catalogs.x, unused: "ignore" } });
			// The deprecated value is nowhere in the result, so it did not move.
			assert.deepStrictEqual(result.converted, [
				{ setting: "catalogPrune", outcome: "superseded", to: ["catalog.unused"] },
			]);
		});

		it("a policy on every named catalog and none on the default one is superseded by those", () => {
			const settings = { catalogs: { x: { entries: catalogs.x, unused: "ignore" } } };
			const result = convertValid({ catalogPrune: true, ...settings }, 13);
			assert.deepStrictEqual(result.settings, settings);
			assert.deepStrictEqual(result.converted, [
				{ setting: "catalogPrune", outcome: "superseded", to: ["catalogs.x.unused"] },
			]);
		});

		it("the current name wins over the former one", () => {
			const result = convert({ cleanupUnusedCatalogs: true, catalogPrune: false, catalog }, 12);
			assert.deepStrictEqual(result.settings, { catalog: { entries: catalog, unused: "ignore" } });
			assert.deepStrictEqual(
				result.converted.map((entry) => entry.outcome),
				["moved", "superseded"],
			);
		});

		it("a default catalog under catalogs.default has nowhere to put the policy on pnpm 12", () => {
			const settings = { catalogPrune: true, catalogs: { default: catalog } };
			const result = convert(settings, 12);
			assert.deepStrictEqual(result.settings, settings);
			assert.strictEqual(result.unconverted[0]?.reason, "Conflict");
			assert.deepStrictEqual(convertValid(settings, 13).settings, {
				catalogs: { default: { entries: catalog, unused: "prune" } },
			});
		});
	});

	it("leaves peerDependencyRules as it was and says why", () => {
		const peerDependencyRules = { ignoreMissing: ["react"], allowedVersions: { react: "19" } };
		for (const major of MAJORS) {
			const result = convert({ peerDependencyRules }, major);
			assert.deepStrictEqual(result.settings, { peerDependencyRules });
			assert.deepStrictEqual(result.converted, []);
			assert.strictEqual(result.unconverted[0]?.reason, "BehaviorDiffers");
		}
	});

	it("drops a value that is pnpm's behavior anyway and reports the other", () => {
		const harmless = convert({ dedupePeers: false, dedupePeerDependents: true }, 13);
		assert.deepStrictEqual(harmless.settings, {});
		assert.deepStrictEqual(
			harmless.converted.map((entry) => entry.outcome),
			["dropped", "dropped"],
		);
		const differing = convert({ dedupePeers: true, dedupePeerDependents: false }, 13);
		assert.deepStrictEqual(differing.settings, { dedupePeers: true, dedupePeerDependents: false });
		assert.deepStrictEqual(
			differing.unconverted.map((entry) => [entry.setting, entry.reason]),
			[
				["dedupePeerDependents", "NoSuccessor"],
				["dedupePeers", "BehaviorDiffers"],
			],
		);
	});

	it("reports a value it cannot read, and a section it cannot write to, unchanged", () => {
		const settings = { auditLevel: "high", audit: [], warnUnusedOverrides: "maybe", updateConfig: ["a"] };
		const result = convert(settings, 13);
		assert.deepStrictEqual(result.settings, settings);
		assert.isTrue(result.unconverted.every((entry) => entry.reason === "InvalidValue"));
		assert.lengthOf(result.unconverted, 3);
	});

	it("keeps the part of auditConfig pnpm does not read, and reports it", () => {
		const result = convert({ auditConfig: { ignoreGhsas: ["G"], ignoreCves: ["C"] } }, 12);
		assert.deepStrictEqual(result.settings, { audit: { ignore: ["G"] }, auditConfig: { ignoreCves: ["C"] } });
		assert.lengthOf(result.converted, 1);
		assert.strictEqual(result.unconverted[0]?.setting, "auditConfig");
	});

	it("reports a setting only pnpm 13 removed to pnpm 13 alone", () => {
		assert.deepStrictEqual(convert({ useBetaCli: true }, 12).unconverted, []);
		assert.strictEqual(convert({ useBetaCli: true }, 13).unconverted[0]?.reason, "NoSuccessor");
	});

	it("accounts for every deprecated or removed setting, and changes no input", () => {
		for (const setting of Object.values(PnpmSettingsCatalog.entries)) {
			if (setting.majors.includes(13) && Option.isNone(setting.deprecation)) continue;
			const settings = Object.freeze({ [setting.name]: true });
			const result = convert(settings, 13);
			assert.isAbove(result.converted.length + result.unconverted.length, 0, setting.name);
		}
	});

	it("is settled after one pass, and leaves a current document alone", () => {
		const current = { audit: { level: "high" }, catalog: { a: "1" }, patchedDependencies: { a: "a.patch" } };
		for (const major of MAJORS) {
			assert.deepStrictEqual(convert(current, major), { settings: current, converted: [], unconverted: [] });
			const once = convert({ catalogPrune: true, auditLevel: "low", catalog: { a: "1" } }, major);
			assert.deepStrictEqual(convert(once.settings, major).converted, []);
		}
	});

	it("a catalog named __proto__ stays an own key", () => {
		const catalogs = JSON.parse('{"__proto__":{"a":"1"}}') as Record<string, unknown>;
		const result = convert({ catalogPrune: true, catalogs }, 13);
		assert.isTrue(Object.hasOwn(result.settings.catalogs as object, "__proto__"));
	});
});

// Every version here was measured: each pnpm 12 release from 12.0.0 to 12.30.0
// ran `pnpm install --lockfile-only` over the successor, and over a badly typed
// one, which fails only where pnpm reads the key.
describe("convertDeprecated for a full version", () => {
	const version = (text: string): SemVer.SemVer => Result.getOrThrow(SemVer.parseResult(text));

	it.each([
		["catalogPrune", true, "12.24.0", "12.23.0"],
		["cleanupUnusedCatalogs", true, "12.24.0", "12.23.0"],
		["warnUnusedOverrides", false, "12.24.0", "12.23.0"],
		["sideEffectsCacheReadonly", true, "12.1.0", "12.0.0"],
		["nodeExperimentalPackageMap", true, "12.13.0", "12.12.1"],
		["nodePackageMapType", "loose", "12.13.0", "12.12.1"],
		["auditLevel", "high", "12.0.0", "11.9.0"],
		["enableGlobalVirtualStore", true, "12.0.0", "11.9.0"],
	] as const)("moves %s from the version that reads its successor", (setting, value, first, before) => {
		const settings = { [setting]: value };
		assert.deepStrictEqual(convert(settings, version(first)), convert(settings, 12));
		assert.strictEqual(convert(settings, version(first)).converted[0]?.outcome, "moved");

		const older = convert(settings, version(before));
		assert.deepStrictEqual(older.settings, settings);
		assert.deepStrictEqual(older.converted, []);
		assert.strictEqual(older.unconverted[0]?.reason, "TargetTooOld");
		assert.include(older.unconverted[0]?.detail, first);
	});

	it("reads a prerelease as older than its release", () => {
		const result = convert({ warnUnusedOverrides: true }, version("12.24.0-rc.0"));
		assert.strictEqual(result.unconverted[0]?.reason, "TargetTooOld");
	});

	it("still drops a value that says what pnpm does anyway, and one the successor beat", () => {
		const old = version("12.0.0");
		assert.deepStrictEqual(convert({ sideEffectsCacheReadonly: false }, old).converted, [
			{ setting: "sideEffectsCacheReadonly", outcome: "dropped", to: [] },
		]);
		const beaten = { auditLevel: "high", audit: { level: "low" } };
		assert.deepStrictEqual(convert(beaten, old).settings, { audit: { level: "low" } });
	});

	it("keeps a setting beside a successor that pnpm ignores", () => {
		const settings = { nodeExperimentalPackageMap: true, nodePackageMap: { mode: "off" } };
		const older = convert(settings, version("12.12.1"));
		assert.deepStrictEqual(older.settings, settings);
		assert.deepStrictEqual(
			older.unconverted.map(({ reason }) => reason),
			["TargetTooOld"],
		);
		assert.deepStrictEqual(convert(settings, version("12.13.0")).converted[0]?.outcome, "superseded");
	});

	it("converts for pnpm 13 from its first prerelease on", () => {
		const settings = { catalogPrune: true, catalogs: { a: { react: "^19.0.0" } }, unsafePerm: true };
		for (const target of ["13.0.0-alpha.0", "13.2.0", "14.0.0"]) {
			assert.deepStrictEqual(convert(settings, version(target)), convert(settings, 13), target);
		}
	});

	it("records a first version for every successor a value can move to", () => {
		for (const [name, { deprecation }] of Object.entries(PnpmSettingsCatalog.entries)) {
			if (Option.isNone(deprecation) || deprecation.value.successorBehavior !== "same") continue;
			assert.isTrue(Option.isSome(deprecation.value.successorSince), name);
		}
	});

	it("records when pnpm 12 first read each object form", () => {
		const found = Object.fromEntries(
			Object.entries(PnpmSettingsCatalog.entries).flatMap(([name, { objectFormSince }]) =>
				Option.isSome(objectFormSince) ? [[name, objectFormSince.value]] : [],
			),
		);
		assert.deepStrictEqual(found, {
			catalog: "12.24.0",
			lockfile: "12.10.0",
			nodeLinker: "12.23.0",
			overrides: "12.24.0",
			patchedDependencies: "12.30.0",
			permissions: "12.24.0",
			sideEffectsCache: "12.1.0",
		});
	});
});
