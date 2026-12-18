// The catalog against the inventories extracted from pnpm's source, 12.30.1 and
// 13.0.0-alpha.0 (`../fixtures/pnpm-<major>-settings.json`, provenance in the
// fixture README). Set
// equality both ways: a setting pnpm reads that the catalog lacks, and a catalog
// entry pnpm does not read, each fail by name.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import type { PnpmSetting, PnpmSettingName } from "../../src/settings.js";
import { PnpmSettingsCatalog } from "../../src/settings.js";
import inventory from "../fixtures/pnpm-12-settings.json" with { type: "json" };
import inventory13 from "../fixtures/pnpm-13-settings.json" with { type: "json" };

interface InventoryEntry {
	readonly name: string;
	readonly locations: ReadonlyArray<string>;
	readonly documented: boolean;
	readonly anchor: string;
	readonly triState?: boolean;
	readonly envFormat?: string;
}

const PNPM_SOURCE = fileURLToPath(new URL("../../../../.repos/pnpm/pnpm/crates/config/src", import.meta.url));
const EXTRACTOR = fileURLToPath(new URL("../../scripts/extract-pnpm-settings.mts", import.meta.url));

const entries: ReadonlyArray<InventoryEntry> = inventory.settings;
const catalogNames = new Set(Object.keys(PnpmSettingsCatalog.entries));
const inventoryNames = new Set(entries.map((entry) => entry.name));

describe("the catalog covers pnpm 12.30.1", () => {
	it("the inventory was extracted", () => {
		// The control: an empty walk would make both set checks vacuous.
		assert.isAbove(entries.length, 200);
		assert.isAbove(entries.filter((entry) => entry.documented).length, 130);
	});

	it("every documented pnpm 12.30.1 setting has a catalog entry", () => {
		const missing = entries.filter((entry) => !catalogNames.has(entry.name)).map((entry) => entry.name);
		assert.deepStrictEqual(missing, []);
	});

	it("every catalog entry exists in pnpm 12.30.1", () => {
		const extra = [...catalogNames].filter((name) => !inventoryNames.has(name));
		assert.deepStrictEqual(extra, []);
	});

	it("each entry is keyed by its own name", () => {
		for (const [key, setting] of Object.entries(PnpmSettingsCatalog.entries)) assert.strictEqual(setting.name, key);
	});

	it("each entry's locations and anchor are pnpm's", () => {
		for (const entry of entries) {
			const setting = PnpmSettingsCatalog.entries[entry.name as PnpmSettingName];
			if (setting === undefined) continue;
			assert.deepStrictEqual([...setting.locations].sort(), [...entry.locations].sort(), entry.name);
			// The fixture writes an undocumented setting's anchor as "", the catalog as `None`.
			assert.strictEqual(
				Option.getOrUndefined(setting.anchor),
				entry.anchor === "" ? undefined : entry.anchor,
				entry.name,
			);
			assert.strictEqual(setting.envFormat, entry.envFormat, entry.name);
		}
	});

	it("each entry carries a description", () => {
		for (const setting of Object.values(PnpmSettingsCatalog.entries))
			assert.isAbove(setting.description.length, 10, setting.name);
	});

	it("the inert build settings and the other-version settings are not offered", () => {
		assert.lengthOf(inventory.inert, 5);
		for (const name of [...inventory.inert, ...inventory.otherVersions.map((entry) => entry.name)])
			assert.isFalse(catalogNames.has(name), name);
	});

	it.runIf(existsSync(PNPM_SOURCE))("the inventory fixture is current with the vendored pnpm source", () => {
		// The extractor's own comparison: a re-pin of .repos/pnpm without re-extraction goes red here.
		const run = spawnSync(process.execPath, [EXTRACTOR, "--check"], { encoding: "utf8" });
		assert.strictEqual(run.status, 0, `${run.stdout}${run.stderr}`);
	});
});

/** Settings pnpm 12.30 extended after 13.0.0-alpha.0 was cut: pnpm 13's entry keeps the pnpm 12 form. */
const NEWER_THAN_THE_ALPHA = ["patchedDependencies", "skills"];

