// A `schemastore.config.ts` imports flat names from `@effected/plugin`, so those names are this package's contract
// whatever shape `@effected/schemastore` gives its own modules. The lists are pinned over the built package, and the
// names that join a class with its module's functions are used both ways, as a class and through a function on it.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as SchemastoreCatalogEntry from "@effected/schemastore/CatalogEntry";
import * as SchemastoreDriftPolicy from "@effected/schemastore/DriftPolicy";
import * as SchemastoreHostedSchema from "@effected/schemastore/HostedSchema";
import * as SchemastoreInstanceValidator from "@effected/schemastore/InstanceValidator";
import * as SchemastoreKeywordFamilies from "@effected/schemastore/KeywordFamilies";
import * as SchemastoreConfig from "@effected/schemastore/SchemastoreConfig";
import * as SchemastoreSchemastoreVersion from "@effected/schemastore/SchemastoreVersion";
import * as SchemastoreSchemaTarget from "@effected/schemastore/SchemaTarget";
import * as SchemastoreSchemaVersioning from "@effected/schemastore/SchemaVersioning";
import { assertSame } from "@effected/testing";
import { BuiltDeclarations } from "@effected/testing/declarations";
import { Effect, Option, Schema } from "effect";
import * as plugin from "../src/index.js";
import * as testingSchema from "../src/testing-schema.js";

const PROD = resolve(import.meta.dirname, "../dist/prod");
const built = BuiltDeclarations.of(BuiltDeclarations.files(join(PROD, "npm/pkg")));

const VALUES = [
	"CatalogEntry",
	"CatalogLintFinding",
	"ChangeRules",
	"DriftPolicy",
	"HostedSchema",
	"InvalidSchemaVersionError",
	"KeywordFamilies",
	"PLUGIN_VERSION",
	"SCHEMASTORE_CATALOG_BASE",
	"SCHEMASTORE_ID_BASE",
	"SchemaTarget",
	"SchemaVersion",
	"SchemaVersioning",
	"SchemastoreVersion",
	"defineSchemastore",
];

const TYPES = [
	"AnnotationEdit",
	"CatalogInput",
	"CatalogUrls",
	"ChangeAction",
	"ChangeDecision",
	"ChangeRulesInput",
	"CustomHostedSchemaInput",
	"DriftOptions",
	"DriftPreset",
	"DriftTolerance",
	"DriftVerdict",
	"FrozenVersion",
	"GitHubHostedSchemaInput",
	"HostedSchemaVersionsInput",
	"KeywordFamily",
	"OnDrift",
	"ResolvedSchema",
	"SchemaChange",
	"SchemaEntryInput",
	"SchemaLayout",
	"SchemastoreConfig",
	"SchemastoreConfigInput",
	"WriteChange",
];

describe("the root's names", () => {
	it("declares exactly the pinned names", () => {
		assert.sameMembers([...built.exportsOf("index.d.ts")], [...VALUES, ...TYPES]);
	});

	it("has exactly the pinned values at run time", () => {
		assert.sameMembers(Object.keys(plugin), VALUES);
	});

	it("the build reports no type a re-exported declaration names and the package leaves out", () => {
		const issues = JSON.parse(readFileSync(join(PROD, "issues.json"), "utf8")) as {
			readonly errors: ReadonlyArray<unknown>;
			readonly warnings: ReadonlyArray<unknown>;
		};
		assert.deepStrictEqual([...issues.errors, ...issues.warnings], []);
	});
});

