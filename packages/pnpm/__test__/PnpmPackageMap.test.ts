// pnpm 12's map-or-section settings (`catalog: { entries, … }`,
// `overrides: { rules, unused }`): the structural rule, pnpm's refusals, and
// the schemas held to the same rule.

import { assert, describe, it } from "@effect/vitest";
import { Predicate, Result, Schema } from "effect";
import { PnpmPackageMap, PnpmPackageMapError } from "../src/index.js";
import { PnpmSettingsCatalog } from "../src/settings.js";

const isStringRecord = (value: unknown): boolean =>
	Predicate.isObject(value) && Object.values(value).every((entry) => typeof entry === "string");

describe("PnpmPackageMap.read", () => {
	it("a key holding a mapping is the section", () => {
		const read = PnpmPackageMap.read({ entries: { effect: "^4.0.0" }, mode: "strict" }, "catalog");
		assert.isTrue(read.section);
		assert.deepStrictEqual(read.map, { effect: "^4.0.0" });
		assert.deepStrictEqual(read.options, { mode: "strict" });
	});

	it("a key holding a specifier is a package of the plain map, as pnpm reads it", () => {
		const value = { entries: "^1.0.0", mode: "^2.0.0" };
		const read = PnpmPackageMap.read(value, "catalog");
		assert.isFalse(read.section);
		assert.strictEqual(read.map, value);
		assert.deepStrictEqual(read.options, {});
	});

	it("each setting opens its own key: `rules` is a package of a catalog, the map of overrides", () => {
		assert.isFalse(PnpmPackageMap.read({ rules: { a: "1" } }, "catalog").section);
		const overrides = PnpmPackageMap.read({ rules: { a: "1" }, unused: "ignore" }, "overrides");
		assert.isTrue(overrides.section);
		assert.deepStrictEqual(overrides.map, { a: "1" });
	});

	it("a value that is not a mapping is the map, unjudged", () => {
		for (const value of [undefined, null, ["a"], "x", { entries: ["a"] }]) {
			const read = PnpmPackageMap.read(value, "catalog");
			assert.isFalse(read.section);
			assert.strictEqual(read.map, value);
		}
	});

	it("a __proto__ option is copied as an own key, polluting nothing", () => {
		const read = PnpmPackageMap.read(JSON.parse('{"entries": {}, "__proto__": {"polluted": true}}'), "catalog");
		assert.isTrue(Object.hasOwn(read.options, "__proto__"));
		assert.isUndefined(({} as Record<string, unknown>).polluted);
	});
});

describe("PnpmPackageMap.readResult", () => {
	const refused = (value: unknown, setting: "catalog" | "overrides"): PnpmPackageMapError => {
		const result = PnpmPackageMap.readResult(value, setting);
		if (Result.isSuccess(result)) assert.fail("expected a refusal");
		return result.failure;
	};

	it("accepts every option at every value it takes", () => {
		const read = PnpmPackageMap.readResult(
			{ entries: { effect: "^4.0.0" }, mode: "prefer", defaultSaveTarget: "build", unused: "prune" },
			"catalog",
		);
		assert.isTrue(Result.isSuccess(read));
		assert.isTrue(Result.isSuccess(PnpmPackageMap.readResult({ rules: {}, unused: "warn" }, "overrides")));
	});

	it("refuses a package beside the section, in pnpm's words", () => {
		const error = refused({ react: "^19.0.0", entries: { effect: "^4.0.0" } }, "catalog");
		assert.instanceOf(error, PnpmPackageMapError);
		assert.strictEqual(error.code, "UnknownOption");
		assert.strictEqual(error.option, "react");
		assert.include(error.message, '"react"');
		assert.include(error.message, "put all package specifiers inside the nested map");
	});

	it("refuses an option at a value it does not take, naming the values it does", () => {
		const mode = refused({ entries: {}, mode: "loose" }, "catalog");
		assert.strictEqual(mode.code, "InvalidOption");
		assert.include(mode.message, "manual, strict, prefer");
		// `unused` takes different values per setting: overrides' `warn` is no catalog policy.
		assert.include(refused({ entries: {}, unused: "warn" }, "catalog").message, "ignore, prune");
		assert.include(refused({ rules: {}, unused: "prune" }, "overrides").message, "warn, ignore");
	});

	it("refuses a non-string option, null included", () => {
		for (const value of [null, 1, { a: 1 }]) {
			const error = refused({ entries: {}, defaultSaveTarget: value }, "catalog");
			assert.strictEqual(error.code, "InvalidOption");
			assert.include(error.message, '"catalog.defaultSaveTarget" must be a string');
		}
	});

	it("leaves the package map to the caller", () => {
		const read = PnpmPackageMap.readResult({ entries: { effect: ["nope"] } }, "catalog");
		assert.isTrue(Result.isSuccess(read));
	});
});

