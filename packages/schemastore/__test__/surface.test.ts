// Every module's keys, and the strings an error, a log or a stored value may
// hold: the class identifiers, the service keys, the tags and the messages,
// pinned whole.

import { assert, describe, it } from "@effect/vitest";
import * as CanonicalJson from "../src/CanonicalJson.js";
import * as CatalogEntry from "../src/CatalogEntry.js";
import * as DocumentDiff from "../src/DocumentDiff.js";
import * as DocumentLint from "../src/DocumentLint.js";
import * as DriftPolicy from "../src/DriftPolicy.js";
import * as EncodedKey from "../src/EncodedKey.js";
import * as HostedSchema from "../src/HostedSchema.js";
import * as InstanceValidator from "../src/InstanceValidator.js";
import * as Index from "../src/index.js";
import * as KeywordFamilies from "../src/KeywordFamilies.js";
import * as SchemaFile from "../src/SchemaFile.js";
import * as SchemaPipeline from "../src/SchemaPipeline.js";
import * as SchemastoreConfig from "../src/SchemastoreConfig.js";
import * as SchemastoreVersion from "../src/SchemastoreVersion.js";
import * as SchemaTarget from "../src/SchemaTarget.js";
import * as SchemaValidator from "../src/SchemaValidator.js";
import * as SchemaVersioning from "../src/SchemaVersioning.js";
import * as StoreDocument from "../src/StoreDocument.js";
import * as StructWithAdditional from "../src/StructWithAdditional.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = {
	CanonicalJson,
	CatalogEntry,
	DocumentDiff,
	DocumentLint,
	DriftPolicy,
	EncodedKey,
	HostedSchema,
	InstanceValidator,
	KeywordFamilies,
	SchemaFile,
	SchemaPipeline,
	SchemaTarget,
	SchemaValidator,
	SchemaVersioning,
	SchemastoreConfig,
	SchemastoreVersion,
	StoreDocument,
	StructWithAdditional,
};

const version = SchemaVersioning.SchemaVersion.make;

describe("the module surfaces", () => {
	it("each module exports exactly its members", () => {
		const surface = Object.fromEntries(Object.entries(modules).map(([name, module]) => [name, keys(module)]));
		assert.deepStrictEqual(surface, {
			CanonicalJson: ["JsonDepthExceededError", "NonJsonValueError", "equals", "serialize", "serializeResult"],
			CatalogEntry: ["CatalogEntry", "CatalogLintFinding", "lintFileMatch", "make"],
			DocumentDiff: [
				"KeywordChange",
				"KeywordChanges",
				"changes",
				"changesOfText",
				"classify",
				"isAnnotationKeyword",
				"isClean",
			],
			DocumentLint: ["Finding", "lint"],
			DriftPolicy: ["ChangeRules", "allow", "classify", "decide", "defaults", "presetOf", "presets", "rules"],
			EncodedKey: ["annotate"],
			HostedSchema: ["CATALOG_BASE", "HostedSchema", "ID_BASE", "custom", "github", "schemastore"],
			InstanceValidator: [
				"InstanceFinding",
				"InstanceValidator",
				"InstanceValidatorError",
				"layerNoop",
				"layerTest",
				"makeTest",
			],
			KeywordFamilies: ["Family", "familyOf", "isDeclared"],
			SchemaFile: [
				"SchemaFile",
				"SchemaFileNotFoundError",
				"SchemaFileReadError",
				"SchemaFileWriteError",
				"layer",
				"make",
			],
			SchemaPipeline: [
				"PipelineFinding",
				"RefusedSchemaChange",
				"SchemaChangeRefusedError",
				"SchemaGateError",
				"check",
				"checkOne",
				"run",
				"runOne",
			],
			SchemaTarget: ["make"],
			SchemaValidator: [
				"SchemaValidator",
				"SchemaValidatorError",
				"ValidationFinding",
				"layerNoop",
				"layerTest",
				"makeTest",
			],
			SchemaVersioning: [
				"InvalidSchemaVersionError",
				"Order",
				"SchemaVersion",
				"catalogUrls",
				"components",
				"fileName",
				"isPinned",
				"isSimpleName",
				"latest",
				"next",
				"parse",
				"parseResult",
				"schemaUrl",
			],
			SchemastoreConfig: ["defineConfig", "isSchemastoreConfig"],
			SchemastoreVersion: ["current", "get"],
			StoreDocument: [
				"DRAFT_07_META_SCHEMA",
				"SchemaConversionError",
				"StoreDocument",
				"UndeclaredAnnotationKeyError",
				"draft07",
				"fromSchema",
				"fromSchemaResult",
			],
			StructWithAdditional: ["StructWithAdditional"],
		});
	});

	it("the index lists the eighteen modules", () => {
		assert.deepStrictEqual(keys(Index), keys(modules));
		const listed = new Map<string, object>(Object.entries(Index));
		for (const [name, module] of Object.entries(modules)) assert.strictEqual(listed.get(name), module, name);
	});
});