describe("a config's call sites", () => {
	const schema = Schema.Struct({ a: Schema.String });

	it("HostedSchema is schemastore's class, with its three functions on it", () => {
		const hosted: plugin.HostedSchema = plugin.HostedSchema.github({ repo: "o/r", name: "x", versions: ["1.0"] });
		assertSame<plugin.HostedSchema, SchemastoreHostedSchema.HostedSchema>();
		assert.strictEqual(plugin.HostedSchema, SchemastoreHostedSchema.HostedSchema);
		assert.isTrue(hosted instanceof plugin.HostedSchema);
		assert.strictEqual(hosted.$id, "https://raw.githubusercontent.com/o/r/main/1.0/x-1.0.json");
		assert.strictEqual(plugin.HostedSchema.schemastore({ name: "x" }).$id, "https://json.schemastore.org/x.json");
		assert.strictEqual(
			plugin.HostedSchema.custom({ name: "x", baseUrl: "https://example.com/s" }).$id,
			"https://example.com/s/x.json",
		);
	});

	it("CatalogEntry is schemastore's class, with assemble and lintFileMatch on it", () => {
		const entry: plugin.CatalogEntry = plugin.CatalogEntry.assemble({
			name: "x",
			description: "An x.",
			fileMatch: ["x.json"],
			baseUrl: "https://example.com/s",
		});
		assertSame<plugin.CatalogEntry, SchemastoreCatalogEntry.CatalogEntry>();
		assert.strictEqual(plugin.CatalogEntry, SchemastoreCatalogEntry.CatalogEntry);
		assert.isTrue(entry instanceof plugin.CatalogEntry);
		assert.strictEqual(entry.url, "https://example.com/s/x.json");
		const fields = plugin.CatalogEntry.make({ name: "y", description: "A y.", fileMatch: [], url: "https://e.com/y" });
		assert.strictEqual(fields.url, "https://e.com/y");
		assert.deepStrictEqual(
			plugin.CatalogEntry.lintFileMatch(["config.json"]).map((finding) => finding.check),
			["GenericFileMatch"],
		);
	});

	it("SchemaTarget builds a target and names its type", () => {
		const target: plugin.SchemaTarget = plugin.SchemaTarget.make({
			schema,
			$id: "https://example.com/x.json",
			path: "x.json",
		});
		assertSame<plugin.SchemaTarget, SchemastoreSchemaTarget.SchemaTarget>();
		assert.strictEqual(target.path, "x.json");
	});

	it("SchemastoreVersion reads the stamp of a config", () => {
		const config = plugin.defineSchemastore({
			name: "x",
			outputDir: "out",
			baseUrl: "https://example.com/s",
			schemas: { x: { schema } },
		});
		assert.strictEqual(plugin.defineSchemastore, SchemastoreConfig.defineConfig);
		assert.deepStrictEqual(plugin.SchemastoreVersion.of(config), Option.some(plugin.SchemastoreVersion.current));
	});

	it("DriftPolicy, KeywordFamilies and SchemaVersioning hold every function of their modules", () => {
		const { ChangeRules, ...drift } = SchemastoreDriftPolicy;
		const { SchemaVersion, InvalidSchemaVersionError, ...versioning } = SchemastoreSchemaVersioning;
		assert.deepStrictEqual({ ...plugin.DriftPolicy }, drift);
		assert.deepStrictEqual({ ...plugin.KeywordFamilies }, { ...SchemastoreKeywordFamilies });
		assert.deepStrictEqual({ ...plugin.SchemaVersioning }, versioning);
		// Those a module holds besides its functions are flat names here.
		assert.strictEqual(plugin.ChangeRules, ChangeRules);
		assert.strictEqual(plugin.SchemaVersion, SchemaVersion);
		assert.strictEqual(plugin.InvalidSchemaVersionError, InvalidSchemaVersionError);
	});

	// Each table is keyed by the module's export names, so an export with no row fails. The row says where the plugin
	// holds it, which is not always under the same name.
	it("HostedSchema, CatalogEntry, SchemaTarget and SchemastoreVersion hold every export of their modules", () => {
		assert.deepStrictEqual(
			{
				HostedSchema: plugin.HostedSchema,
				github: plugin.HostedSchema.github,
				schemastore: plugin.HostedSchema.schemastore,
				custom: plugin.HostedSchema.custom,
				CATALOG_BASE: plugin.SCHEMASTORE_CATALOG_BASE,
				ID_BASE: plugin.SCHEMASTORE_ID_BASE,
			},
			{ ...SchemastoreHostedSchema },
		);
		assert.deepStrictEqual(
			{
				CatalogEntry: plugin.CatalogEntry,
				CatalogLintFinding: plugin.CatalogLintFinding,
				make: plugin.CatalogEntry.assemble,
				lintFileMatch: plugin.CatalogEntry.lintFileMatch,
			},
			{ ...SchemastoreCatalogEntry },
		);
		assert.deepStrictEqual({ make: plugin.SchemaTarget.make }, { ...SchemastoreSchemaTarget });
		assert.deepStrictEqual(
			{ current: plugin.SchemastoreVersion.current, get: plugin.SchemastoreVersion.of },
			{ ...SchemastoreSchemastoreVersion },
		);
	});

	it("the modules of functions answer through their names", () => {
		assert.deepStrictEqual(plugin.DriftPolicy.rules("semantic"), plugin.DriftPolicy.presets.semantic);
		assert.isTrue(plugin.KeywordFamilies.isDeclared("x-intellij-html-description"));
		assert.strictEqual(plugin.SchemaVersioning.fileName("x", plugin.SchemaVersion.make("1.0")), "x-1.0.json");
	});
});

describe("the ./testing/schema names", () => {
	it("declares exactly the pinned names", () => {
		assert.sameMembers(
			[...built.exportsOf("testing-schema.d.ts")],
			[
				"AjvInstanceValidator",
				"InstanceFinding",
				"InstanceValidator",
				"InstanceValidatorError",
				"InstanceValidatorOptions",
				"InstanceValidatorShape",
			],
		);
	});

	it("InstanceValidator and its entry hold every export of their module", () => {
		const { InstanceValidator } = testingSchema;
		assert.deepStrictEqual(
			{
				InstanceValidator,
				InstanceFinding: testingSchema.InstanceFinding,
				InstanceValidatorError: testingSchema.InstanceValidatorError,
				layerNoop: InstanceValidator.noop,
				makeTest: InstanceValidator.makeTest,
				layerTest: InstanceValidator.layerTest,
			},
			{ ...SchemastoreInstanceValidator },
		);
	});

	it("InstanceValidator is schemastore's service key, with its layers on it", () => {
		const { InstanceValidator, InstanceFinding } = testingSchema;
		assertSame<testingSchema.InstanceValidator, SchemastoreInstanceValidator.InstanceValidator>();
		assert.strictEqual(InstanceValidator, SchemastoreInstanceValidator.InstanceValidator);
		const validate = Effect.gen(function* () {
			const validator = yield* InstanceValidator;
			return yield* validator.validate({}, {});
		});
		const finding = InstanceFinding.make({ path: "", message: "stubbed" });
		assert.deepStrictEqual(Effect.runSync(Effect.provide(validate, InstanceValidator.noop)), []);
		assert.deepStrictEqual(
			Effect.runSync(
				Effect.provide(validate, InstanceValidator.layerTest({ validate: () => Effect.succeed([finding]) })),
			),
			[finding],
		);
		assert.isFunction(InstanceValidator.makeTest().validate);
	});
});