describe("the schemas and the rule agree", () => {
	// Every value either decodes, or the rule refuses it or leaves a map that is not one of strings.
	const catalogCases: ReadonlyArray<unknown> = [
		{ effect: "^4.0.0" },
		{ entries: "^1.0.0", mode: "^2.0.0" },
		{ entries: { effect: "^4.0.0" } },
		{ entries: {} },
		{ entries: { effect: "^4.0.0" }, mode: "strict", defaultSaveTarget: "build", unused: "ignore" },
		{ entries: { effect: "^4.0.0" }, react: "^19.0.0" },
		{ entries: { effect: "^4.0.0" }, mode: "loose" },
		{ entries: { effect: "^4.0.0" }, unused: "warn" },
		{ entries: { effect: "^4.0.0" }, mode: null },
		{ entries: { effect: "^4.0.0" }, defaultSaveTarget: 1 },
		{ entries: { effect: 4 } },
		{ entries: ["a"] },
		{ effect: 4 },
	];
	const overridesCases: ReadonlyArray<unknown> = [
		{ effect: "^4.0.0" },
		{ rules: "^1.0.0" },
		{ rules: { effect: "^4.0.0" }, unused: "ignore" },
		{ rules: { effect: "^4.0.0" }, unused: "prune" },
		{ rules: { effect: "^4.0.0" }, effect: "^4.0.0" },
		{ rules: { effect: 4 } },
	];

	const agrees = (setting: "catalog" | "overrides", schema: Schema.Codec<unknown, unknown>, value: unknown) => {
		const decoded = Result.isSuccess(Schema.decodeUnknownResult(schema)(value));
		const read = PnpmPackageMap.readResult(value, setting);
		const ruled = Result.isSuccess(read) && isStringRecord(read.success.map);
		assert.strictEqual(decoded, ruled, JSON.stringify(value));
	};

	it("for the default catalog", () => {
		for (const value of catalogCases) agrees("catalog", PnpmPackageMap.catalog, value);
		// The control: the table holds both verdicts, so a constant answer cannot pass.
		assert.isTrue(Result.isSuccess(Schema.decodeUnknownResult(PnpmPackageMap.catalog)(catalogCases[0])));
		assert.isTrue(Result.isFailure(Schema.decodeUnknownResult(PnpmPackageMap.catalog)(catalogCases[5])));
	});

	it("for overrides", () => {
		for (const value of overridesCases) agrees("overrides", PnpmPackageMap.overrides, value);
	});

	it("the overrides schema also holds every key to the selector grammar", () => {
		const decode = Schema.decodeUnknownResult(PnpmPackageMap.overrides);
		assert.isTrue(Result.isFailure(decode({ "a>b>c": "1" })));
		assert.isTrue(Result.isFailure(decode({ rules: { "a>b>c": "1" } })));
	});

	it("the settings catalog's entries are these same schemas", () => {
		assert.strictEqual(PnpmSettingsCatalog.entries.catalog.schema, PnpmPackageMap.catalog);
		assert.strictEqual(PnpmSettingsCatalog.entries.overrides.schema, PnpmPackageMap.overrides);
	});
});