describe("the strings that outlive a build", () => {
	it("the three service keys", () => {
		assert.deepStrictEqual(
			[SchemaFile.SchemaFile.key, SchemaValidator.SchemaValidator.key, InstanceValidator.InstanceValidator.key],
			[
				"@effected/schemastore/SchemaFile",
				"@effected/schemastore/SchemaValidator",
				"@effected/schemastore/InstanceValidator",
			],
		);
	});

	it("the identifiers of the data classes", () => {
		assert.deepStrictEqual(
			[
				CatalogEntry.CatalogEntry.identifier,
				CatalogEntry.CatalogLintFinding.identifier,
				DocumentDiff.KeywordChange.identifier,
				DocumentDiff.KeywordChanges.identifier,
				DocumentLint.Finding.identifier,
				DriftPolicy.ChangeRules.identifier,
				HostedSchema.HostedSchema.identifier,
				InstanceValidator.InstanceFinding.identifier,
				SchemaPipeline.PipelineFinding.identifier,
				SchemaPipeline.RefusedSchemaChange.identifier,
				SchemaValidator.ValidationFinding.identifier,
				StoreDocument.StoreDocument.identifier,
			],
			[
				"CatalogEntry",
				"CatalogLintFinding",
				"KeywordChange",
				"KeywordChanges",
				"DocumentLintFinding",
				"ChangeRules",
				"HostedSchema",
				"InstanceFinding",
				"PipelineFinding",
				"RefusedSchemaChange",
				"ValidationFinding",
				"StoreDocument",
			],
		);
	});

	it("the twelve errors keep every identifier, tag and message", () => {
		const cause = new Error("cause");
		const $id = "https://example.com/x.json";
		const refused = SchemaPipeline.RefusedSchemaChange.make({
			$id,
			path: "x.json",
			change: "contract",
			action: "bump",
			version: version("1.0"),
			nextVersion: version("2.0"),
		});
		const row = (type: { readonly identifier: string }, error: { readonly _tag: string; readonly message: string }) => [
			type.identifier,
			error._tag,
			error.message,
		];
		assert.deepStrictEqual(
			[
				row(CanonicalJson.NonJsonValueError, CanonicalJson.NonJsonValueError.make({ path: "/a", found: "undefined" })),
				row(
					CanonicalJson.JsonDepthExceededError,
					CanonicalJson.JsonDepthExceededError.make({ path: "/a", maxDepth: 2 }),
				),
				row(InstanceValidator.InstanceValidatorError, InstanceValidator.InstanceValidatorError.make({ cause })),
				row(SchemaFile.SchemaFileReadError, SchemaFile.SchemaFileReadError.make({ path: "x.json", cause })),
				row(SchemaFile.SchemaFileNotFoundError, SchemaFile.SchemaFileNotFoundError.make({ path: "x.json" })),
				row(SchemaFile.SchemaFileWriteError, SchemaFile.SchemaFileWriteError.make({ path: "x.json", cause })),
				row(SchemaPipeline.SchemaGateError, SchemaPipeline.SchemaGateError.make({ $id, findings: [] })),
				row(
					SchemaPipeline.SchemaChangeRefusedError,
					SchemaPipeline.SchemaChangeRefusedError.make({ targets: [refused] }),
				),
				row(SchemaValidator.SchemaValidatorError, SchemaValidator.SchemaValidatorError.make({ cause })),
				row(
					SchemaVersioning.InvalidSchemaVersionError,
					SchemaVersioning.InvalidSchemaVersionError.make({ input: "x" }),
				),
				row(StoreDocument.SchemaConversionError, StoreDocument.SchemaConversionError.make({ $id, cause })),
				row(
					StoreDocument.UndeclaredAnnotationKeyError,
					StoreDocument.UndeclaredAnnotationKeyError.make({ $id, keys: ["x-foo"] }),
				),
			],
			[
				["NonJsonValueError", "NonJsonValueError", 'Non-JSON value (undefined) at "/a"'],
				["JsonDepthExceededError", "JsonDepthExceededError", 'JSON nesting exceeds 2 levels at "/a"'],
				["InstanceValidatorError", "InstanceValidatorError", "Instance validation engine failed"],
				["SchemaFileReadError", "SchemaFileReadError", 'Failed to read schema file from "x.json"'],
				["SchemaFileNotFoundError", "SchemaFileNotFoundError", 'Schema file not found at "x.json"'],
				["SchemaFileWriteError", "SchemaFileWriteError", 'Failed to write schema file to "x.json"'],
				[
					"SchemaGateError",
					"SchemaGateError",
					'Schema "https://example.com/x.json" failed its gate with 0 blocking finding(s)',
				],
				[
					"SchemaChangeRefusedError",
					"SchemaChangeRefusedError",
					'1 schema document(s) changed in a way their rules do not let write; nothing was written. https://example.com/x.json: contract change needs a version bump, 1.0 → 2.0. Bump a target\'s version, $id and path together, change its rules, or pass drift: "report" to rewrite in place.',
				],
				["SchemaValidatorError", "SchemaValidatorError", "Schema validation engine failed"],
				["InvalidSchemaVersionError", "InvalidSchemaVersionError", 'Invalid schema version label: "x"'],
				[
					"SchemaConversionError",
					"SchemaConversionError",
					'Failed to build SchemaStore document "https://example.com/x.json"',
				],
				[
					"UndeclaredAnnotationKeyError",
					"UndeclaredAnnotationKeyError",
					'Document "https://example.com/x.json" admits annotation keys outside the declared families: "x-foo"',
				],
			],
		);
	});
});