describe("the catalog covers pnpm 13.0.0-alpha.0", () => {
	const on12 = PnpmSettingsCatalog.byMajor[12];
	const on13: Readonly<Record<string, PnpmSetting<unknown>>> = PnpmSettingsCatalog.byMajor[13];
	const entries13: ReadonlyArray<InventoryEntry> = inventory13.settings;

	it("holds exactly the settings pnpm 13 reads", () => {
		assert.isAbove(entries13.length, 180);
		assert.deepStrictEqual(Object.keys(on13).sort(), entries13.map((entry) => entry.name).sort());
	});

	it("each entry's locations and env format are pnpm 13's", () => {
		for (const entry of entries13) {
			const setting = on13[entry.name];
			assert.isDefined(setting, entry.name);
			if (NEWER_THAN_THE_ALPHA.includes(entry.name)) {
				const extended = on12[entry.name as PnpmSettingName];
				assert.strictEqual(setting?.schema, extended.schema, entry.name);
				assert.deepStrictEqual(setting?.locations, extended.locations, entry.name);
				continue;
			}
			assert.deepStrictEqual([...(setting?.locations ?? [])].sort(), [...entry.locations].sort(), entry.name);
			assert.strictEqual(setting?.envFormat, entry.envFormat, entry.name);
		}
	});

	it("a setting whose type differs between the majors has its own schema, or is named above", () => {
		const types12 = new Map(inventory.settings.map((entry) => [entry.name, entry.rustType]));
		const differing = inventory13.settings
			.filter((entry) => types12.get(entry.name) !== entry.rustType)
			.map((entry) => entry.name);
		assert.deepStrictEqual(differing, ["catalogs", "patchedDependencies"]);
		assert.notStrictEqual(PnpmSettingsCatalog.byMajor[13].catalogs.schema, on12.catalogs.schema);
	});

	it("a default pnpm 13's docs changed is changed here", () => {
		const defaults12 = new Map(inventory.settings.map((entry) => [entry.name, entry.docsDefault]));
		const changed = inventory13.settings.filter((entry) => defaults12.get(entry.name) !== entry.docsDefault);
		assert.deepStrictEqual(
			changed.map((entry) => entry.name),
			["addMissingPeerTypes", "autoDedupe", "saveTypes", "virtualStoreDir", "virtualStoreType"],
		);
		const defaultOf = (name: string) => Option.getOrUndefined(on13[name]?.default ?? Option.none());
		assert.strictEqual(defaultOf("addMissingPeerTypes"), true);
		assert.strictEqual(defaultOf("autoDedupe"), true);
		assert.strictEqual(defaultOf("saveTypes"), undefined);
		assert.strictEqual(defaultOf("virtualStoreDir"), undefined);
		assert.strictEqual(defaultOf("virtualStoreType"), "global");
	});

	it("majors names the majors whose inventory reads the setting", () => {
		const reading = (major: InventoryEntry | undefined) => major !== undefined && major.locations.length > 0;
		for (const setting of Object.values(on12)) {
			const expected = [
				...(reading(entries.find((entry) => entry.name === setting.name)) ? [12] : []),
				...(reading(entries13.find((entry) => entry.name === setting.name)) ? [13] : []),
			];
			assert.deepStrictEqual([...setting.majors], expected, setting.name);
		}
	});
});

describe("deprecation", () => {
	it("carries each major's advice word for word, and nothing pnpm does not say", () => {
		const said = new Map<string, { 12?: string; 13?: string }>();
		for (const { name, advice } of inventory.deprecated) said.set(name, { ...said.get(name), 12: advice });
		for (const { name, advice } of inventory13.removed) said.set(name, { ...said.get(name), 13: advice });
		assert.strictEqual(inventory.deprecated.length, 16);
		// A pnpm 11 setting pnpm 13 still names; pnpm 12 has no such setting.
		assert.isTrue(said.delete("enablePnp"));
		const carried = Object.values(PnpmSettingsCatalog.entries).flatMap((setting) =>
			Option.isSome(setting.deprecation) ? [[setting.name, setting.deprecation.value.advice] as const] : [],
		);
		assert.deepStrictEqual(Object.fromEntries(carried), Object.fromEntries(said));
	});

	it("a successor is a setting both majors read", () => {
		for (const setting of Object.values(PnpmSettingsCatalog.entries)) {
			if (Option.isNone(setting.deprecation)) continue;
			const { successor, successorBehavior } = setting.deprecation.value;
			assert.strictEqual(Option.isNone(successor), successorBehavior === "none", setting.name);
			if (Option.isNone(successor)) continue;
			const name = successor.value.split(".")[0] ?? "";
			assert.isTrue(Object.hasOwn(PnpmSettingsCatalog.byMajor[13], name), setting.name);
		}
	});

	it("a peer dependency rule's successor does not behave the same, and dedupePeerDependents: false is not reported", () => {
		const { peerDependencyRules, dedupePeerDependents } = PnpmSettingsCatalog.entries;
		assert.strictEqual(Option.getOrThrow(peerDependencyRules.deprecation).successorBehavior, "different");
		assert.deepStrictEqual(Option.getOrThrow(dedupePeerDependents.deprecation).unreportedValues, [false]);
	});
});
